import type { Binder } from '../domain/binder';
import { parseStoredBinder } from '../domain/binder-repository';
import type { Deck } from '../domain/deck';
import { parseStoredDeck } from '../domain/deck-schema';
import type { Tierlist } from '../domain/tierlist';
import { parseStoredTierlist } from '../domain/tierlist-repository';
import { TOURNAMENT_PHOTO_LIMITS, type Tournament } from '../domain/tournament';
import { parseStoredTournament } from '../domain/tournament-repository';
import type { Wantlist } from '../domain/wantlist';
import { parseStoredWantlist } from '../domain/wantlist-repository';

/**
 * Backup completo dos dados do navegador (docs/IMPORT-EXPORT.md §10): decks, wantlists,
 * tierlists, torneios, binders e as fotos das listas dos torneios, num arquivo JSON.
 *
 * Cada registro vai como o app o grava (o mesmo valor que a sincronização envia) e volta
 * pelos mesmos leitores (`parseStored*`): um registro inválido ou de versão mais nova é
 * contado e deixado de fora, nunca gravado pela metade. Preferências (tema, idioma) não
 * entram.
 */

export const FULL_BACKUP_FORMAT = 'archivist-backup';
export const FULL_BACKUP_VERSION = 1;

export const FULL_BACKUP_KINDS = ['deck', 'wantlist', 'tierlist', 'tournament', 'binder'] as const;
export type FullBackupKind = (typeof FULL_BACKUP_KINDS)[number];

/** Foto da lista de um torneio, em base64 (sem o prefixo `data:`). */
export interface FullBackupPhoto {
  readonly photoId: string;
  readonly mime: 'image/webp' | 'image/jpeg';
  readonly data: string;
}

export interface FullBackupRecords {
  readonly deck: readonly Deck[];
  readonly wantlist: readonly Wantlist[];
  readonly tierlist: readonly Tierlist[];
  readonly tournament: readonly Tournament[];
  readonly binder: readonly Binder[];
}

export interface FullBackupContents {
  readonly records: FullBackupRecords;
  readonly photos: readonly FullBackupPhoto[];
}

export interface DecodedFullBackup extends FullBackupContents {
  readonly exportedAt: string;
  /** Registros do arquivo que os leitores recusaram (corrompidos ou de versão mais nova). */
  readonly rejected: Readonly<Record<FullBackupKind, number>>;
  /** Fotos recusadas (tipo, tamanho ou conteúdo inválidos). */
  readonly rejectedPhotos: number;
}

export type FullBackupProblem =
  /** Não é JSON (ex.: o backup antigo de decks, em texto). */
  | 'not-json'
  /** JSON, mas não é um backup do Archivist. */
  | 'not-backup'
  /** Backup de uma versão mais nova do app. */
  | 'newer-version';

export type DecodeFullBackupResult =
  | { readonly ok: true; readonly backup: DecodedFullBackup }
  | { readonly ok: false; readonly problem: FullBackupProblem };

const PHOTO_MIMES: readonly string[] = TOURNAMENT_PHOTO_LIMITS.mimes;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** Tamanho em base64 do maior arquivo aceito no bucket (o mesmo teto da sincronização). */
const PHOTO_MAX_BASE64 = Math.ceil(TOURNAMENT_PHOTO_LIMITS.bucketBytes / 3) * 4;
const PHOTO_ID_MAX = 100;

