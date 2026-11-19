import { useSyncExternalStore } from 'react';
import type { FeedbackKind } from '@ga-deckbuilder/core';

/**
 * Estado do formulário de contato, fora dos componentes: o diálogo é um só
 * (em `App`) e qualquer tela abre ele (rodapé, telas de erro, `#/feedback`).
 * O rascunho sobrevive a fechar o diálogo e a uma falha no envio; só é
 * apagado depois de um envio bem-sucedido.
 */
export interface FeedbackDraft {
  readonly kind: FeedbackKind;
  readonly message: string;
  readonly email: string;
  /** Anexar o contexto técnico (marcado por padrão; a pessoa vê e pode desmarcar). */
  readonly includeContext: boolean;
  /** Anexar o deck aberto no editor (desmarcado por padrão). */
  readonly includeDeck: boolean;
}

export interface FeedbackState {
  readonly open: boolean;
  readonly draft: FeedbackDraft;
}

export const EMPTY_DRAFT: FeedbackDraft = {
  kind: 'bug',
  message: '',
  email: '',
  includeContext: true,
  includeDeck: false,
};

let state: FeedbackState = { open: false, draft: EMPTY_DRAFT };
const listeners = new Set<() => void>();

function set(next: FeedbackState) {
  state = next;
  for (const listener of listeners) listener();
}

/** Abre o formulário; `kind` pré-seleciona o tipo (ex.: `bug` nas telas de erro). */
export function openFeedback(kind?: FeedbackKind): void {
  // O tipo sugerido só vale para um rascunho ainda vazio: não troca o que a pessoa escolheu.
  const draft = kind && state.draft.message.trim() === '' ? { ...state.draft, kind } : state.draft;
  set({ open: true, draft });
}

export function closeFeedback(): void {
  if (state.open) set({ ...state, open: false });
}

export function updateFeedbackDraft(patch: Partial<FeedbackDraft>): void {
  set({ ...state, draft: { ...state.draft, ...patch } });
}

export function resetFeedbackDraft(): void {
  set({ ...state, draft: EMPTY_DRAFT });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Estado atual, fora do React (testes). */
export function peekFeedbackState(): FeedbackState {
  return state;
}

export function useFeedbackState(): FeedbackState {
  return useSyncExternalStore(subscribe, peekFeedbackState);
}
