import { createRecordEvents, type RecordEvent } from './record-events';

/** Avisos de alteração de torneios entre abas (ver `record-events.ts`). */
const events = createRecordEvents('ga-deckbuilder-tournaments');

export const publishTournamentEvent = (event: RecordEvent): void => events.publish(event);
export const subscribeTournamentEvents = (listener: (event: RecordEvent) => void): (() => void) =>
  events.subscribe(listener);
