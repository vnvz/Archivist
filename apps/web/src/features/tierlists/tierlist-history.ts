import type { Tierlist } from '@ga-deckbuilder/core';
import { createHistoryOps, type EditHistory } from '../../lib/edit-history';

/**
 * Desfazer/refazer do editor de tierlist (motor em `lib/edit-history.ts`):
 * nome, descrição, tiers e a posição das cartas.
 */
type Edited = 'name' | 'description' | 'tiers' | 'placements' | 'unranked';

export const tierlistHistory = createHistoryOps<Tierlist, Edited>([
  'name',
  'description',
  'tiers',
  'placements',
  'unranked',
]);

export type TierlistHistory = EditHistory<Pick<Tierlist, Edited>>;
