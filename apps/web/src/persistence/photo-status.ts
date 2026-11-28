/**
 * Estado transitório das fotos das listas de torneio (envio em andamento, falha) e o
 * download sob demanda. A sincronização da conta (`account/tournament-photos.ts`) escreve
 * aqui e a tela (`features/tournaments/usePhoto.ts`) lê, sem uma depender da outra.
 */

export type PhotoSyncState = 'local' | 'uploading' | 'uploaded' | 'failed' | 'missing';

export const transient = new Map<string, 'uploading' | 'failed'>();
const listeners = new Set<() => void>();
let version = 0;
export const photoStatusVersion = () => version;
let downloader: ((photoId: string) => Promise<boolean>) | null = null;
/** Quem baixa uma foto da conta (`null` sem conta). */
export const photoDownloader = () => downloader;

function emit() {
  version += 1;
  for (const l of listeners) l();
}

export function subscribePhotoStatus(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A sincronização marca envio em andamento/falha; `null` volta ao estado gravado. */
export function setPhotoTransient(photoId: string, state: 'uploading' | 'failed' | null): void {
  if (state) transient.set(photoId, state);
  else transient.delete(photoId);
  emit();
}

/** Algo mudou no store de fotos (envio concluído, download, remoção). */
export function notifyPhotosChanged(): void {
  emit();
}

export function setPhotoDownloader(fn: ((photoId: string) => Promise<boolean>) | null): void {
  downloader = fn;
  emit();
}
