import { DeckRepositoryError } from '../domain/deck-repository';

/**
 * Sincronização dos dados do usuário (decks, wantlists, tierlists) com uma conta na nuvem.
 *
 * O app continua local-first: o armazenamento do navegador é a fonte de
 * verdade da interface, e a sincronização copia registros nos dois sentidos.
 * Nada aqui depende de rede, banco ou framework: o armazenamento local, as
 * bases de sincronização e a nuvem entram por interfaces (ver
 * docs/ARCHITECTURE.md, "Contas e sincronização").
 *
 * Cada registro tem duas versões independentes:
 * - `revision` local (incrementada a cada gravação neste navegador);
 * - `version` remota (incrementada pelo banco a cada gravação na nuvem).
 * A "base" guarda as duas como estavam na última sincronização bem-sucedida,
 * o que permite saber quem mudou desde então: só o local (enviar), só a nuvem
 * (baixar) ou os dois (conflito).
 *
 * Princípio: a sincronização nunca descarta dados. Em conflito, as duas versões
 * ficam (a da nuvem vira uma cópia local); edição vence exclusão; registros
 * ilegíveis (corrompidos ou de versão mais nova do app) nunca são enviados nem
 * substituídos.
 */

/**
 * Tipos de registro. Cada coleção só vê os cabeçalhos do próprio tipo (`runSync`
 * filtra por `kind`): um app antigo ignora tipos novos na nuvem, sem baixar nem
 * apagar (verificado ao acrescentar 'tierlist', 2026-11-24, e 'tournament', 2026-11-27).
 */
export type SyncKind = 'deck' | 'wantlist' | 'tierlist' | 'tournament' | 'binder';

/** Campos comuns aos registros sincronizados. */
export interface SyncValue {
  readonly id: string;
  readonly name: string;
  readonly revision: number;
}

/** Registro local: válido, ou ilegível (só o id; fica fora da sincronização). */
export type LocalSyncRecord<T extends SyncValue> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly id: string };

export type SyncChange =
  | { readonly type: 'saved'; readonly id: string; readonly revision: number }
  | { readonly type: 'deleted'; readonly id: string };

/** Um tipo de registro local (decks ou wantlists) visto pela sincronização. */
export interface SyncCollection<T extends SyncValue = SyncValue> {
  readonly kind: SyncKind;
  list(): Promise<readonly LocalSyncRecord<T>[]>;
  /** Mesma regra dos repositórios: exige a revisão atual (`null` = novo). */
  save(value: T, expectedRevision: number | null): Promise<T>;
  /** Exclui se a revisão ainda for `expectedRevision`; devolve `false` se mudou. */
  delete(id: string, expectedRevision: number): Promise<boolean>;
  /** Valida dados vindos da nuvem; `null` = ilegível (ex.: versão mais nova do app). */
  parse(data: unknown): T | null;
  /** Avisa a interface (e outras abas) de uma alteração feita pela sincronização. */
  changed(change: SyncChange): void;
}

/** Estado de um registro na última sincronização bem-sucedida (por conta). */
export interface SyncBase {
  readonly userId: string;
  readonly kind: SyncKind;
  readonly id: string;
  /** Versão remota sincronizada. */
  readonly version: number;
  /** Revisão local sincronizada. */
  readonly revision: number;
}

export interface SyncBaseStore {
  list(userId: string): Promise<readonly SyncBase[]>;
  put(base: SyncBase): Promise<void>;
  delete(userId: string, kind: SyncKind, id: string): Promise<void>;
}

/** Cabeçalho de um registro na nuvem (sem o conteúdo). */
export interface RemoteHead {
  readonly kind: SyncKind;
  readonly id: string;
  readonly version: number;
  /** Excluído (a linha fica como marca, para propagar a exclusão). */
  readonly deleted: boolean;
}

export interface RemoteRecord extends RemoteHead {
  /** Conteúdo; `null` quando excluído. */
  readonly data: unknown;
}

