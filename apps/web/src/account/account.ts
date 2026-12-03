import { useSyncExternalStore } from 'react';
import {
  SyncRemoteError,
  binderSyncCollection,
  deckSyncCollection,
  syncAll,
  refusedKey,
  wantlistSyncCollection,
  tierlistSyncCollection,
  tournamentSyncCollection,
  type SyncChange,
  type RefusedRecord,
  type Tournament,
} from '@ga-deckbuilder/core';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { messages } from '../i18n/store';
import { publishBinderEvent, subscribeBinderEvents } from '../persistence/binder-events';
import { publishDeckEvent, subscribeDeckEvents } from '../persistence/deck-events';
import { IndexedDbSyncBaseStore } from '../persistence/sync-base-store';
import { publishWantlistEvent, subscribeWantlistEvents } from '../persistence/wantlist-events';
import { publishTierlistEvent, subscribeTierlistEvents } from '../persistence/tierlist-events';
import {
  publishTournamentEvent,
  subscribeTournamentEvents,
} from '../persistence/tournament-events';
import {
  binderRepository,
  deckRepository,
  newDeckId,
  openUserDb,
  tierlistRepository,
  tournamentPhotos,
  tournamentRepository,
  wantlistRepository,
} from '../services';
import { AUTH_STORAGE_KEY, RETURN_HASH_KEY, accountConfig, type Provider } from './config';
import { sharedLinks } from './shared-links';
import { SupabaseSyncRemote } from './supabase-remote';
import {
  enablePhotoDownloads,
  syncTournamentPhotos,
  tournamentPhotoStorage,
} from './tournament-photos';
import { accountUserFrom, type AccountUser } from './user';

/**
 * Conta opcional (login com Google ou Discord pelo Supabase) e sincronização
 * dos decks, wantlists, tierlists, torneios e binders. Sem conta, nada muda: os dados ficam no navegador.
 *
 * O cliente do Supabase só é carregado (import dinâmico) quando há sessão
 * salva, retorno de login na URL ou quando a pessoa clica em "Entrar".
 */

export type { AccountUser } from './user';

export type SyncPhase = 'idle' | 'syncing' | 'ok' | 'offline' | 'error';
/** `rate`: limite de gravações por minuto da conta (o banco recusa o excesso). */
export type SyncErrorKind = 'auth' | 'server' | 'storage' | 'rate';

export interface AccountState {
  /** `disabled` = contas não configuradas neste site. */
  readonly status: 'disabled' | 'loading' | 'signed-out' | 'signed-in';
  readonly user: AccountUser | null;
  readonly sync: {
    readonly phase: SyncPhase;
    readonly lastSyncAt: string | null;
    readonly error: SyncErrorKind | null;
    /** Conflitos resolvidos nesta visita (cópias criadas). */
    readonly conflicts: number;
    /** Registros que a nuvem recusou (ficam só neste navegador; spec 10). */
    readonly refused: readonly RefusedRecord[];
  };
  /**
   * Falha no login. Só um código: o texto de erro que chega na URL do retorno
   * pode ter sido montado por terceiros e nunca é exibido (vai para o console).
   */
  readonly signInError: 'cancelled' | 'failed' | null;
  /** Foto de perfil enviada pela pessoa (`data:` URL); `null` = inicial do nome. */
  readonly avatar: string | null;
}

const INITIAL_SYNC: AccountState['sync'] = {
  phase: 'idle',
  lastSyncAt: null,
  error: null,
  conflicts: 0,
  refused: [],
};

let state: AccountState = {
  status: accountConfig ? 'loading' : 'disabled',
  user: null,
  sync: INITIAL_SYNC,
  signInError: null,
  avatar: null,
};
const listeners = new Set<() => void>();

