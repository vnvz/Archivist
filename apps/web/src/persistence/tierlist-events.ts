import { createRecordEvents, type RecordEvent } from './record-events';

/** Avisos de alteração de tierlists entre abas (ver `record-events.ts`). */
const events = createRecordEvents('ga-deckbuilder-tierlists');

export const publishTierlistEvent = (event: RecordEvent): void => events.publish(event);
export const subscribeTierlistEvents = (listener: (event: RecordEvent) => void): (() => void) =>
  events.subscribe(listener);