/** A nuvem, já restrita aos registros da conta conectada. */
export interface SyncRemote {
  heads(): Promise<readonly RemoteHead[]>;
  fetch(kind: SyncKind, ids: readonly string[]): Promise<readonly RemoteRecord[]>;
  /** Cria o registro; devolve a versão, ou `null` se ele já existir. */
  insert(kind: SyncKind, id: string, data: unknown): Promise<number | null>;
  /**
   * Grava se a versão na nuvem ainda for `baseVersion` (`data` = `null` exclui).
   * Devolve a nova versão, ou `null` se a nuvem mudou (conflito).
   */
  update(kind: SyncKind, id: string, data: unknown, baseVersion: number): Promise<number | null>;
}

// ---------------------------------------------------------------------------
// Plano (função pura)
// ---------------------------------------------------------------------------

export type SyncStep =
  /** Criar na nuvem. */
  | { readonly type: 'insert'; readonly id: string }
  /** Enviar o local sobre a versão `baseVersion` da nuvem. */
  | { readonly type: 'push'; readonly id: string; readonly baseVersion: number }
  /** Baixar a versão da nuvem para o local. */
  | { readonly type: 'pull'; readonly id: string }
  /** Excluir o local (excluído na nuvem e sem alteração local). */
  | { readonly type: 'delete-local'; readonly id: string; readonly revision: number }
  /** Propagar para a nuvem uma exclusão feita aqui. */
  | { readonly type: 'delete-remote'; readonly id: string; readonly baseVersion: number }
  /** Esquecer a base (registro excluído dos dois lados). */
  | { readonly type: 'forget'; readonly id: string }
  /** Os dois lados mudaram (ou não há base): comparar conteúdos e conciliar. */
  | { readonly type: 'reconcile'; readonly id: string };

/**
 * Decide o que fazer com cada registro de um tipo. `local` inclui os ilegíveis,
 * que ficam de fora; `bases` e `heads` já filtrados pelo tipo (e pela conta).
 */
export function planSync<T extends SyncValue>(
  local: readonly LocalSyncRecord<T>[],
  bases: readonly SyncBase[],
  heads: readonly RemoteHead[],
): SyncStep[] {
  const values = new Map<string, T>();
  const unreadable = new Set<string>();
  for (const record of local) {
    if (record.ok) values.set(record.value.id, record.value);
    else unreadable.add(record.id);
  }
  const baseById = new Map(bases.map((base) => [base.id, base]));
  const headById = new Map(heads.map((head) => [head.id, head]));
  const ids = new Set([...values.keys(), ...baseById.keys(), ...headById.keys()]);

  const steps: SyncStep[] = [];
  for (const id of [...ids].sort()) {
    if (unreadable.has(id)) continue;
    const step = planOne(id, values.get(id), baseById.get(id), headById.get(id));
    if (step) steps.push(step);
  }
  return steps;
}

