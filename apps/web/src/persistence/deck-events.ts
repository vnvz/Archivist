import { createRecordEvents, type RecordEvent } from './record-events';

/** Avisos de alteração de decks entre abas (ver `record-events.ts`). */
export type DeckEvent = RecordEvent;

const events = createRecordEvents('ga-deckbuilder-decks');

export const publishDeckEvent = (event: DeckEvent): void => events.publish(event);
export const subscribeDeckEvents = (listener: (event: DeckEvent) => void): (() => void) =>
  events.subscribe(listener);
