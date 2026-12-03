import { IndexedDbCatalogCache } from './catalog/indexeddb-cache';
import { ServerCatalogRemote } from './catalog/server-remote';
import { IndexedDbPriceCache } from './prices/indexeddb-cache';
import { ServerPriceRemote } from './prices/server-remote';
import { IndexedDbDeckRepository } from './persistence/indexeddb-deck-repository';
import { IndexedDbWantlistRepository } from './persistence/indexeddb-wantlist-repository';
import { IndexedDbTierlistRepository } from './persistence/indexeddb-tierlist-repository';
import { IndexedDbTournamentRepository } from './persistence/indexeddb-tournament-repository';
import { IndexedDbBinderRepository } from './persistence/indexeddb-binder-repository';
import { TournamentPhotoStore } from './persistence/tournament-photo-store';
import { createUserDbOpener } from './persistence/user-db';

/**
 * Instâncias compartilhadas de serviços. Componentes importam daqui e nunca
 * criam clientes próprios — facilita substituir por dublês em testes.
 */
export const serverUrl = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');

export const catalogRemote = new ServerCatalogRemote(serverUrl);
export const catalogCache = new IndexedDbCatalogCache();
export const priceRemote = new ServerPriceRemote(serverUrl);
export const priceCache = new IndexedDbPriceCache();
// Uma conexão com o banco do usuário, compartilhada por todos os registros.
export const openUserDb = createUserDbOpener();
export const deckRepository = new IndexedDbDeckRepository({ open: openUserDb });
export const wantlistRepository = new IndexedDbWantlistRepository({ open: openUserDb });
export const tierlistRepository = new IndexedDbTierlistRepository({ open: openUserDb });
export const tournamentRepository = new IndexedDbTournamentRepository({ open: openUserDb });
export const binderRepository = new IndexedDbBinderRepository({ open: openUserDb });
/** Fotos das listas usadas nos torneios (arquivos; spec 09 §4.1). */
export const tournamentPhotos = new TournamentPhotoStore(openUserDb);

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