function setState(patch: Partial<AccountState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function setSync(patch: Partial<AccountState['sync']>): void {
  setState({ sync: { ...state.sync, ...patch } });
}

export function getAccountState(): AccountState {
  return state;
}

export function subscribeAccount(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAccount(): AccountState {
  return useSyncExternalStore(subscribeAccount, getAccountState, getAccountState);
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

let clientPromise: Promise<SupabaseClient> | null = null;

/** Cliente do Supabase da conta (carregado sob demanda); usado também pelos links curtos. */
export function accountClient(): Promise<SupabaseClient> {
  return loadClient();
}

function loadClient(): Promise<SupabaseClient> {
  if (!accountConfig) return Promise.reject(new Error('Accounts are not configured.'));
  const { url, key } = accountConfig;
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) => {
    const client = createClient(url, key, {
      auth: {
        flowType: 'pkce',
        storageKey: AUTH_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    // Não chamar o cliente dentro deste callback (recomendação do Supabase): só agenda.
    client.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => applySession(session), 0);
    });
    return client;
  });
  clientPromise.catch(() => {
    clientPromise = null;
  });
  return clientPromise;
}

function hasStoredSession(): boolean {
  try {
    return localStorage.getItem(AUTH_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function authCallbackParams(): URLSearchParams | null {
  const params = new URLSearchParams(location.search);
  return params.has('code') || params.has('error') ? params : null;
}

/** Remove os parâmetros do retorno do login e volta para a tela de onde a pessoa saiu. */
function cleanCallbackUrl(): void {
  let hash = location.hash;
  try {
    hash = sessionStorage.getItem(RETURN_HASH_KEY) ?? hash;
    sessionStorage.removeItem(RETURN_HASH_KEY);
  } catch {
    // Sem sessionStorage: fica na tela atual.
  }
  history.replaceState(history.state, '', location.pathname + hash);
  if (hash !== location.hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

let initialized = false;

/** Chamado uma vez ao abrir o app. */
export function initAccount(): void {
  if (initialized || !accountConfig) return;
  initialized = true;
  const callback = authCallbackParams();
  if (!callback && !hasStoredSession()) {
    setState({ status: 'signed-out' });
    return;
  }
  loadClient()
    .then(async (client) => {
      const { data, error } = await client.auth.getSession();
      if (callback) {
        const code = callback.get('error');
        if ((code || error) && !data.session) {
          console.warn('Sign-in failed', code, callback.get('error_description') ?? error?.message);
          setState({ signInError: code === 'access_denied' ? 'cancelled' : 'failed' });
        }
        cleanCallbackUrl();
      }
      applySession(data.session);
    })
    .catch((error: unknown) => {
      console.warn('Account client failed', error);
      setState({ status: 'signed-out', signInError: 'failed' });
    });
}

function userFrom(session: Session): AccountUser {
  return accountUserFrom(session.user);
}

function applySession(session: Session | null): void {
  if (!session) {
    stopSync();
    if (state.status !== 'signed-out' || state.user) {
      setState({ status: 'signed-out', user: null, sync: INITIAL_SYNC, avatar: null });
    }
    return;
  }
  const user = userFrom(session);
  const changedUser = state.user?.id !== user.id;
  setState({
    status: 'signed-in',
    user,
    signInError: null,
    ...(changedUser ? { sync: INITIAL_SYNC, avatar: cachedAvatar(user.id) } : {}),
  });
  if (changedUser) {
    startSync(user.id);
    void loadAvatar(user.id);
  }
}

// ---------------------------------------------------------------------------
// Foto de perfil (tabela privada `user_profiles`)
// ---------------------------------------------------------------------------

/** Cópia local da foto, para ela aparecer na hora ao abrir o app. */
const AVATAR_CACHE_KEY = 'archivist-avatar';

function cachedAvatar(userId: string): string | null {
  try {
    const raw = localStorage.getItem(AVATAR_CACHE_KEY);
    const cached = raw ? (JSON.parse(raw) as { userId?: string; avatar?: string }) : null;
    return cached?.userId === userId && typeof cached.avatar === 'string' ? cached.avatar : null;
  } catch {
    return null;
  }
}

function cacheAvatar(userId: string, avatar: string | null): void {
  try {
    if (avatar) localStorage.setItem(AVATAR_CACHE_KEY, JSON.stringify({ userId, avatar }));
    else localStorage.removeItem(AVATAR_CACHE_KEY);
  } catch {
    // Sem armazenamento: a foto vem do servidor a cada visita.
  }
}

async function loadAvatar(userId: string): Promise<void> {
  try {
    const client = await loadClient();
    const { data, error } = await client
      .from('user_profiles')
      .select('avatar')
      .eq('user_id', userId)
      .maybeSingle();
    // Tabela ainda não criada no banco, ou sem conexão: mantém o que houver.
    if (error) return;
    if (state.user?.id !== userId) return;
    const avatar = (data as { avatar: string | null } | null)?.avatar ?? null;
    cacheAvatar(userId, avatar);
    setState({ avatar });
  } catch {
    // Idem.
  }
}

/** Grava a foto de perfil (já preparada por `avatarFromFile`) ou remove (`null`). */
export async function saveAvatar(avatar: string | null): Promise<void> {
  const user = state.user;
  if (!user) return;
  const client = await loadClient();
  const { error } = await client
    .from('user_profiles')
    .upsert({ user_id: user.id, avatar }, { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
  cacheAvatar(user.id, avatar);
  setState({ avatar });
}

export async function signIn(provider: Provider): Promise<void> {
  setState({ signInError: null });
  try {
    sessionStorage.setItem(RETURN_HASH_KEY, location.hash);
  } catch {
    // Sem sessionStorage: volta para a tela inicial.
  }
  try {
    const client = await loadClient();
    const { error } = await client.auth.signInWithOAuth({
      provider,
      options: { redirectTo: location.origin + location.pathname },
    });
    if (error) throw error;
    // Sucesso: o navegador segue para o provedor.
  } catch (error) {
    console.warn('Sign-in failed', error);
    setState({ signInError: 'failed' });
  }
}

/** Sai só neste navegador; os registros (decks, wantlists, binders…) continuam aqui. */
export async function signOut(): Promise<void> {
  const client = await loadClient();
  stopSync();
  await client.auth.signOut({ scope: 'local' });
  // A foto não fica neste navegador depois de sair (computador compartilhado).
  if (state.user) cacheAvatar(state.user.id, null);
  applySession(null);
}

/** Por que a exclusão da conta falhou (a interface traduz). */
export type DeleteAccountFailure = 'network' | 'not-set-up' | 'server';

export class DeleteAccountError extends Error {
  override readonly name = 'DeleteAccountError';
  constructor(
    readonly reason: DeleteAccountFailure,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Exclui a conta e todos os registros guardados nela (decks, wantlists, binders…) (função
 * `delete_my_account` do banco; supabase/migrations/). Com `wipeLocal`, apaga
 * também os registros deste navegador; sem, eles continuam aqui.
 * Outros dispositivos saem da conta quando a sessão deles expirar.
 */
export async function deleteAccount({ wipeLocal }: { wipeLocal: boolean }): Promise<void> {
  const user = state.user;
  if (!user) return;
  const client = await loadClient();
  stopSync();
  const remove = async () => {
    // Imagens dos links curtos: só a API do Storage as apaga (por SQL ficariam órfãs).
    // Melhor esforço: se falhar, a conta é excluída mesmo assim (docs/ACCOUNTS.md §8).
    await sharedLinks(client, user.id)
      .removeAllImages()
      .catch(() => false);
    // Fotos das listas dos torneios (bucket privado), também só pela API do Storage.
    await tournamentPhotoStorage(client, user.id)
      .removeAll()
      .catch(() => false);
    const { error } = await client.rpc('delete_my_account');
    if (!error) return;
    const offline = navigator.onLine === false || /fetch|network/i.test(error.message);
    // PGRST202: a função não existe no banco (migração não aplicada).
    const reason = offline ? 'network' : error.code === 'PGRST202' ? 'not-set-up' : 'server';
    throw new DeleteAccountError(reason, error.message);
  };
  try {
    // Mesma trava da sincronização: nenhuma aba está enviando dados durante a exclusão.
    if (navigator.locks) await navigator.locks.request('archivist-sync', remove);
    else await remove();
  } catch (error) {
    startSync(user.id); // nada foi excluído: a conta continua funcionando
    throw error;
  }
  await bases.clear(user.id);
  cacheAvatar(user.id, null);
  if (wipeLocal) await wipeLocalData();
  try {
    await client.auth.signOut({ scope: 'local' });
  } catch {
    // A sessão já não vale no servidor; basta esquecê-la aqui.
  }
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Sem armazenamento: nada a remover.
  }
  applySession(null);
}

/**
 * Apaga todos os decks, wantlists, tierlists, torneios e binders deste navegador
 * (inclusive os ilegíveis), com as fotos das listas.
 */
async function wipeLocalData(): Promise<void> {
  for (const record of await deckRepository.list()) {
    const id = record.kind === 'deck' ? record.deck.id : record.id;
    await deckRepository.delete(id);
    publishDeckEvent({ type: 'deleted', id });
  }
  for (const record of await wantlistRepository.list()) {
    const id = record.kind === 'wantlist' ? record.wantlist.id : record.id;
    await wantlistRepository.delete(id);
    publishWantlistEvent({ type: 'deleted', id });
  }
  for (const record of await tierlistRepository.list()) {
    const id = record.kind === 'tierlist' ? record.tierlist.id : record.id;
    await tierlistRepository.delete(id);
    publishTierlistEvent({ type: 'deleted', id });
  }
  for (const record of await tournamentRepository.list()) {
    const id = record.kind === 'tournament' ? record.tournament.id : record.id;
    await tournamentRepository.delete(id);
    publishTournamentEvent({ type: 'deleted', id });
  }
  for (const record of await binderRepository.list()) {
    const id = record.kind === 'binder' ? record.binder.id : record.id;
    await binderRepository.delete(id);
    publishBinderEvent({ type: 'deleted', id });
  }
  await tournamentPhotos.clear();
}

/** Torneios legíveis deste navegador (para saber quais fotos estão em uso). */
async function localTournaments(): Promise<Tournament[]> {
  return (await tournamentRepository.list()).flatMap((r) =>
    r.kind === 'tournament' ? [r.tournament] : [],
  );
}

// ---------------------------------------------------------------------------
// Sincronização
// ---------------------------------------------------------------------------

/** Espera após uma alteração local antes de enviar (junta edições seguidas). */
const CHANGE_DELAY_MS = 2000;
/** Verificação periódica enquanto a página está visível. */
const POLL_MS = 5 * 60 * 1000;
/** Novas tentativas depois de uma falha. */
const RETRY_MS = [15_000, 60_000, 5 * 60_000];
/** Depois de bater no limite de gravações (janela de 1 minuto no banco). */
const RATE_LIMIT_RETRY_MS = 65_000;

interface SyncSession {
  readonly userId: string;
  readonly dispose: () => void;
  timer: ReturnType<typeof setTimeout> | null;
  running: boolean;
  again: boolean;
  failures: number;
  /** Recusas da nuvem por `refusedKey`: não se reenvia o mesmo registro na mesma revisão. */
  refused: ReadonlyMap<string, RefusedRecord>;
}

let session: SyncSession | null = null;
/** Verdadeiro enquanto a sincronização avisa a interface (para não se disparar sozinha). */
let publishingOwnChange = false;

const bases = new IndexedDbSyncBaseStore(openUserDb);

function own(publish: (change: SyncChange) => void) {
  return (change: SyncChange) => {
    publishingOwnChange = true;
    try {
      publish(change);
    } finally {
      publishingOwnChange = false;
    }
  };
}

function startSync(userId: string): void {
  stopSync();
  const onLocalChange = () => {
    if (!publishingOwnChange) requestSync(CHANGE_DELAY_MS);
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') requestSync(0);
  };
  const onOnline = () => requestSync(0);
  const unsubscribeDecks = subscribeDeckEvents(onLocalChange);
  const unsubscribeWantlists = subscribeWantlistEvents(onLocalChange);
  const unsubscribeTierlists = subscribeTierlistEvents(onLocalChange);
  const unsubscribeTournaments = subscribeTournamentEvents(onLocalChange);
  const unsubscribeBinders = subscribeBinderEvents(onLocalChange);
  const disablePhotoDownloads = enablePhotoDownloads({
    client: loadClient,
    userId,
    photos: tournamentPhotos,
    tournaments: localTournaments,
  });
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  const poll = setInterval(() => {
    if (document.visibilityState === 'visible') requestSync(0);
  }, POLL_MS);
  session = {
    userId,
    timer: null,
    running: false,
    again: false,
    failures: 0,
    refused: new Map(),
    dispose() {
      unsubscribeDecks();
      unsubscribeWantlists();
      unsubscribeTierlists();
      unsubscribeTournaments();
      unsubscribeBinders();
      disablePhotoDownloads();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      clearInterval(poll);
      if (this.timer) clearTimeout(this.timer);
    },
  };
  requestSync(0);
}

function stopSync(): void {
  session?.dispose();
  session = null;
}

/** Agenda uma sincronização (ou antecipa uma já agendada). */
export function requestSync(delayMs = 0): void {
  const current = session;
  if (!current) return;
  if (current.running) {
    current.again = true;
    return;
  }
  if (current.timer) clearTimeout(current.timer);
  current.timer = setTimeout(() => {
    current.timer = null;
    void runSync(current);
  }, delayMs);
}

async function runSync(current: SyncSession): Promise<void> {
  if (session !== current) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setSync({ phase: 'offline' });
    return;
  }
  current.running = true;
  current.again = false;
  setSync({ phase: 'syncing' });
  try {
    const client = await loadClient();
    const work = () =>
      syncAll({
        userId: current.userId,
        remote: new SupabaseSyncRemote(client),
        bases,
        collections: [
          deckSyncCollection(deckRepository, own(publishDeckEvent)),
          wantlistSyncCollection(wantlistRepository, own(publishWantlistEvent)),
          tierlistSyncCollection(tierlistRepository, own(publishTierlistEvent)),
          tournamentSyncCollection(tournamentRepository, own(publishTournamentEvent)),
          binderSyncCollection(binderRepository, own(publishBinderEvent)),
        ],
        newId: newDeckId,
        copyName: (name) => messages().account.conflictCopy(name),
        refused: current.refused,
      }).then(async (result) => {
        // Fotos das listas: depois dos registros (só sobem as de torneios já salvos).
        // Falha numa foto não derruba a sincronização: fica marcada e volta na próxima.
        await syncTournamentPhotos({
          client,
          userId: current.userId,
          photos: tournamentPhotos,
          tournaments: localTournaments,
        }).catch(() => 0);
        return result;
      });
    // Uma aba por vez (Web Locks): duas abas enviando o mesmo registro gerariam conflito falso.
    const summary = navigator.locks
      ? await navigator.locks.request('archivist-sync', work)
      : await work();
    if (session !== current) return;
    current.failures = 0;
    current.refused = new Map(
      summary.refused.map((record: RefusedRecord) => [
        refusedKey(record.kind, record.id, record.revision),
        record,
      ]),
    );
    if (summary.refused.length > 0)
      console.warn('Sync: records refused by the cloud', summary.refused);
    setSync({
      phase: 'ok',
      error: null,
      lastSyncAt: new Date().toISOString(),
      conflicts: state.sync.conflicts + summary.conflicts,
      refused: summary.refused,
    });
    // Algo ficou para depois (registro em edição): tenta de novo em breve.
    if (summary.deferred > 0) current.again = true;
  } catch (error) {
    if (session !== current) return;
    // `rejected`/`quota` valem por registro e são tratados dentro da rodada (syncAll); se
    // chegarem aqui (ex.: na leitura), contam como falha do servidor.
    const remoteKind = error instanceof SyncRemoteError ? error.kind : 'storage';
    const kind = remoteKind === 'rejected' || remoteKind === 'quota' ? 'server' : remoteKind;
    if (kind === 'network') {
      setSync({ phase: 'offline', error: null });
    } else {
      setSync({ phase: 'error', error: kind });
      if (kind === 'auth' || kind === 'rate') console.warn('Sync paused:', kind, error);
      else console.error('Sync failed', error);
    }
    // Limite por minuto: esperar a janela virar; tentar antes só gastaria requisições.
    const delay =
      kind === 'rate'
        ? RATE_LIMIT_RETRY_MS
        : RETRY_MS[Math.min(current.failures, RETRY_MS.length - 1)]!;
    current.failures++;
    current.running = false;
    requestSync(delay);
    return;
  } finally {
    current.running = false;
  }
  if (current.again) requestSync(CHANGE_DELAY_MS);
}
