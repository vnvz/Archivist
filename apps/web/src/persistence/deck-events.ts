import type { DeckId } from '@ga-deckbuilder/core';

/**
 * Avisos de alteração de decks entre abas/janelas (BroadcastChannel nativo).
 * A própria aba também recebe os avisos que emite (pelos assinantes locais),
 * para que listas e editores abertos se mantenham atualizados.
 */
export type DeckEvent =
  | { readonly type: 'saved'; readonly id: DeckId; readonly revision: number }
  | { readonly type: 'deleted'; readonly id: DeckId };

type Listener = (event: DeckEvent) => void;

const CHANNEL = 'ga-deckbuilder-decks';
const listeners = new Set<Listener>();
let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (message: MessageEvent<DeckEvent>) => {
    for (const listener of listeners) listener(message.data);
  };
  return channel;
}

export function publishDeckEvent(event: DeckEvent): void {
  getChannel()?.postMessage(event);
  for (const listener of listeners) listener(event);
}

export function subscribeDeckEvents(listener: Listener): () => void {
  getChannel();
  listeners.add(listener);
  return () => listeners.delete(listener);
}
