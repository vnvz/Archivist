import { useSyncExternalStore } from 'react';

/**
 * Exclusão com "Desfazer" (decks, wantlists e tierlists): em vez de pedir confirmação, o
 * item some na hora e um aviso oferece "Desfazer". A exclusão de verdade (`commit`) só
 * acontece quando o aviso fecha ou quando outra exclusão começa. Se a aba fechar antes
 * disso, o item **não** é apagado: perder uma exclusão é melhor que perder um deck. Como
 * nada é gravado antes do fim, a sincronização da conta só vê a exclusão já decidida.
 *
 * Estado global (e não de uma tela) porque a exclusão também parte dos editores, que saem
 * da tela logo em seguida; o aviso fica no `App` (`ui/DeletionToast.tsx`), que também
 * mostra a falha, se a gravação não der certo.
 */

export interface PendingDeletion {
  /** Identificador do item escondido (deck, wantlist ou tierlist). */
  readonly id: string;
  /** Texto do aviso ("Deck “Silvie” excluído."). */
  readonly text: string;
  /** Texto se a gravação falhar ("Não foi possível excluir…; ele voltou."). */
  readonly failedText: string;
  /** Apaga de verdade. */
  readonly commit: () => Promise<void>;
}

export interface DeletionState {
  readonly pending: (PendingDeletion & { readonly key: number }) | null;
  readonly failure: { readonly text: string; readonly key: number } | null;
  readonly hidden: ReadonlySet<string>;
}

let state: DeletionState = { pending: null, failure: null, hidden: new Set() };
let counter = 0;
const listeners = new Set<() => void>();

function set(next: Partial<DeletionState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const without = (ids: ReadonlySet<string>, id: string) => new Set([...ids].filter((h) => h !== id));

/** Esconde o item e mostra o aviso. Uma exclusão anterior ainda pendente é gravada agora. */
export function requestDeletion(deletion: PendingDeletion): void {
  if (state.pending) commitDeletion();
  counter += 1;
  set({
    pending: { ...deletion, key: counter },
    failure: null,
    hidden: new Set([...state.hidden, deletion.id]),
  });
}

/** "Desfazer": o item volta para a lista; nada foi apagado. */
export function undoDeletion(): void {
  const { pending } = state;
  if (!pending) return;
  set({ pending: null, hidden: without(state.hidden, pending.id) });
}

/** Grava a exclusão pendente (o aviso fechou ou outra exclusão começou). */
export function commitDeletion(): void {
  const { pending } = state;
  if (!pending) return;
  set({ pending: null });
  // Apagado, o id continua escondido: assim o item não "pisca" de volta enquanto a lista
  // recarrega (ids nunca se repetem, então isso é inofensivo).
  pending.commit().catch(() => {
    counter += 1;
    set({
      hidden: without(state.hidden, pending.id),
      failure: { text: pending.failedText, key: counter },
    });
  });
}

/** Fecha o aviso de falha. */
export function dismissDeletionFailure(): void {
  if (state.failure) set({ failure: null });
}

export function useDeletionState(): DeletionState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}

/** Itens escondidos à espera da exclusão; as listas os filtram. */
export function useHiddenByDeletion(): ReadonlySet<string> {
  return useDeletionState().hidden;
}

/** Só para testes. */
export function deletionStateForTests(): DeletionState {
  return state;
}

/** Só para testes: volta ao estado inicial. */
export function resetPendingDeletionForTests(): void {
  state = { pending: null, failure: null, hidden: new Set() };
  listeners.clear();
}
