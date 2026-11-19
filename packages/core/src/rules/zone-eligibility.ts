import type { CatalogCard, FormatId } from '../domain/card';
import { zonesForFormat } from '../domain/deck';
import type { ZoneId } from '../domain/zones';
import type { DeckRuleset } from '../catalog/types';

/**
 * Tipos de carta da zona Tokens: cartas geradas pelo jogo ou que ficam fora dos
 * decks. Decisão do usuário (2026-11-13); são exatamente os tipos que o ruleset
 * oficial exclui de Main e Material e que não são Champion/Regalia.
 */
export const TOKEN_ZONE_TYPES: readonly string[] = ['TOKEN', 'MASTERY', 'STATUS'];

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
 * Sideboard: aceita só cartas que poderiam estar numa zona com
 * `sideboardPoints` (Main ou Material), como no validador oficial: tokens e
 * Masteries no sideboard dão `INCORRECT_DECK` (verificado em 2026-11-13,
 * fixture `validation-oracle.json`). Maybeboard é pessoal e aceita qualquer carta. Tokens (zona do app, fora do ruleset) aceita
 * apenas `TOKEN_ZONE_TYPES`. Outras zonas ausentes do ruleset ⇒ não permitidas.
 */
export type ZoneEligibility = 'allowed' | 'not-allowed' | 'unknown';

type Rule = Readonly<Record<string, unknown>>;

const KNOWN_RULE_KEYS = new Set(['types', 'costType', 'count']);

/**
 * A carta satisfaz uma regra de `whitelist`/`blacklist`? `null` se a regra tem
 * chave desconhecida (o chamador decide como tratar o "indeterminado").
 */
export function ruleMatches(card: CatalogCard, rule: Rule): boolean | null {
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
  if (zone === 'tokens') {
    return card.types.some((t) => TOKEN_ZONE_TYPES.includes(t)) ? 'allowed' : 'not-allowed';
  }
  const deck = ruleset.decks[zone];
  if (!deck) return 'not-allowed';

  const white = evaluate(card, deck['whitelist']);
  const black = evaluate(card, deck['blacklist']);
  if (!white || !black) return 'unknown';

  let own: ZoneEligibility;
  if (black.includes(true)) own = 'not-allowed';
  else if (deck['whitelist'] !== undefined) {
    if (white.includes(true)) own = black.includes(null) ? 'unknown' : 'allowed';
    else own = white.includes(null) ? 'unknown' : 'not-allowed';
  } else own = black.includes(null) ? 'unknown' : 'allowed';

  if (zone !== 'sideboard' || own !== 'allowed') return own;
  if (sideboardSourceZones(ruleset).length === 0) return own;
  const home = sideboardHomeZone(card, ruleset);
  return home === 'unknown' ? 'unknown' : home === 'none' ? 'not-allowed' : 'allowed';
}

/** Zonas do ruleset cujas cartas podem ir para o sideboard (têm `sideboardPoints`). */
export function sideboardSourceZones(ruleset: DeckRuleset): readonly ZoneId[] {
  return SIDEBOARD_SOURCE_ORDER.filter(
    (zone) => typeof ruleset.decks[zone]?.['sideboardPoints'] === 'number',
  );
}

const SIDEBOARD_SOURCE_ORDER: readonly ZoneId[] = ['material', 'main', 'pantheon'];

/**
 * Zona de origem de uma carta do sideboard: a zona (com `sideboardPoints`) que
 * a aceitaria. Define quantos pontos a carta vale e com quais cópias ela soma
 * no limite de cópias. `none` = nenhuma zona a aceita.
 */
export function sideboardHomeZone(
  card: CatalogCard,
  ruleset: DeckRuleset,
): ZoneId | 'none' | 'unknown' {
  let unknown = false;
  for (const zone of sideboardSourceZones(ruleset)) {
    const result = cardZoneEligibility(card, zone, ruleset);
    if (result === 'allowed') return zone;
    if (result === 'unknown') unknown = true;
  }
  return unknown ? 'unknown' : 'none';
}

/**
 * Ordem de preferência ao adicionar automaticamente: zonas específicas antes do
 * Main; Tokens por último (só recebe o que nenhuma zona do deck aceita).
 */
const AUTO_ZONE_ORDER: readonly ZoneId[] = ['pantheon', 'material', 'main', 'tokens'];

/**
 * Zona onde a carta entra ao ser adicionada "ao deck": a primeira zona do
 * formato que a aceita (Pantheon, Material, Main e, por fim, Tokens). `null` se
 * nenhuma a aceita ou se o ruleset não permite decidir.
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

/**
 * Main Deck e Material Deck têm conjuntos de cartas disjuntos (custo de reserva
 * × custo de memória; docs/GAME-RULES.md §4, item 4: 0 cartas do catálogo
 * entram nas duas). Por isso mover uma carta diretamente de um para o outro
 * nunca é permitido — nem quando a carta está fora do catálogo ou o ruleset
 * não foi carregado. O Sideboard e o Maybeboard continuam aceitando cartas de
 * ambos, conforme a elegibilidade.
 */
export function isMainMaterialSwap(from: ZoneId, to: ZoneId): boolean {
  return (from === 'main' && to === 'material') || (from === 'material' && to === 'main');
}

/**
 * Resultado de levar uma carta para `to` (de outra zona ou, com `from` nulo,
 * do catálogo):
 * - `allowed`: pode;
 * - `same-zone`: a carta já está nessa zona (nada a fazer);
 * - `main-material`: troca direta entre Main e Material (sempre bloqueada);
 * - `not-allowed`: o ruleset do formato não aceita a carta na zona.
 *
 * Elegibilidade `unknown` (regra que o app não sabe avaliar) ou carta/ruleset
 * ausentes não bloqueiam, como no restante do editor: a validação apontará o
 * problema, se houver.
 */
export type ZoneMoveCheck = 'allowed' | 'same-zone' | 'main-material' | 'not-allowed';

export function checkZoneMove(
  card: CatalogCard | null,
  from: ZoneId | null,
  to: ZoneId,
  ruleset: DeckRuleset | null,
): ZoneMoveCheck {
  if (from === to) return 'same-zone';
  if (from !== null && isMainMaterialSwap(from, to)) return 'main-material';
  if (card && ruleset && cardZoneEligibility(card, to, ruleset) === 'not-allowed') {
    return 'not-allowed';
  }
  return 'allowed';
}
