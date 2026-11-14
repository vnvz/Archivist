import type { CardId } from './card';
import { canChangeFormat, type Deck, type DeckVersion, type DeckZones } from './deck';
import { ZONE_IDS, type ZoneId } from './zones';

/**
 * Organização pessoal dos decks (Fase 7): pastas, tags e versões salvas
 * manualmente. Funções puras; nenhuma altera `updatedAt`.
 *
 * Pastas não existem separadamente: a lista de pastas é a das pastas usadas
 * pelos decks. Um deck fica em no máximo uma pasta e pode ter várias tags.
 */

export const FOLDER_MAX_LENGTH = 40;
export const TAG_MAX_LENGTH = 30;
export const MAX_TAGS = 20;
export const VERSION_LABEL_MAX_LENGTH = 60;
/** Limite de versões por deck, para o registro não crescer sem controle. */
export const MAX_VERSIONS = 50;

export type OrganizeErrorCode =
  'invalid-folder' | 'invalid-tag' | 'too-many' | 'not-found' | 'format-change-not-allowed';

/** Detalhe do erro para a interface escolher a mensagem traduzida. */
export type OrganizeErrorReason = 'tags' | 'versions';

/** Erro de organização. `message` é técnico (inglês); a interface traduz por `code`/`reason`. */
export class DeckOrganizeError extends Error {
  override readonly name = 'DeckOrganizeError';
  constructor(
    readonly code: OrganizeErrorCode,
    message: string,
    readonly reason: OrganizeErrorReason | null = null,
  ) {
    super(message);
  }
}

const collapse = (text: string) => text.trim().replace(/\s+/g, ' ');
const sameText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

/** Pasta normalizada; texto vazio = sem pasta. */
export function normalizeFolder(name: string | null): string | null {
  if (name === null) return null;
  const folder = collapse(name);
  if (folder === '') return null;
  if (folder.length > FOLDER_MAX_LENGTH) {
    throw new DeckOrganizeError(
      'invalid-folder',
      `The folder name can have at most ${FOLDER_MAX_LENGTH} characters.`,
    );
  }
  return folder;
}

export function setFolder(deck: Deck, name: string | null): Deck {
  const folder = normalizeFolder(name);
  return folder === deck.folder ? deck : { ...deck, folder };
}

/**
 * Normaliza uma lista de tags: espaços, vazias fora, repetidas (sem diferenciar
 * maiúsculas) removidas mantendo a primeira grafia.
 */
export function normalizeTags(tags: readonly string[]): readonly string[] {
  const result: string[] = [];
  for (const raw of tags) {
    const tag = collapse(raw);
    if (tag === '') continue;
    if (tag.length > TAG_MAX_LENGTH) {
      throw new DeckOrganizeError(
        'invalid-tag',
        `Each tag can have at most ${TAG_MAX_LENGTH} characters ("${tag.slice(0, 12)}…").`,
      );
    }
    if (!result.some((t) => sameText(t, tag))) result.push(tag);
  }
  if (result.length > MAX_TAGS) {
    throw new DeckOrganizeError('too-many', `A deck can have at most ${MAX_TAGS} tags.`, 'tags');
  }
  return result;
}

export function setTags(deck: Deck, tags: readonly string[]): Deck {
  const next = normalizeTags(tags);
  const same = next.length === deck.tags.length && next.every((t, i) => t === deck.tags[i]);
  return same ? deck : { ...deck, tags: next };
}

/** Pastas e tags usadas por um conjunto de decks, em ordem alfabética, com contagem. */
export function collectOrganization(decks: readonly Deck[]): {
  readonly folders: readonly { readonly name: string; readonly count: number }[];
  readonly tags: readonly { readonly name: string; readonly count: number }[];
} {
  const count = (names: readonly string[]) => {
    const found: { name: string; count: number }[] = [];
    for (const name of names) {
      const item = found.find((f) => sameText(f.name, name));
      if (item) item.count += 1;
      else found.push({ name, count: 1 });
    }
    return found.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  };
  return {
    folders: count(decks.flatMap((d) => (d.folder ? [d.folder] : []))),
    tags: count(decks.flatMap((d) => d.tags)),
  };
}

