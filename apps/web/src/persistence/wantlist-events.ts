import { createRecordEvents, type RecordEvent } from './record-events';

/** Avisos de alteração de wantlists entre abas (ver `record-events.ts`). */
const events = createRecordEvents('ga-deckbuilder-wantlists');

export const publishWantlistEvent = (event: RecordEvent): void => events.publish(event);
export const subscribeWantlistEvents = (listener: (event: RecordEvent) => void): (() => void) =>
  events.subscribe(listener);