/** Gera o arquivo. Só as fotos citadas por algum torneio do backup entram. */
export function encodeFullBackup(contents: FullBackupContents, exportedAt: string): string {
  const cited = new Set(
    contents.records.tournament.flatMap((t) => (t.list?.kind === 'photo' ? [t.list.photoId] : [])),
  );
  return JSON.stringify({
    format: FULL_BACKUP_FORMAT,
    version: FULL_BACKUP_VERSION,
    exportedAt,
    records: contents.records,
    photos: contents.photos.filter((p) => cited.has(p.photoId)),
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readAll<T>(
  value: unknown,
  parse: (raw: unknown) => T | null,
  idOf: (item: T) => string,
): { readonly items: T[]; readonly rejected: number } {
  if (!Array.isArray(value)) return { items: [], rejected: 0 };
  const items: T[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  for (const raw of value) {
    const item = parse(raw);
    if (item === null) rejected += 1;
    // Id repetido no mesmo arquivo: vale o primeiro (o arquivo foi editado à mão).
    else if (seen.has(idOf(item))) rejected += 1;
    else {
      seen.add(idOf(item));
      items.push(item);
    }
  }
  return { items, rejected };
}

function readPhoto(raw: unknown): FullBackupPhoto | null {
  if (!isObject(raw)) return null;
  const { photoId, mime, data } = raw;
  if (typeof photoId !== 'string' || photoId === '' || photoId.length > PHOTO_ID_MAX) return null;
  if (typeof mime !== 'string' || !PHOTO_MIMES.includes(mime)) return null;
  if (typeof data !== 'string' || data === '' || data.length > PHOTO_MAX_BASE64) return null;
  if (!BASE64.test(data)) return null;
  return { photoId, mime: mime as FullBackupPhoto['mime'], data };
}

/** Lê o arquivo. Não grava nada: a restauração usa `planFullBackupRestore`. */
export function decodeFullBackup(text: string): DecodeFullBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, problem: 'not-json' };
  }
  if (!isObject(parsed) || parsed['format'] !== FULL_BACKUP_FORMAT) {
    return { ok: false, problem: 'not-backup' };
  }
  const version = parsed['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, problem: 'not-backup' };
  }
  if (version > FULL_BACKUP_VERSION) return { ok: false, problem: 'newer-version' };
  const records = isObject(parsed['records']) ? parsed['records'] : {};

  const deck = readAll(
    records['deck'],
    (raw) => {
      const r = parseStoredDeck(raw);
      return r.ok ? r.deck : null;
    },
    (d) => d.id,
  );
  const wantlist = readAll(
    records['wantlist'],
    (raw) => {
      const r = parseStoredWantlist(raw);
      return r.ok ? r.wantlist : null;
    },
    (w) => w.id,
  );
  const tierlist = readAll(
    records['tierlist'],
    (raw) => {
      const r = parseStoredTierlist(raw);
      return r.ok ? r.tierlist : null;
    },
    (t) => t.id,
  );
  const tournament = readAll(
    records['tournament'],
    (raw) => {
      const r = parseStoredTournament(raw);
      return r.ok ? r.tournament : null;
    },
    (t) => t.id,
  );
  const binder = readAll(
    records['binder'],
    (raw) => {
      const r = parseStoredBinder(raw);
      return r.ok ? r.binder : null;
    },
    (b) => b.id,
  );
  const photos = readAll(parsed['photos'], readPhoto, (p) => p.photoId);

  const exportedAt = typeof parsed['exportedAt'] === 'string' ? parsed['exportedAt'] : '';
  return {
    ok: true,
    backup: {
      exportedAt,
      records: {
        deck: deck.items,
        wantlist: wantlist.items,
        tierlist: tierlist.items,
        tournament: tournament.items,
        binder: binder.items,
      },
      photos: photos.items,
      rejected: {
        deck: deck.rejected,
        wantlist: wantlist.rejected,
        tierlist: tierlist.rejected,
        tournament: tournament.rejected,
        binder: binder.rejected,
      },
      rejectedPhotos: photos.rejected,
    },
  };
}

/** Ids já presentes neste navegador, por tipo (inclui registros ilegíveis: nunca sobrescrever). */
export type ExistingIds = Readonly<Record<FullBackupKind, ReadonlySet<string>>>;

export interface FullBackupRestorePlan {
  /** Registros a gravar (ids que ainda não existem aqui). */
  readonly add: FullBackupRecords;
  /** Registros pulados porque o id já existe aqui (o que está no navegador fica). */
  readonly existing: Readonly<Record<FullBackupKind, number>>;
  /** Fotos dos torneios a gravar (citadas por um torneio novo e ainda ausentes aqui). */
  readonly photos: readonly FullBackupPhoto[];
}

/**
 * O que a restauração faria. Nunca sobrescreve: um id que já existe no navegador fica como
 * está (restaurar o mesmo arquivo duas vezes não muda nada).
 */
export function planFullBackupRestore(
  backup: FullBackupContents,
  existing: ExistingIds,
  existingPhotos: ReadonlySet<string>,
): FullBackupRestorePlan {
  const split = <T extends { readonly id: string }>(kind: FullBackupKind, items: readonly T[]) => {
    const add = items.filter((item) => !existing[kind].has(item.id));
    return { add, existing: items.length - add.length };
  };
  const deck = split('deck', backup.records.deck);
  const wantlist = split('wantlist', backup.records.wantlist);
  const tierlist = split('tierlist', backup.records.tierlist);
  const tournament = split('tournament', backup.records.tournament);
  const binder = split('binder', backup.records.binder);
  const wanted = new Set(
    tournament.add.flatMap((t) => (t.list?.kind === 'photo' ? [t.list.photoId] : [])),
  );
  return {
    add: {
      deck: deck.add,
      wantlist: wantlist.add,
      tierlist: tierlist.add,
      tournament: tournament.add,
      binder: binder.add,
    },
    existing: {
      deck: deck.existing,
      wantlist: wantlist.existing,
      tierlist: tierlist.existing,
      tournament: tournament.existing,
      binder: binder.existing,
    },
    photos: backup.photos.filter((p) => wanted.has(p.photoId) && !existingPhotos.has(p.photoId)),
  };
}

/** Total de registros por tipo (prévia e resumo). */
export function countFullBackup(records: FullBackupRecords): Record<FullBackupKind, number> {
  return {
    deck: records.deck.length,
    wantlist: records.wantlist.length,
    tierlist: records.tierlist.length,
    tournament: records.tournament.length,
    binder: records.binder.length,
  };
}