/** O deck combina com o filtro de pasta (`undefined` = qualquer; `null` = sem pasta) e tags (todas). */
export function matchesOrganization(
  deck: Deck,
  folder: string | null | undefined,
  tags: readonly string[],
): boolean {
  if (folder !== undefined) {
    if (folder === null ? deck.folder !== null : !deck.folder || !sameText(deck.folder, folder)) {
      return false;
    }
  }
  return tags.every((tag) => deck.tags.some((t) => sameText(t, tag)));
}

// ---------- Versões ----------

export interface SaveVersionInput {
  readonly id: string;
  readonly label: string;
  readonly now: string;
}

/** Guarda o conteúdo atual (formato e zonas) como uma nova versão. */
export function saveVersion(deck: Deck, { id, label, now }: SaveVersionInput): Deck {
  if (deck.versions.length >= MAX_VERSIONS) {
    throw new DeckOrganizeError(
      'too-many',
      `This deck already has ${MAX_VERSIONS} saved versions. Delete one before saving another.`,
      'versions',
    );
  }
  const version: DeckVersion = {
    id,
    label: collapse(label).slice(0, VERSION_LABEL_MAX_LENGTH),
    createdAt: now,
    format: deck.format,
    zones: deck.zones,
  };
  return { ...deck, versions: [...deck.versions, version] };
}

export function deleteVersion(deck: Deck, versionId: string): Deck {
  const versions = deck.versions.filter((v) => v.id !== versionId);
  return versions.length === deck.versions.length ? deck : { ...deck, versions };
}

function findVersion(deck: Deck, versionId: string): DeckVersion {
  const version = deck.versions.find((v) => v.id === versionId);
  if (!version) throw new DeckOrganizeError('not-found', 'Version not found.');
  return version;
}

/**
 * Volta o conteúdo do deck (formato e zonas) ao de uma versão. As versões
 * salvas, o nome, as notas e a organização não mudam. Entrar ou sair do
 * Pantheon não é permitido.
 */
export function restoreVersion(deck: Deck, versionId: string): Deck {
  const version = findVersion(deck, versionId);
  if (!canChangeFormat(deck.format, version.format)) {
    throw new DeckOrganizeError(
      'format-change-not-allowed',
      'This version is from another kind of format (Pantheon) and cannot be restored here.',
    );
  }
  return { ...deck, format: version.format, zones: version.zones };
}

// ---------- Comparação ----------

export interface DeckDiffLine {
  readonly cardId: CardId;
  readonly name: string;
  readonly before: number;
  readonly after: number;
}

export interface DeckDiff {
  /** Só as zonas com diferença, na ordem de `ZONE_IDS`. */
  readonly zones: readonly { readonly zone: ZoneId; readonly lines: readonly DeckDiffLine[] }[];
  readonly formatChanged: boolean;
}

/**
 * Diferenças por zona e carta entre dois conteúdos (ex.: versão salva →
 * deck atual). Linhas em ordem alfabética pelo nome salvo.
 */
export function diffDeckContents(
  before: { readonly format: string; readonly zones: DeckZones },
  after: { readonly format: string; readonly zones: DeckZones },
): DeckDiff {
  const zones = ZONE_IDS.flatMap((zone) => {
    const lines = new Map<CardId, { name: string; before: number; after: number }>();
    for (const e of before.zones[zone])
      lines.set(e.cardId, { name: e.nameSnapshot, before: e.quantity, after: 0 });
    for (const e of after.zones[zone]) {
      const line = lines.get(e.cardId);
      if (line) lines.set(e.cardId, { ...line, name: e.nameSnapshot, after: e.quantity });
      else lines.set(e.cardId, { name: e.nameSnapshot, before: 0, after: e.quantity });
    }
    const changed = [...lines.entries()]
      .filter(([, l]) => l.before !== l.after)
      .map(([cardId, l]) => ({ cardId, ...l }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en'));
    return changed.length > 0 ? [{ zone, lines: changed }] : [];
  });
  return { zones, formatChanged: before.format !== after.format };
}