function planOne(
  id: string,
  local: SyncValue | undefined,
  base: SyncBase | undefined,
  head: RemoteHead | undefined,
): SyncStep | null {
  if (local && !base) {
    if (!head) return { type: 'insert', id };
    // Excluído na nuvem e recriado aqui (ou nunca sincronizado): o local volta.
    if (head.deleted) return { type: 'push', id, baseVersion: head.version };
    return { type: 'reconcile', id };
  }
  if (local && base) {
    // A linha sumiu da nuvem (ex.: banco recriado): envia de novo.
    if (!head) return { type: 'insert', id };
    const localChanged = local.revision !== base.revision;
    const remoteChanged = head.version !== base.version;
    if (!localChanged && !remoteChanged) return null;
    if (localChanged && !remoteChanged) return { type: 'push', id, baseVersion: base.version };
    if (!localChanged) {
      return head.deleted
        ? { type: 'delete-local', id, revision: local.revision }
        : { type: 'pull', id };
    }
    // Mudou dos dois lados. Edição vence exclusão.
    if (head.deleted) return { type: 'push', id, baseVersion: head.version };
    return { type: 'reconcile', id };
  }
  if (!local && base) {
    if (!head || head.deleted) return { type: 'forget', id };
    // Excluído aqui sem alteração na nuvem: propaga. Alterado na nuvem depois: restaura.
    return head.version === base.version
      ? { type: 'delete-remote', id, baseVersion: base.version }
      : { type: 'pull', id };
  }
  // Só na nuvem.
  return head && !head.deleted ? { type: 'pull', id } : null;
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

/**
 * Registro que a nuvem recusou (spec 10): fora dos tetos do banco (`invalid`) ou acima da
 * cota da conta (`quota`). Fica no navegador, sem perda; não é reenviado até mudar.
 */
export interface RefusedRecord {
  readonly kind: SyncKind;
  readonly id: string;
  readonly name: string;
  readonly revision: number;
  readonly reason: 'invalid' | 'quota';
}

/** Chave de uma recusa: o mesmo registro na mesma revisão não é reenviado. */
export const refusedKey = (kind: SyncKind, id: string, revision: number): string =>
  `${kind}\u0000${id}\u0000${revision}`;

export interface SyncOptions {
  readonly userId: string;
  readonly remote: SyncRemote;
  readonly bases: SyncBaseStore;
  readonly collections: readonly SyncCollection[];
  /** Identificador para a cópia criada num conflito. */
  readonly newId: () => string;
  /** Nome da cópia criada num conflito (ex.: "Deck (outro dispositivo)"). */
  readonly copyName: (name: string) => string;
  /**
   * Recusas anteriores (por `refusedKey`): esses envios não se repetem nesta rodada e
   * continuam listados em `SyncSummary.refused`. Uma edição muda a revisão e libera o envio.
   */
  readonly refused?: ReadonlyMap<string, RefusedRecord>;
}

export interface SyncSummary {
  readonly uploaded: number;
  readonly downloaded: number;
  readonly deleted: number;
  /** Conflitos resolvidos guardando as duas versões. */
  readonly conflicts: number;
  /** Registros adiados (alterados durante a sincronização ou ilegíveis na nuvem). */
  readonly deferred: number;
  /** Registros que a nuvem recusou (ficam só no navegador). */
  readonly refused: readonly RefusedRecord[];
}

interface Counters {
  uploaded: number;
  downloaded: number;
  deleted: number;
  conflicts: number;
  deferred: number;
  refused: Map<string, RefusedRecord>;
}

/** Erro de rede ou da nuvem: interrompe a sincronização (tenta de novo depois). */
export class SyncRemoteError extends Error {
  override readonly name = 'SyncRemoteError';
  constructor(
    message: string,
    /**
     * `rejected`: o banco recusou o conteúdo deste registro (nunca vai aceitar como está);
     * `quota`: a conta chegou ao limite de dados ou de registros. Os dois valem só para o
     * registro enviado: a rodada segue com os outros.
     */
    readonly kind: 'network' | 'auth' | 'server' | 'rate' | 'rejected' | 'quota' = 'server',
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/**
 * Uma rodada completa: lê o estado dos três lados, planeja e executa. Repete
 * uma vez quando a rodada cria registros (cópias de conflito), para enviá-los.
 * Alterações locais concorrentes (o usuário editando) adiam só aquele registro.
 * Erros da nuvem (`SyncRemoteError`) interrompem a rodada.
 */
export async function syncAll(options: SyncOptions): Promise<SyncSummary> {
  const counters: Counters = {
    uploaded: 0,
    downloaded: 0,
    deleted: 0,
    conflicts: 0,
    deferred: 0,
    refused: new Map(),
  };
  for (let round = 0; round < 2; round++) {
    const before = counters.conflicts;
    counters.deferred = 0;
    await syncRound(options, counters);
    if (counters.conflicts === before) break;
  }
  return { ...counters, refused: [...counters.refused.values()] };
}

/** Passos que enviam o registro local (os que a nuvem pode recusar). */
const SENDS_LOCAL = new Set<SyncStep['type']>(['insert', 'push', 'reconcile']);

const refusalReason = (error: unknown): RefusedRecord['reason'] | null =>
  error instanceof SyncRemoteError
    ? error.kind === 'rejected'
      ? 'invalid'
      : error.kind === 'quota'
        ? 'quota'
        : null
    : null;

async function syncRound(options: SyncOptions, counters: Counters): Promise<void> {
  const { userId, remote, bases } = options;
  const [allHeads, allBases] = await Promise.all([remote.heads(), bases.list(userId)]);
  for (const collection of options.collections) {
    const { kind } = collection;
    const local = await collection.list();
    const steps = planSync(
      local,
      allBases.filter((base) => base.kind === kind),
      allHeads.filter((head) => head.kind === kind),
    );
    if (steps.length === 0) continue;
    const values = new Map<string, SyncValue>();
    for (const record of local) if (record.ok) values.set(record.value.id, record.value);
    const needsData = steps
      .filter((step) => step.type === 'pull' || step.type === 'reconcile')
      .map((step) => step.id);
    const remoteData = new Map<string, RemoteRecord>();
    if (needsData.length > 0) {
      for (const record of await remote.fetch(kind, needsData)) remoteData.set(record.id, record);
    }
    const context: StepContext = { options, collection, values, remoteData, counters };
    for (const step of steps) {
      const local = SENDS_LOCAL.has(step.type) ? values.get(step.id) : undefined;
      const key = local ? refusedKey(kind, local.id, local.revision) : null;
      const before = key ? (counters.refused.get(key) ?? options.refused?.get(key)) : undefined;
      if (key && before) {
        // Já recusado nesta mesma revisão: não reenvia (o banco recusaria de novo).
        counters.refused.set(key, before);
        continue;
      }
      try {
        await runStep(context, step);
      } catch (error) {
        const reason = refusalReason(error);
        if (reason && key && local) {
          counters.refused.set(key, {
            kind,
            id: local.id,
            name: local.name,
            revision: local.revision,
            reason,
          });
          continue;
        }
        if (error instanceof SyncRemoteError) throw error;
        // Gravação local recusada (o usuário alterou o registro agora): fica para a próxima.
        if (error instanceof DeckRepositoryError) {
          counters.deferred++;
          continue;
        }
        throw error;
      }
    }
  }
}

interface StepContext {
  readonly options: SyncOptions;
  readonly collection: SyncCollection;
  readonly values: ReadonlyMap<string, SyncValue>;
  readonly remoteData: ReadonlyMap<string, RemoteRecord>;
  readonly counters: Counters;
}

async function runStep(context: StepContext, step: SyncStep): Promise<void> {
  const { options, collection, values, remoteData, counters } = context;
  const { userId, remote, bases } = options;
  const { kind } = collection;
  const setBase = (version: number, revision: number) =>
    bases.put({ userId, kind, id: step.id, version, revision });

  switch (step.type) {
    case 'insert': {
      const value = values.get(step.id)!;
      const version = await remote.insert(kind, step.id, value);
      if (version === null) {
        counters.deferred++; // criado em outro lugar agora: concilia na próxima rodada
        return;
      }
      await setBase(version, value.revision);
      counters.uploaded++;
      return;
    }
    case 'push': {
      const value = values.get(step.id)!;
      const version = await remote.update(kind, step.id, value, step.baseVersion);
      if (version === null) {
        counters.deferred++;
        return;
      }
      await setBase(version, value.revision);
      counters.uploaded++;
      return;
    }
    case 'pull': {
      const record = remoteData.get(step.id);
      const incoming = record && !record.deleted ? collection.parse(record.data) : null;
      if (!record || !incoming) {
        counters.deferred++;
        return;
      }
      const current = values.get(step.id);
      const saved = await collection.save(incoming, current ? current.revision : null);
      await setBase(record.version, saved.revision);
      collection.changed({ type: 'saved', id: saved.id, revision: saved.revision });
      counters.downloaded++;
      return;
    }
    case 'delete-local': {
      if (!(await collection.delete(step.id, step.revision))) {
        counters.deferred++;
        return;
      }
      await bases.delete(userId, kind, step.id);
      collection.changed({ type: 'deleted', id: step.id });
      counters.deleted++;
      return;
    }
    case 'delete-remote': {
      const version = await remote.update(kind, step.id, null, step.baseVersion);
      if (version === null) {
        counters.deferred++;
        return;
      }
      await bases.delete(userId, kind, step.id);
      counters.deleted++;
      return;
    }
    case 'forget':
      await bases.delete(userId, kind, step.id);
      return;
    case 'reconcile': {
      const value = values.get(step.id)!;
      const record = remoteData.get(step.id);
      const incoming = record && !record.deleted ? collection.parse(record.data) : null;
      if (!record || !incoming) {
        counters.deferred++;
        return;
      }
      if (sameContent(value, incoming)) {
        await setBase(record.version, value.revision);
        return;
      }
      // Conflito: a versão da nuvem vira uma cópia local (enviada na rodada
      // seguinte) e a local segue com o id original.
      const copy = await collection.save(
        { ...incoming, id: options.newId(), name: options.copyName(incoming.name), revision: 0 },
        null,
      );
      collection.changed({ type: 'saved', id: copy.id, revision: copy.revision });
      counters.conflicts++;
      let version: number | null;
      try {
        version = await remote.update(kind, step.id, value, record.version);
      } catch (error) {
        // A nuvem recusou a versão local: a da nuvem já está guardada na cópia. Marca a base
        // para não criar outra cópia a cada rodada; a recusa é registrada pelo chamador.
        if (refusalReason(error)) await setBase(record.version, value.revision);
        throw error;
      }
      if (version !== null) await setBase(version, value.revision);
      return;
    }
  }
}

/** Ignorados ao comparar conteúdos: controle de gravação, não dados do usuário. */
const VOLATILE_KEYS = new Set(['revision', 'updatedAt']);

/** Mesmo conteúdo, independentemente da ordem das chaves (o banco reordena JSON). */
export function sameContent(a: unknown, b: unknown): boolean {
  return canonicalJson(a, true) === canonicalJson(b, true);
}

function canonicalJson(value: unknown, top = false): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key, item]) => item !== undefined && !(top && VOLATILE_KEYS.has(key)))
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// Implementações em memória (testes)
// ---------------------------------------------------------------------------

