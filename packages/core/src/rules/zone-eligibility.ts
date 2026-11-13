import type { CatalogCard, FormatId } from '../domain/card';
import { zonesForFormat } from '../domain/deck';
import type { ZoneId } from '../domain/zones';
import type { DeckRuleset } from '../catalog/types';

/**
 * Em quais zonas uma carta pode entrar, segundo o ruleset oficial do formato
 * (`GET /omnidex/decklist-validator?format=`, chaves `whitelist`/`blacklist`).
 *
 * Interpretação adotada (docs/GAME-RULES.md §4, item 4):
 * - Uma regra combina `types` (a carta tem todos os tipos listados) e
 *   `costType` (`MEMORY`/`RESERVE`, tipo de custo da carta).
 * - Whitelist: a carta precisa satisfazer ao menos uma regra.
 *   Blacklist: a carta não pode satisfazer nenhuma regra.
 * - Chaves de contagem dentro de uma regra (`count`) limitam quantidades e são
 *   tratadas pela validação (Fase 4), não pela elegibilidade.
 * - Qualquer outra chave desconhecida ⇒ `unknown` (nunca adivinhar).
 *
 * Sideboard sem restrições no ruleset aceita qualquer carta. Maybeboard é
 * pessoal e aceita qualquer carta. Zona ausente do ruleset ⇒ não permitida.
 */
export type ZoneEligibility = 'allowed' | 'not-allowed' | 'unknown';

type Rule = Readonly<Record<string, unknown>>;

const KNOWN_RULE_KEYS = new Set(['types', 'costType', 'count']);

function ruleMatches(card: CatalogCard, rule: Rule): boolean | null {
  if (Object.keys(rule).some((key) => !KNOWN_RULE_KEYS.has(key))) return null;
  const types = rule['types'];
  const costType = rule['costType'];
  if (types !== undefined) {
    if (!Array.isArray(types) || !types.every((t) => typeof t === 'string')) return null;
    if (!types.every((t: string) => card.types.includes(t))) return false;
  }
  if (costType !== undefined) {
    if (costType !== 'MEMORY' && costType !== 'RESERVE') return null;
    if (card.cost?.kind !== costType.toLowerCase()) return false;
  }
  return true;
}

function evaluate(card: CatalogCard, rules: unknown): readonly (boolean | null)[] | null {
  if (rules === undefined) return [];
  if (!Array.isArray(rules)) return null;
  return rules.map((rule: unknown) =>
    typeof rule === 'object' && rule !== null ? ruleMatches(card, rule as Rule) : null,
  );
}

export function cardZoneEligibility(
  card: CatalogCard,
  zone: ZoneId,
  ruleset: DeckRuleset,
): ZoneEligibility {
  if (zone === 'maybeboard') return 'allowed';
  const deck = ruleset.decks[zone];
  if (!deck) return 'not-allowed';

  const white = evaluate(card, deck['whitelist']);
  const black = evaluate(card, deck['blacklist']);
  if (!white || !black) return 'unknown';

  if (black.includes(true)) return 'not-allowed';
  if (deck['whitelist'] !== undefined) {
    if (white.includes(true)) return black.includes(null) ? 'unknown' : 'allowed';
    return white.includes(null) ? 'unknown' : 'not-allowed';
  }
  return black.includes(null) ? 'unknown' : 'allowed';
}

/** Ordem de preferência ao adicionar automaticamente: zonas específicas antes do Main. */
const AUTO_ZONE_ORDER: readonly ZoneId[] = ['pantheon', 'material', 'main'];

/**
 * Zona onde a carta entra ao ser adicionada "ao deck": a primeira zona do
 * formato que o ruleset aceita para ela (Pantheon, depois Material, depois
 * Main). `null` se nenhuma zona do deck a aceita (ex.: tokens) ou se o ruleset
 * não permite decidir.
 */
export function autoZoneForCard(
  card: CatalogCard,
  format: FormatId,
  ruleset: DeckRuleset,
): ZoneId | null {
  const zones = zonesForFormat(format);
  for (const zone of AUTO_ZONE_ORDER) {
    if (zones.includes(zone) && cardZoneEligibility(card, zone, ruleset) === 'allowed') {
      return zone;
    }
  }
  return null;
}
