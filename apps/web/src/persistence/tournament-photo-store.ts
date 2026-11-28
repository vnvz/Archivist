import { promisifyRequest, transactionDone } from '../lib/idb';
import { TOURNAMENT_PHOTOS_STORE } from './user-db';

/**
 * Fotos das listas usadas nos torneios (spec 09 §4.1), no object store `tournamentPhotos`
 * do banco do usuário. O registro do torneio guarda só os metadados; o arquivo fica aqui,
 * para o JSON sincronizado continuar pequeno.
 *
 * Com conta, cada foto também vai para o bucket privado `tournament-photos`
 * (`account/tournament-photos.ts`). Este store guarda o estado disso:
 * - `uploadedFor`: contas em que o arquivo já está;
 * - pendência de remoção: quando a foto sai daqui (trocada, removida, torneio excluído) mas
 *   o arquivo ainda está numa conta, fica um registro sem `blob` com `deleteFor`, até a
 *   sincronização apagá-lo **pela API do Storage** (por SQL ficaria órfão).
 */

export interface StoredPhoto {
  readonly photoId: string;
  /** `null` = só a pendência de remoção na conta. */
  readonly blob: Blob | null;
  readonly mime: 'image/webp' | 'image/jpeg';
  readonly uploadedFor: readonly string[];
  readonly deleteFor: readonly string[];
}

export class TournamentPhotoStore {
  constructor(private readonly open: () => Promise<IDBDatabase>) {}

  private async tx<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => Promise<T> | T,
  ): Promise<T> {
    const db = await this.open();
    const tx = db.transaction(TOURNAMENT_PHOTOS_STORE, mode);
    const result = await run(tx.objectStore(TOURNAMENT_PHOTOS_STORE));
    await transactionDone(tx);
    return result;
  }

  get(photoId: string): Promise<StoredPhoto | null> {
    return this.tx('readonly', async (store) => {
      const value = (await promisifyRequest(store.get(photoId))) as StoredPhoto | undefined;
      return value ?? null;
    });
  }

  /** Arquivo da foto neste navegador (`null` se não está aqui). */
  async blob(photoId: string): Promise<Blob | null> {
    return (await this.get(photoId))?.blob ?? null;
  }

  /** Foto nova (ainda em nenhuma conta), ou o arquivo baixado de uma conta. */
  put(photoId: string, blob: Blob, mime: StoredPhoto['mime'], uploadedFor: string[] = []) {
    return this.tx('readwrite', (store) => {
      store.put({ photoId, blob, mime, uploadedFor, deleteFor: [] } satisfies StoredPhoto);
    });
  }

  markUploaded(photoId: string, userId: string): Promise<void> {
    return this.tx('readwrite', async (store) => {
      const value = (await promisifyRequest(store.get(photoId))) as StoredPhoto | undefined;
      if (!value || value.uploadedFor.includes(userId)) return;
      store.put({ ...value, uploadedFor: [...value.uploadedFor, userId] });
    });
  }

  /**
   * Tira a foto deste navegador. Se o arquivo já está em alguma conta, fica a pendência de
   * remoção lá (a sincronização apaga e depois chama `clearDeletion`).
   */
  remove(photoId: string): Promise<void> {
    return this.tx('readwrite', async (store) => {
      const value = (await promisifyRequest(store.get(photoId))) as StoredPhoto | undefined;
      if (!value) return;
      const deleteFor = [...new Set([...value.deleteFor, ...value.uploadedFor])];
      if (deleteFor.length === 0) store.delete(photoId);
      else store.put({ ...value, blob: null, uploadedFor: [], deleteFor });
    });
  }

  /** Remoção na conta concluída (ou o arquivo não existia lá). */
  clearDeletion(photoId: string, userId: string): Promise<void> {
    return this.tx('readwrite', async (store) => {
      const value = (await promisifyRequest(store.get(photoId))) as StoredPhoto | undefined;
      if (!value) return;
      const deleteFor = value.deleteFor.filter((id) => id !== userId);
      if (!value.blob && deleteFor.length === 0) store.delete(photoId);
      else store.put({ ...value, deleteFor });
    });
  }

  list(): Promise<readonly StoredPhoto[]> {
    return this.tx(
      'readonly',
      async (store) => (await promisifyRequest(store.getAll())) as StoredPhoto[],
    );
  }

  /** Apaga tudo (excluir os dados deste navegador). */
  clear(): Promise<void> {
    return this.tx('readwrite', (store) => {
      store.clear();
    });
  }
}