export class MemorySyncBaseStore implements SyncBaseStore {
  readonly records = new Map<string, SyncBase>();
  private key = (userId: string, kind: SyncKind, id: string) => `${userId}\u0000${kind}\u0000${id}`;

  async list(userId: string): Promise<readonly SyncBase[]> {
    return [...this.records.values()].filter((base) => base.userId === userId);
  }
  async put(base: SyncBase): Promise<void> {
    this.records.set(this.key(base.userId, base.kind, base.id), base);
  }
  async delete(userId: string, kind: SyncKind, id: string): Promise<void> {
    this.records.delete(this.key(userId, kind, id));
  }
}

/** Nuvem em memória com a mesma regra de versão do banco (para testes). */
export class MemorySyncRemote implements SyncRemote {
  readonly rows = new Map<string, RemoteRecord>();
  private key = (kind: SyncKind, id: string) => `${kind}\u0000${id}`;

  async heads(): Promise<readonly RemoteHead[]> {
    return [...this.rows.values()].map(({ kind, id, version, deleted }) => ({
      kind,
      id,
      version,
      deleted,
    }));
  }
  async fetch(kind: SyncKind, ids: readonly string[]): Promise<readonly RemoteRecord[]> {
    return ids.flatMap((id) => {
      const row = this.rows.get(this.key(kind, id));
      return row ? [structuredClone(row)] : [];
    });
  }
  async insert(kind: SyncKind, id: string, data: unknown): Promise<number | null> {
    if (this.rows.has(this.key(kind, id))) return null;
    this.rows.set(this.key(kind, id), {
      kind,
      id,
      version: 1,
      deleted: false,
      data: structuredClone(data),
    });
    return 1;
  }
  async update(
    kind: SyncKind,
    id: string,
    data: unknown,
    baseVersion: number,
  ): Promise<number | null> {
    const row = this.rows.get(this.key(kind, id));
    if (!row || row.version !== baseVersion) return null;
    const version = row.version + 1;
    this.rows.set(this.key(kind, id), {
      kind,
      id,
      version,
      deleted: data === null,
      data: data === null ? null : structuredClone(data),
    });
    return version;
  }
}
