import { IndexedDbCatalogCache } from './catalog/indexeddb-cache';
import { ServerCatalogRemote } from './catalog/server-remote';
import { IndexedDbDeckRepository } from './persistence/indexeddb-deck-repository';

/**
 * Instâncias compartilhadas de serviços. Componentes importam daqui e nunca
 * criam clientes próprios — facilita substituir por dublês em testes.
 */
const serverUrl = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');

export const catalogRemote = new ServerCatalogRemote(serverUrl);
export const catalogCache = new IndexedDbCatalogCache();
export const deckRepository = new IndexedDbDeckRepository();

/** Identificador aleatório para novos decks (também fora de contexto seguro). */
export function newDeckId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const nowIso = () => new Date().toISOString();

/**
 * Pede ao navegador armazenamento persistente (reduz o risco de remoção
 * automática dos decks quando falta espaço). Sem efeito se não suportado.
 */
export function requestPersistentStorage(): void {
  navigator.storage?.persist?.().catch(() => undefined);
}
