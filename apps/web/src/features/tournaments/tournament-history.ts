import type { Tournament } from '@ga-deckbuilder/core';
import { createHistoryOps, type EditHistory } from '../../lib/edit-history';

/**
 * Desfazer/refazer do editor de torneio (motor em `lib/edit-history.ts`): dados do evento,
 * deck usado e rodadas. A lista usada fica de fora: trocar ou remover tem confirmação
 * própria, e a foto antiga sai do aparelho (desfazer apontaria para um arquivo que não existe).
 */
type Edited =
  | 'name'
  | 'date'
  | 'format'
  | 'location'
  | 'placement'
  | 'playerCount'
  | 'notes'
  | 'deck'
  | 'rounds';

export const tournamentHistory = createHistoryOps<Tournament, Edited>([
  'name',
  'date',
  'format',
  'location',
  'placement',
  'playerCount',
  'notes',
  'deck',
  'rounds',
]);

export type TournamentHistory = EditHistory<Pick<Tournament, Edited>>;
