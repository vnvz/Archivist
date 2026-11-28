import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAccount } from '../../account/account';
import {
  photoDownloader,
  photoStatusVersion,
  subscribePhotoStatus,
  transient,
  type PhotoSyncState,
} from '../../persistence/photo-status';
import { tournamentPhotos } from '../../services';

/* Foto da lista na tela: URL local (baixando da conta se preciso) e estado de envio. */

export type { PhotoSyncState };

const useVersion = () => useSyncExternalStore(subscribePhotoStatus, photoStatusVersion);
/** URL local da foto (`null` enquanto não há o arquivo neste aparelho). Baixa se puder. */
export function usePhotoUrl(photoId: string): string | null {
  const v = useVersion();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let created: string | null = null;
    void tournamentPhotos
      .blob(photoId)
      .then(async (blob) => {
        if (!active) return;
        if (blob) {
          created = URL.createObjectURL(blob);
          setUrl(created);
        } else {
          setUrl(null);
          // Sem o arquivo aqui: baixa da conta (o aviso de mudança refaz este efeito).
          const download = photoDownloader();
          if (download) await download(photoId).catch(() => false);
        }
      })
      .catch(() => active && setUrl(null));
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [photoId, v]);
  return url;
}

export function usePhotoSyncState(photoId: string): PhotoSyncState {
  const v = useVersion();
  const userId = useAccount().user?.id ?? null;
  const [stored, setStored] = useState<PhotoSyncState>('local');
  useEffect(() => {
    let active = true;
    void tournamentPhotos.get(photoId).then((photo) => {
      if (!active) return;
      if (!photo?.blob) setStored('missing');
      else setStored(userId && photo.uploadedFor.includes(userId) ? 'uploaded' : 'local');
    });
    return () => {
      active = false;
    };
  }, [photoId, userId, v]);
  return transient.get(photoId) ?? stored;
}
