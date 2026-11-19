import { useSyncExternalStore } from 'react';
import {
  SyncRemoteError,
  deckSyncCollection,
  syncAll,
  wantlistSyncCollection,
  type SyncChange,
} from '@ga-deckbuilder/core';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { messages } from '../i18n/store';
import { publishDeckEvent, subscribeDeckEvents } from '../persistence/deck-events';
import { IndexedDbSyncBaseStore } from '../persistence/sync-base-store';
import { publishWantlistEvent, subscribeWantlistEvents } from '../persistence/wantlist-events';
import { deckRepository, newDeckId, openUserDb, wantlistRepository } from '../services';
import { AUTH_STORAGE_KEY, RETURN_HASH_KEY, accountConfig, type Provider } from './config';
import { SupabaseSyncRemote } from './supabase-remote';

/**
 * Conta opcional (login com Google ou Discord pelo Supabase) e sincronização
 * dos decks e wantlists. Sem conta, nada muda: os dados ficam no navegador.
 *
 * O cliente do Supabase só é carregado (import dinâmico) quando há sessão
 * salva, retorno de login na URL ou quando a pessoa clica em "Entrar".
 */

export interface AccountUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly provider: string;
}

export type SyncPhase = 'idle' | 'syncing' | 'ok' | 'offline' | 'error';
export type SyncErrorKind = 'auth' | 'server' | 'storage';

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
  };
  /** Falha no login (mensagem do provedor ou da rede). */
  readonly signInError: string | null;
}

const INITIAL_SYNC: AccountState['sync'] = {
  phase: 'idle',
  lastSyncAt: null,
  error: null,
  conflicts: 0,
};

let state: AccountState = {
  status: accountConfig ? 'loading' : 'disabled',
  user: null,
  sync: INITIAL_SYNC,
  signInError: null,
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
        const failure =
          callback.get('error_description') ?? callback.get('error') ?? error?.message;
        if (failure && !data.session) setState({ signInError: failure });
        cleanCallbackUrl();
      }
      applySession(data.session);
    })
    .catch((error: unknown) => {
      setState({
        status: 'signed-out',
        signInError: error instanceof Error ? error.message : String(error),
      });
    });
}

function userFrom(session: Session): AccountUser {
  const { user } = session;
  const meta = user.user_metadata as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const email = user.email ?? '';
  const name =
    text(meta['full_name']) ||
    text(meta['name']) ||
    text(
      meta['custom_claims'] && (meta['custom_claims'] as Record<string, unknown>)['global_name'],
    ) ||
    text(meta['user_name']) ||
    email.split('@')[0] ||
    '?';
  const provider =
    typeof user.app_metadata['provider'] === 'string' ? user.app_metadata['provider'] : '';
  return { id: user.id, name, email, provider };
}

function applySession(session: Session | null): void {
  if (!session) {
    stopSync();
    if (state.status !== 'signed-out' || state.user) {
      setState({ status: 'signed-out', user: null, sync: INITIAL_SYNC });
    }
    return;
  }
  const user = userFrom(session);
  const changedUser = state.user?.id !== user.id;
  setState({
    status: 'signed-in',
    user,
    signInError: null,
    ...(changedUser ? { sync: INITIAL_SYNC } : {}),
  });
  if (changedUser) startSync(user.id);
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
    setState({ signInError: error instanceof Error ? error.message : String(error) });
  }
}

/** Sai só neste navegador; os decks e wantlists continuam aqui. */
export async function signOut(): Promise<void> {
  const client = await loadClient();
  stopSync();
  await client.auth.signOut({ scope: 'local' });
  applySession(null);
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

interface SyncSession {
  readonly userId: string;
  readonly dispose: () => void;
  timer: ReturnType<typeof setTimeout> | null;
  running: boolean;
  again: boolean;
  failures: number;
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
    dispose() {
      unsubscribeDecks();
      unsubscribeWantlists();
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
        ],
        newId: newDeckId,
        copyName: (name) => messages().account.conflictCopy(name),
      });
    // Uma aba por vez (Web Locks): duas abas enviando o mesmo registro gerariam conflito falso.
    const summary = navigator.locks
      ? await navigator.locks.request('archivist-sync', work)
      : await work();
    if (session !== current) return;
    current.failures = 0;
    setSync({
      phase: 'ok',
      error: null,
      lastSyncAt: new Date().toISOString(),
      conflicts: state.sync.conflicts + summary.conflicts,
    });
    // Algo ficou para depois (registro em edição): tenta de novo em breve.
    if (summary.deferred > 0) current.again = true;
  } catch (error) {
    if (session !== current) return;
    const kind = error instanceof SyncRemoteError ? error.kind : 'storage';
    if (kind === 'network') {
      setSync({ phase: 'offline', error: null });
    } else {
      setSync({ phase: 'error', error: kind });
      if (kind === 'auth') console.warn('Sync: session rejected', error);
      else console.error('Sync failed', error);
    }
    const delay = RETRY_MS[Math.min(current.failures, RETRY_MS.length - 1)]!;
    current.failures++;
    current.running = false;
    requestSync(delay);
    return;
  } finally {
    current.running = false;
  }
  if (current.again) requestSync(CHANGE_DELAY_MS);
}
