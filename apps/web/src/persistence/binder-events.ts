import { createRecordEvents, type RecordEvent } from './record-events';

/** Avisos de alteração de binders entre abas (ver `record-events.ts`). */
const events = createRecordEvents('ga-deckbuilder-binders');

export const publishBinderEvent = (event: RecordEvent): void => events.publish(event);
export const subscribeBinderEvents = (listener: (event: RecordEvent) => void): (() => void) =>
  events.subscribe(listener);
