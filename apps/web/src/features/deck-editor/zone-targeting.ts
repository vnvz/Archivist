import { useMemo } from 'react';
import {
  ZONES,
  autoZoneForCard,
  cardZoneEligibility,
  checkZoneMove,
  visibleZones,
  type CatalogCard,
  type Deck,
  type DeckRuleset,
  type ZoneId,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';

/**
 * Destino das cartas adicionadas pelo catálogo:
 * - `deck`: zona decidida pelo ruleset oficial do formato (Material para
 *   Champions/Regalias de custo de memória, Pantheon para Boons em decks
 *   Pantheon, Main para o resto) e Tokens para TOKEN/MASTERY/STATUS;
 * - `sideboard` / `maybeboard`: escolha explícita do usuário.
 */
export type AddTarget = 'deck' | 'sideboard' | 'maybeboard';

export const ADD_TARGETS: readonly AddTarget[] = ['deck', 'sideboard', 'maybeboard'];

/** Ordem de exibição das zonas (como nas decklists do Omnidex: Material primeiro). */
const DISPLAY_ORDER: readonly ZoneId[] = [
  'material',
  'main',
  'pantheon',
  'sideboard',
  'song',
  'tokens',
  'maybeboard',
];

/**
 * Zonas do deck na ordem de exibição. O Song Deck só aparece liberado (Casella,
 * Volant Songstress no Material) ou com cartas; sem `ruleset`, só com cartas.
 */
export function displayZones(
  deck: Pick<Deck, 'format' | 'zones'>,
  ruleset: DeckRuleset | null | undefined = null,
): readonly ZoneId[] {
  const zones = visibleZones(deck, ruleset);
  return DISPLAY_ORDER.filter((zone) => zones.includes(zone));
}

export type Resolution =
  | { readonly zone: ZoneId; readonly label: string }
  | { readonly zone: null; readonly reason: string };

export interface ZoneTargeting {
  readonly ruleset: DeckRuleset | null;
  /** Zonas exibidas no editor (`displayZones`). */
  readonly zones: readonly ZoneId[];
  /** Zona onde a carta entra com o destino atual, ou o motivo de não poder entrar. */
  readonly resolve: (card: CatalogCard, target: AddTarget) => Resolution;
  /** Zonas para onde a carta pode ser movida a partir de `from`. */
  readonly moveTargets: (card: CatalogCard | null, from: ZoneId) => readonly ZoneId[];
  /** `true` se o ruleset não aceita a carta na zona em que ela está. */
  readonly isMisplaced: (card: CatalogCard | null, zone: ZoneId) => boolean;
  /**
   * Pode soltar (arrastar e soltar) a carta em `to`? `from` nulo = vinda do
   * catálogo. Mesmas regras do "Mover" e do botão de adicionar.
   */
  readonly dropCheck: (card: CatalogCard | null, from: ZoneId | null, to: ZoneId) => DropCheck;
}

/** `same` = a carta já está na zona: soltar ali não faz nada (sem aviso). */
export type DropCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly same: boolean; readonly reason: string | null };

export function useZoneTargeting(deck: Deck): ZoneTargeting {
  const { snapshot } = useCatalogContext();
  const { format, zones: deckZones } = deck;
  const ruleset = snapshot?.rulesets[format] ?? null;
  const t = useI18n().m.targeting;

  return useMemo(() => {
    const zones = displayZones({ format, zones: deckZones }, ruleset);
    const resolve = (card: CatalogCard, target: AddTarget): Resolution => {
      if (target !== 'deck') {
        // Sideboard segue o ruleset (só cartas de Main/Material; Pantheon não tem).
        if (ruleset && cardZoneEligibility(card, target, ruleset) === 'not-allowed') {
          return {
            zone: null,
            reason: !ruleset.decks[target]
              ? t.noZone(ZONES[target].label)
              : t.sideboardOnly(ZONES[target].label),
          };
        }
        return { zone: target, label: ZONES[target].label };
      }
      if (!ruleset) {
        return { zone: null, reason: t.noRules };
      }
      const zone = autoZoneForCard(card, format, ruleset);
      return zone ? { zone, label: ZONES[zone].label } : { zone: null, reason: t.noZoneForCard };
    };

    const allowed = (card: CatalogCard | null, zone: ZoneId) =>
      !card || !ruleset || cardZoneEligibility(card, zone, ruleset) !== 'not-allowed';

    const dropCheck = (card: CatalogCard | null, from: ZoneId | null, to: ZoneId): DropCheck => {
      const label = ZONES[to].label;
      switch (checkZoneMove(card, from, to, ruleset)) {
        case 'allowed':
          return { ok: true };
        case 'same-zone':
          return { ok: false, same: true, reason: null };
        case 'main-material':
          return { ok: false, same: false, reason: t.mainMaterialSwap };
        case 'not-allowed':
          return {
            ok: false,
            same: false,
            reason: to === 'sideboard' ? t.sideboardOnly(label) : t.notAllowedIn(label),
          };
      }
    };

    return {
      ruleset,
      zones,
      resolve,
      moveTargets: (card, from) => zones.filter((zone) => dropCheck(card, from, zone).ok),
      isMisplaced: (card, zone) => !allowed(card, zone),
      dropCheck,
    };
  }, [ruleset, format, deckZones, t]);
}
