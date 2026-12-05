import type { DeckRuleset } from '../catalog/types';
import type { DeckEntry, DeckZones } from '../domain/deck';
import { zonesForFormat } from '../domain/deck';
import type { FormatId } from '../domain/card';
import { isZoneId, type ZoneId } from '../domain/zones';

/**
 * Zonas liberadas por uma carta (chave `unlock` do ruleset oficial, desde
 * 2026-12-04). Hoje só o Song Deck:
 *
 *   "song": { "unlock": [{ "cards": ["Casella, Volant Songstress"], "deck": "material" }] }
 *
 * A zona fica liberada se alguma entrada de `unlock` tem uma das `cards` (por
 * nome) na zona `deck`. Conferido no validador oficial em 2026-12-05
 * (`validation-oracle-2026-12.json`): `# Song Deck` sem a Casella dá
 * `INCORRECT_DECK`; com ela no Material, a zona é aceita.
 */
export type UnlockState = 'unlocked' | 'locked' | 'unknown';

export function zoneUnlockState(
  zone: ZoneId,
  zones: DeckZones,
  ruleset: DeckRuleset,
  nameOf: (entry: DeckEntry) => string = (entry) => entry.nameSnapshot,
): UnlockState {
  const unlock = ruleset.decks[zone]?.['unlock'];
  if (unlock === undefined) return 'unlocked';
  if (!Array.isArray(unlock)) return 'unknown';
  for (const rule of unlock as unknown[]) {
    if (typeof rule !== 'object' || rule === null) return 'unknown';
    const { cards, deck } = rule as Record<string, unknown>;
    if (!Array.isArray(cards) || !cards.every((c) => typeof c === 'string') || !isZoneId(deck)) {
      return 'unknown';
    }
    if (zones[deck].some((entry) => cards.includes(nameOf(entry)))) return 'unlocked';
  }
  return 'locked';
}

/** Nomes das cartas que liberam a zona (para mensagens), na ordem do ruleset. */
export function zoneUnlockCards(zone: ZoneId, ruleset: DeckRuleset): string[] {
  const unlock = ruleset.decks[zone]?.['unlock'];
  if (!Array.isArray(unlock)) return [];
  return (unlock as unknown[]).flatMap((rule) => {
    const cards =
      typeof rule === 'object' && rule !== null ? (rule as { cards?: unknown }).cards : [];
    return Array.isArray(cards) ? cards.filter((c): c is string => typeof c === 'string') : [];
  });
}

/**
 * Zonas que o editor mostra para o deck. O Song Deck só aparece quando o
 * formato o tem e ele está liberado (Casella, Volant Songstress no Material),
 * ou quando já tem cartas: carta nunca fica escondida (sem a Casella, a
 * validação acusa o erro). Sem ruleset (catálogo não carregado), só com cartas.
 */
export function visibleZones(
  deck: { readonly format: FormatId; readonly zones: DeckZones },
  ruleset: DeckRuleset | null | undefined,
): readonly ZoneId[] {
  return zonesForFormat(deck.format).filter((zone) => {
    if (zone !== 'song' || deck.zones.song.length > 0) return true;
    if (!ruleset?.decks['song']) return false;
    return zoneUnlockState('song', deck.zones, ruleset) !== 'locked';
  });
}
