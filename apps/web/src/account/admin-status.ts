import { useEffect, useSyncExternalStore } from 'react';
import { accountClient, useAccount } from './account';

/**
 * "Esta conta é admin?" (spec 13, parte A; docs/ADMIN.md §1), para o menu da conta mostrar o
 * link do painel. Só conforto de interface: quem decide o acesso é o banco (`admin_dashboard`
 * recusa quem não está em `admins`). Na dúvida, esconde: qualquer erro (sem rede, função ainda
 * não aplicada `PGRST202`/404, `42501`) conta como "não é admin".
 */

/** Interpreta a resposta de `am_i_admin()`: só `true` sem erro é admin. */
export function isAdminResponse(data: unknown, error: unknown): boolean {
  return !error && data === true;
}

/** Pergunta ao banco; nunca rejeita (erro = `false`). */
export type AdminFetcher = () => Promise<boolean>;

/** `pending` = ainda perguntando (a tela mostra "carregando", não "sem acesso"). */
export type AdminStatus = 'pending' | 'yes' | 'no';

export interface AdminStatusStore {
  /** Pergunta uma vez por conta; repetir para a mesma conta não chama de novo. */
  check(userId: string): void;
  /** `true` só se a resposta para esta conta já chegou e foi "sim". */
  get(userId: string | null): boolean;
  /** Estado da resposta para esta conta; outra conta ou nenhuma pergunta ainda = `pending`. */
  status(userId: string): AdminStatus;
  /** Esquece a resposta (saiu da conta). */
  clear(): void;
  subscribe(listener: () => void): () => void;
  snapshot(): unknown;
}

/** Guarda em memória a resposta da conta atual. Exportada para os testes. */
export function createAdminStatusStore(fetcher: AdminFetcher): AdminStatusStore {
  /** `value: null` = pergunta em andamento. */
  let current: { readonly userId: string; readonly value: boolean | null } | null = null;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  return {
    check(userId) {
      if (current?.userId === userId) return;
      current = { userId, value: null };
      void fetcher()
        .catch(() => false)
        .then((value) => {
          // Trocou de conta (ou saiu) enquanto esperava: descarta.
          if (current?.userId !== userId) return;
          current = { userId, value };
          notify();
        });
    },
    get(userId) {
      return userId !== null && current?.userId === userId && current.value === true;
    },
    status(userId) {
      if (current?.userId !== userId || current.value === null) return 'pending';
      return current.value ? 'yes' : 'no';
    },
    clear() {
      if (current === null) return;
      current = null;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => current,
  };
}

const store = createAdminStatusStore(async () => {
  try {
    const client = await accountClient();
    const { data, error } = await client.rpc('am_i_admin');
    return isAdminResponse(data, error);
  } catch {
    return false;
  }
});

/**
 * A conta logada está na lista de administradores? Uma chamada por login. Sem conta (ou
 * contas desligadas no site) = `no`; conta ainda carregando ou resposta a caminho = `pending`.
 */
export function useAdminStatus(): AdminStatus {
  const account = useAccount();
  const userId = account.status === 'signed-in' ? (account.user?.id ?? null) : null;
  useSyncExternalStore(store.subscribe, store.snapshot);
  useEffect(() => {
    if (userId) store.check(userId);
    else store.clear();
  }, [userId]);
  if (userId) return store.status(userId);
  return account.status === 'loading' ? 'pending' : 'no';
}

/** `true` quando a conta logada está na lista de administradores (na dúvida, `false`). */
export function useIsAdmin(): boolean {
  return useAdminStatus() === 'yes';
}
