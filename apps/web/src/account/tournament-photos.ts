import { TOURNAMENT_PHOTO_BUCKET, type Tournament } from '@ga-deckbuilder/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  notifyPhotosChanged,
  setPhotoDownloader,
  setPhotoTransient,
} from '../persistence/photo-status';
import type { TournamentPhotoStore } from '../persistence/tournament-photo-store';

/**
 * Fotos das listas usadas nos torneios na conta (spec 09 §4.1 e §9), no bucket PRIVADO
 * `tournament-photos` (nunca no `share-previews`, que é público). Caminho:
 * `<userId>/<photoId>.webp|.jpg`; as políticas do bucket só deixam cada conta ler e gravar
 * a própria pasta (`supabase/migrations/20261127000100_tournament_photos.sql`).
 *
 * Regras:
 * - envio depois que o torneio que usa a foto foi salvo (só fotos referenciadas sobem);
 * - download sob demanda, autenticado, quando a foto não está neste aparelho;
 * - remoção **pela API do Storage** (trocar, remover, excluir o torneio, excluir a conta):
 *   apagar a linha por SQL deixaria o arquivo órfão.
 */

type Mime = 'image/webp' | 'image/jpeg';
const extension = (mime: Mime) => (mime === 'image/webp' ? 'webp' : 'jpg');

export function tournamentPhotoStorage(client: SupabaseClient, userId: string) {
  const bucket = () => client.storage.from(TOURNAMENT_PHOTO_BUCKET);
  const pathOf = (photoId: string, mime: Mime) => `${userId}/${photoId}.${extension(mime)}`;
  return {
    async upload(photoId: string, blob: Blob, mime: Mime): Promise<void> {
      const { error } = await bucket().upload(pathOf(photoId, mime), blob, {
        contentType: mime,
        upsert: false,
        cacheControl: '3600',
      });
      // Já enviada antes (o registro local não chegou a marcar): conta como enviada.
      if (error && !/exists|duplicate/i.test(error.message)) throw error;
    },
    async download(photoId: string, mime: Mime): Promise<Blob> {
      const { data, error } = await bucket().download(pathOf(photoId, mime));
      if (error || !data) throw error ?? new Error('download');
      return data;
    },
    /** Remove a foto nos dois formatos possíveis (não falha se não existir). */
    async remove(photoId: string): Promise<void> {
      const { error } = await bucket().remove([
        pathOf(photoId, 'image/webp'),
        pathOf(photoId, 'image/jpeg'),
      ]);
      if (error) throw error;
    },
    /** Apaga todas as fotos da conta (antes de excluí-la). Melhor esforço. */
    async removeAll(): Promise<boolean> {
      const { data, error } = await bucket().list(userId, { limit: 1000 });
      if (error) return false;
      const paths = (data ?? []).map((file) => `${userId}/${file.name}`);
      if (paths.length === 0) return true;
      const removed = await bucket().remove(paths);
      return !removed.error;
    },
  };
}

/** Fotos usadas pelos torneios deste navegador (id → formato). */
function referencedPhotos(tournaments: readonly Tournament[]): Map<string, Mime> {
  const map = new Map<string, Mime>();
  for (const t of tournaments) if (t.list?.kind === 'photo') map.set(t.list.photoId, t.list.mime);
  return map;
}

/**
 * Depois da sincronização dos registros: envia as fotos novas e apaga na conta as que
 * saíram. Erros de uma foto não param as outras; o que falhou fica para a próxima vez.
 * Devolve quantas falharam.
 */
export async function syncTournamentPhotos(options: {
  readonly client: SupabaseClient;
  readonly userId: string;
  readonly photos: TournamentPhotoStore;
  readonly tournaments: () => Promise<readonly Tournament[]>;
}): Promise<number> {
  const { userId, photos } = options;
  const storage = tournamentPhotoStorage(options.client, userId);
  const referenced = referencedPhotos(await options.tournaments());
  let failed = 0;
  for (const photo of await photos.list()) {
    if (photo.deleteFor.includes(userId)) {
      // Ainda usada por outro torneio (ex.: cópia de conflito): o arquivo fica na conta.
      if (!referenced.has(photo.photoId)) {
        try {
          await storage.remove(photo.photoId);
        } catch {
          failed += 1;
          continue;
        }
      }
      await photos.clearDeletion(photo.photoId, userId);
      continue;
    }
    if (!photo.blob || !referenced.has(photo.photoId) || photo.uploadedFor.includes(userId)) {
      continue;
    }
    setPhotoTransient(photo.photoId, 'uploading');
    try {
      await storage.upload(photo.photoId, photo.blob, photo.mime);
      await photos.markUploaded(photo.photoId, userId);
      setPhotoTransient(photo.photoId, null);
    } catch {
      failed += 1;
      setPhotoTransient(photo.photoId, 'failed');
    }
  }
  notifyPhotosChanged();
  return failed;
}

/** Liga o download sob demanda das fotos que não estão neste aparelho (com conta). */
export function enablePhotoDownloads(options: {
  readonly client: () => Promise<SupabaseClient>;
  readonly userId: string;
  readonly photos: TournamentPhotoStore;
  readonly tournaments: () => Promise<readonly Tournament[]>;
}): () => void {
  const inFlight = new Map<string, Promise<boolean>>();
  setPhotoDownloader((photoId) => {
    const running = inFlight.get(photoId);
    if (running) return running;
    const job = (async () => {
      const mime = referencedPhotos(await options.tournaments()).get(photoId);
      if (!mime) return false;
      const client = await options.client();
      const blob = await tournamentPhotoStorage(client, options.userId).download(photoId, mime);
      await options.photos.put(photoId, blob, mime, [options.userId]);
      notifyPhotosChanged();
      return true;
    })()
      .catch(() => false)
      .finally(() => inFlight.delete(photoId));
    inFlight.set(photoId, job);
    return job;
  });
  return () => setPhotoDownloader(null);
}
