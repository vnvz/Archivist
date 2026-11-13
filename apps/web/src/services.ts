import { IndexedDbCatalogCache } from './catalog/indexeddb-cache';
import { ServerCatalogRemote } from './catalog/server-remote';

/**
 * Instâncias compartilhadas de serviços. Componentes importam daqui e nunca
 * criam clientes próprios — facilita substituir por dublês em testes.
 */
const serverUrl = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');

export const catalogRemote = new ServerCatalogRemote(serverUrl);
export const catalogCache = new IndexedDbCatalogCache();
