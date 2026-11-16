/**
 * Avisos de alteração de registros (decks, wantlists) entre abas/janelas, pelo
 * BroadcastChannel nativo. A própria aba também recebe os avisos que emite
 * (pelos assinantes locais), para que listas e editores abertos se mantenham
 * atualizados.
 */
export type RecordEvent =
  | { readonly type: 'saved'; readonly id: string; readonly revision: number }
  | { readonly type: 'deleted'; readonly id: string };

type Listener = (event: RecordEvent) => void;

export interface RecordEvents {
  publish(event: RecordEvent): void;
  subscribe(listener: Listener): () => void;
}

export function createRecordEvents(channelName: string): RecordEvents {
  const listeners = new Set<Listener>();
  let channel: BroadcastChannel | null = null;

  const getChannel = (): BroadcastChannel | null => {
    if (channel || typeof BroadcastChannel === 'undefined') return channel;
    channel = new BroadcastChannel(channelName);
    channel.onmessage = (message: MessageEvent<RecordEvent>) => {
      for (const listener of listeners) listener(message.data);
    };
    return channel;
  };

  return {
    publish(event) {
      getChannel()?.postMessage(event);
      for (const listener of listeners) listener(event);
    },
    subscribe(listener) {
      getChannel();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
