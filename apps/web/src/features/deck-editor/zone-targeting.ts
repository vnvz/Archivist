import { useMemo } from 'react';
import {
  ZONES,
  autoZoneForCard,
  cardZoneEligibility,
  zonesForFormat,
  type CatalogCard,
  type Deck,
  type DeckRuleset,
  type FormatId,
  type ZoneId,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';

/**
 * Destino das cartas adicionadas pelo catálogo:
 * - `deck`: zona decidida pelo ruleset oficial do formato (Material para
 *   Champions/Regalias de custo de memória, Pantheon para Boons em decks
 *   Pantheon, Main para o resto) e Tokens para TOKEN/MASTERY/STATUS;
 * - `sideboard` / `maybeboard`: escolha explícita do usuário.
 */
export type AddTarget = 'deck' | 'sideboard' | 'maybeboard';

export const ADD_TARGETS: readonly { value: AddTarget; label: string }[] = [
  { value: 'deck', label: 'Deck' },
  { value: 'sideboard', label: 'Sideboard' },
  { value: 'maybeboard', label: 'Maybeboard' },
];

/** Ordem de exibição das zonas (como nas decklists do Omnidex: Material primeiro). */
const DISPLAY_ORDER: readonly ZoneId[] = [
  'material',
  'main',
  'pantheon',
  'sideboard',
  'tokens',
  'maybeboard',
];

export function displayZones(format: FormatId): readonly ZoneId[] {
  const zones = zonesForFormat(format);
  return DISPLAY_ORDER.filter((zone) => zones.includes(zone));
}

export type Resolution =
  | { readonly zone: ZoneId; readonly label: string }
  | { readonly zone: null; readonly reason: string };

export interface ZoneTargeting {
  readonly ruleset: DeckRuleset | null;
  /** Zona onde a carta entra com o destino atual, ou o motivo de não poder entrar. */
  readonly resolve: (card: CatalogCard, target: AddTarget) => Resolution;
  /** Zonas para onde a carta pode ser movida a partir de `from`. */
  readonly moveTargets: (card: CatalogCard | null, from: ZoneId) => readonly ZoneId[];
  /** `true` se o ruleset não aceita a carta na zona em que ela está. */
  readonly isMisplaced: (card: CatalogCard | null, zone: ZoneId) => boolean;
}

export function useZoneTargeting(deck: Deck): ZoneTargeting {
  const { snapshot } = useCatalogContext();
  const { format } = deck;
  const ruleset = snapshot?.rulesets[format] ?? null;

  return useMemo(() => {
    const zones = displayZones(format);
    const resolve = (card: CatalogCard, target: AddTarget): Resolution => {
      if (target !== 'deck') {
        // Sideboard segue o ruleset (só cartas de Main/Material; Pantheon não tem).
        if (ruleset && cardZoneEligibility(card, target, ruleset) === 'not-allowed') {
          return {
            zone: null,
            reason: !ruleset.decks[target]
              ? `Este formato não tem ${ZONES[target].label}.`
              : `Pelas regras oficiais, só cartas de Main Deck ou Material Deck podem ir para o ${ZONES[target].label}. Use Maybeboard para guardá-la.`,
          };
        }
        return { zone: target, label: ZONES[target].label };
      }
      if (!ruleset) {
        return { zone: null, reason: 'Regras do formato indisponíveis (catálogo não carregado).' };
      }
      const zone = autoZoneForCard(card, format, ruleset);
      return zone
        ? { zone, label: ZONES[zone].label }
        : {
            zone: null,
            reason:
              'Esta carta não entra em nenhuma zona do deck. ' + 'Use Maybeboard para guardá-la.',
          };
    };

    const allowed = (card: CatalogCard | null, zone: ZoneId) =>
      !card || !ruleset || cardZoneEligibility(card, zone, ruleset) !== 'not-allowed';

    return {
      ruleset,
      resolve,
      moveTargets: (card, from) => zones.filter((zone) => zone !== from && allowed(card, zone)),
      isMisplaced: (card, zone) => !allowed(card, zone),
    };
  }, [ruleset, format]);
}
