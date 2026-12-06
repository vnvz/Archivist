import {
  encodeFullBackup,
  type FullBackupKind,
  type FullBackupPhoto,
  type FullBackupRecords,
  type FullBackupRestorePlan,
  type ExistingIds,
} from '@ga-deckbuilder/core';
import { publishBinderEvent } from '../../persistence/binder-events';
import { publishDeckEvent } from '../../persistence/deck-events';
import type { RecordEvent } from '../../persistence/record-events';
import { publishTierlistEvent } from '../../persistence/tierlist-events';
import { publishTournamentEvent } from '../../persistence/tournament-events';
import { publishWantlistEvent } from '../../persistence/wantlist-events';
import {
  binderRepository,
  deckRepository,
  tierlistRepository,
  tournamentPhotos,
  tournamentRepository,
  wantlistRepository,
} from '../../services';

/**
 * Backup completo deste navegador (docs/IMPORT-EXPORT.md §10): lê e grava pelos mesmos
 * repositórios da interface. O formato e as regras ficam em `core/interchange/full-backup.ts`.
 */

export interface LocalSnapshot {
  readonly records: FullBackupRecords;
  readonly existing: ExistingIds;
  /** Registros ilegíveis aqui (ex.: de versão mais nova): ficam fora do arquivo. */
  readonly unreadable: number;
}

/** Tudo o que este navegador guarda, por tipo. */
export async function readLocalData(): Promise<LocalSnapshot> {
  const [decks, wantlists, tierlists, tournaments, binders] = await Promise.all([
    deckRepository.list(),
    wantlistRepository.list(),
    tierlistRepository.list(),
    tournamentRepository.list(),
    binderRepository.list(),
  ]);
  const records: FullBackupRecords = {
    deck: decks.flatMap((r) => (r.kind === 'deck' ? [r.deck] : [])),
    wantlist: wantlists.flatMap((r) => (r.kind === 'wantlist' ? [r.wantlist] : [])),
    tierlist: tierlists.flatMap((r) => (r.kind === 'tierlist' ? [r.tierlist] : [])),
    tournament: tournaments.flatMap((r) => (r.kind === 'tournament' ? [r.tournament] : [])),
    binder: binders.flatMap((r) => (r.kind === 'binder' ? [r.binder] : [])),
  };
  const all = [decks, wantlists, tierlists, tournaments, binders];
  return {
    records,
    // Ilegíveis também contam: um id que já existe aqui nunca é sobrescrito.
    existing: {
      deck: new Set(decks.map((r) => (r.kind === 'deck' ? r.deck.id : r.id))),
      wantlist: new Set(wantlists.map((r) => (r.kind === 'wantlist' ? r.wantlist.id : r.id))),
      tierlist: new Set(tierlists.map((r) => (r.kind === 'tierlist' ? r.tierlist.id : r.id))),
      tournament: new Set(
        tournaments.map((r) => (r.kind === 'tournament' ? r.tournament.id : r.id)),
      ),
      binder: new Set(binders.map((r) => (r.kind === 'binder' ? r.binder.id : r.id))),
    },
    unreadable: all.reduce((n, list) => n + list.filter((r) => r.kind === 'unreadable').length, 0),
  };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(data: string, mime: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export interface BuiltBackup {
  readonly blob: Blob;
  readonly fileName: string;
  readonly records: FullBackupRecords;
  readonly photos: number;
  /** Fotos citadas por torneios mas ausentes neste navegador (ex.: só na conta). */
  readonly missingPhotos: number;
  readonly unreadable: number;
}

/** Monta o arquivo de backup com tudo o que está neste navegador. */
export async function buildFullBackup(now: Date = new Date()): Promise<BuiltBackup> {
  const local = await readLocalData();
  const photos: FullBackupPhoto[] = [];
  let missingPhotos = 0;
  for (const t of local.records.tournament) {
    if (t.list?.kind !== 'photo') continue;
    const blob = await tournamentPhotos.blob(t.list.photoId);
    if (!blob) {
      missingPhotos += 1;
      continue;
    }
    photos.push({ photoId: t.list.photoId, mime: t.list.mime, data: await blobToBase64(blob) });
  }
  const text = encodeFullBackup({ records: local.records, photos }, now.toISOString());
  return {
    blob: new Blob([text], { type: 'application/json' }),
    fileName: `archivist-backup-${now.toISOString().slice(0, 10)}.json`,
    records: local.records,
    photos: photos.length,
    missingPhotos,
    unreadable: local.unreadable,
  };
}

/** Fotos já guardadas neste navegador (para não gravar de novo). */
export async function existingPhotoIds(ids: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const id of ids) if (await tournamentPhotos.blob(id)) found.add(id);
  return found;
}

export interface RestoreResult {
  readonly saved: Readonly<Record<FullBackupKind, number>>;
  readonly failed: number;
  readonly photos: number;
}

const PUBLISH: Record<FullBackupKind, (event: RecordEvent) => void> = {
  deck: publishDeckEvent,
  wantlist: publishWantlistEvent,
  tierlist: publishTierlistEvent,
  tournament: publishTournamentEvent,
  binder: publishBinderEvent,
};

/**
 * Grava o plano: só registros novos (`save` com revisão `null` recusa um id que apareceu
 * nesse meio-tempo, então nada é sobrescrito). As fotos vão antes dos torneios que as citam.
 */
export async function restoreFullBackup(plan: FullBackupRestorePlan): Promise<RestoreResult> {
  let photos = 0;
  for (const photo of plan.photos) {
    try {
      await tournamentPhotos.put(photo.photoId, base64ToBlob(photo.data, photo.mime), photo.mime);
      photos += 1;
    } catch {
      /* foto que não grava: o torneio entra mesmo assim, sem a imagem */
    }
  }
  const saved: Record<FullBackupKind, number> = {
    deck: 0,
    wantlist: 0,
    tierlist: 0,
    tournament: 0,
    binder: 0,
  };
  let failed = 0;
  const each = async <T>(
    kind: FullBackupKind,
    items: readonly T[],
    save: (value: T) => Promise<{ readonly id: string; readonly revision: number }>,
  ) => {
    for (const value of items) {
      try {
        const result = await save(value);
        saved[kind] += 1;
        PUBLISH[kind]({ type: 'saved', id: result.id, revision: result.revision });
      } catch {
        failed += 1;
      }
    }
  };
  await each('deck', plan.add.deck, (v) => deckRepository.save(v, null));
  await each('wantlist', plan.add.wantlist, (v) => wantlistRepository.save(v, null));
  await each('tierlist', plan.add.tierlist, (v) => tierlistRepository.save(v, null));
  await each('tournament', plan.add.tournament, (v) => tournamentRepository.save(v, null));
  await each('binder', plan.add.binder, (v) => binderRepository.save(v, null));
  return { saved, failed, photos };
}
