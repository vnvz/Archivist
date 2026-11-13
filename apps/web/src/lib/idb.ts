/** Utilitários mínimos sobre a API nativa do IndexedDB (sem dependências). */

export function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Falha no IndexedDB'));
  });
}

export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Falha na transação do IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new Error('Transação do IndexedDB abortada'));
  });
}

export interface OpenDatabaseOptions {
  readonly name: string;
  readonly version: number;
  /** Cria/atualiza object stores. `oldVersion` permite migrações incrementais. */
  readonly upgrade: (db: IDBDatabase, oldVersion: number) => void;
  /** Fábrica injetável (testes); padrão: `globalThis.indexedDB`. */
  readonly factory?: IDBFactory | undefined;
}

/**
 * Abre o banco e devolve uma função que reutiliza a conexão. Se a abertura
 * falhar, a próxima chamada tenta de novo. Quando outra aba pede uma versão
 * nova do banco, a conexão é fechada para não bloquear a atualização.
 */
export function createDatabaseOpener(options: OpenDatabaseOptions): () => Promise<IDBDatabase> {
  let db: Promise<IDBDatabase> | null = null;
  return () => {
    db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const factory = options.factory ?? globalThis.indexedDB;
      if (typeof factory === 'undefined') {
        reject(new Error('IndexedDB indisponível neste navegador.'));
        return;
      }
      const request = factory.open(options.name, options.version);
      request.onupgradeneeded = (event) => options.upgrade(request.result, event.oldVersion);
      request.onsuccess = () => {
        const connection = request.result;
        connection.onversionchange = () => {
          connection.close();
          db = null;
        };
        resolve(connection);
      };
      request.onerror = () => reject(request.error ?? new Error('Falha ao abrir o IndexedDB'));
      request.onblocked = () =>
        reject(new Error('IndexedDB bloqueado por outra aba aberta com uma versão antiga do app.'));
    });
    db.catch(() => {
      db = null;
    });
    return db;
  };
}
