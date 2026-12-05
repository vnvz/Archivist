import type { DeckRuleset } from '../catalog/types';
import { getFormatLimit, type CardId, type CatalogCard, type FormatId } from '../domain/card';
import type { Deck, DeckEntry } from '../domain/deck';
import { LEGALITY_ZONES, ZONES, isZoneId, type ZoneId } from '../domain/zones';
import { DEFAULT_LOCALE, type Locale } from '../i18n';
import { VALIDATION_MESSAGES, type Bound, type Op, type RuleFilter } from './validation-messages';
import { cardZoneEligibility, ruleMatches, sideboardHomeZone } from './zone-eligibility';
import { zoneUnlockCards, zoneUnlockState } from './zone-unlock';

/**
 * Validação de um deck pelo ruleset oficial do formato
 * (`GET /omnidex/decklist-validator?format=`), interpretado em vez de regras
 * escritas à mão. A semântica de cada chave foi conferida contra o validador
 * oficial (`POST /omnidex/decklist-validator`) — casos e respostas em
 * `test/fixtures/validation-oracle.json`; detalhes em docs/DECK-VALIDATION.md.
 *
 * Tokens e Maybeboard (zonas do app) nunca entram na validação. Uma chave do
 * ruleset que o app não conhece, ou uma carta ausente do catálogo, deixa a
 * validação `incomplete`: o deck nunca é declarado válido sem ter sido
 * avaliado por completo.
 */

export type ValidationStatus = 'valid' | 'invalid' | 'incomplete';
export type ValidationSeverity = 'error' | 'warning' | 'info';

/**
 * Códigos alinhados aos do validador oficial quando há equivalente. `TYPE_COUNT`
 * (contagem por tipo dentro da whitelist, ex.: 1 Lesser Boon) é reportado pelo
 * oficial como `QUANTITY_LIMIT` sem carta.
 */
export type ValidationCode =
  | 'DECK_LIMIT'
  | 'QUANTITY_LIMIT'
  | 'TYPE_COUNT'
  | 'POINTS_LIMIT'
  | 'LEGALITY_LIMIT'
  | 'INCORRECT_DECK'
  | 'EXPECT_MISSING'
  | 'UNEXPECTED_DECK'
  | 'CARD_NOT_FOUND'
  | 'UNKNOWN_RULE'
  | 'NO_RULESET'
  | 'EXCLUDED_ZONE'
  | 'UNSUPPORTED_ZONE';

export interface ValidationCardRef {
  readonly cardId: CardId;
  readonly name: string;
}

export interface ValidationIssue {
  readonly severity: ValidationSeverity;
  readonly code: ValidationCode;
  /** Zona onde o problema foi apurado (`null` = deck inteiro). */
  readonly zone: ZoneId | null;
  readonly cards: readonly ValidationCardRef[];
  readonly message: string;
}

export interface ValidationReport {
  readonly status: ValidationStatus;
  readonly format: FormatId;
  readonly issues: readonly ValidationIssue[];
}

export interface ValidationContext {
  /** Ruleset oficial do formato do deck; ausente ⇒ validação incompleta. */
  readonly ruleset: DeckRuleset | null | undefined;
  readonly getCard: (cardId: CardId) => CatalogCard | undefined;
  /** Idioma das mensagens (padrão: inglês). */
  readonly locale?: Locale;
}

const OPS: readonly Op[] = ['<=', '>=', '=', '<', '>'];

/** `{"<=": 12}` ⇒ limites; `null` se o formato não for reconhecido. */
function parseBounds(value: unknown): Bound[] | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const bounds: Bound[] = [];
  for (const [op, n] of Object.entries(value)) {
    if (!OPS.includes(op as Op) || typeof n !== 'number') return null;
    bounds.push({ op: op as Op, value: n });
  }
  return bounds.length > 0 ? bounds : null;
}

function satisfies(actual: number, { op, value }: Bound): boolean {
  switch (op) {
    case '<=':
      return actual <= value;
    case '>=':
      return actual >= value;
    case '=':
      return actual === value;
    case '<':
      return actual < value;
    case '>':
      return actual > value;
  }
}

type Rule = Readonly<Record<string, unknown>>;

const EXPECT_KEYS = new Set(['types', 'classes', 'level', 'effectIncludes', 'costType', 'count']);

/** A carta satisfaz o filtro de um `expect`? `null` se houver chave desconhecida. */
function expectMatches(card: CatalogCard, rule: Rule): boolean | null {
  if (Object.keys(rule).some((key) => !EXPECT_KEYS.has(key))) return null;
  const { classes, level, effectIncludes } = rule;
  const base = ruleMatches(card, {
    ...(rule['types'] !== undefined && { types: rule['types'] }),
    ...(rule['costType'] !== undefined && { costType: rule['costType'] }),
  });
  if (base === null) return null;
  if (classes !== undefined) {
    if (!Array.isArray(classes) || !classes.every((c) => typeof c === 'string')) return null;
    if (!classes.every((c: string) => card.classes.includes(c))) return false;
  }
  if (level !== undefined) {
    if (typeof level !== 'number') return null;
    if (card.level !== level) return false;
  }
  if (effectIncludes !== undefined) {
    if (typeof effectIncludes !== 'string') return null;
    // Texto literal, como no oficial: "Flawless Spirit of Mordred" conta (fixture).
    if (!(card.effectText ?? '').includes(effectIncludes)) return false;
  }
  return base;
}

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.map(String) : null;

/** Filtro da regra para descrevê-lo na mensagem ("Champion Spirit de nível 0"). */
function ruleFilter(rule: Rule): RuleFilter {
  const costType = rule['costType'];
  return {
    types: strings(rule['types']),
    classes: strings(rule['classes']),
    level: typeof rule['level'] === 'number' ? rule['level'] : null,
    costType: costType === 'MEMORY' || costType === 'RESERVE' ? costType : null,
    effectIncludes: typeof rule['effectIncludes'] === 'string' ? rule['effectIncludes'] : null,
  };
}

const KNOWN_ZONE_KEYS = new Set([
  'count',
  'quantity',
  'whitelist',
  'blacklist',
  'expect',
  'sideboardPoints',
  'countBonus',
  'points',
  'unlock',
]);

interface Resolved {
  readonly entry: DeckEntry;
  readonly card: CatalogCard | null;
}

const copies = (items: readonly Resolved[]) => items.reduce((sum, i) => sum + i.entry.quantity, 0);

/**
 * Soma dos pontos de cartas do sideboard: cada carta vale os `sideboardPoints`
 * da sua zona de origem (`sideboardHomeZone`: Main 1, Material 3 no Standard).
 * Cartas fora do catálogo ou que nenhuma zona aceita (erro à parte) não somam;
 * origem indeterminada ⇒ `unknown`. Usada pela validação e pela interface, para
 * as duas nunca divergirem.
 */
function sumSideboardPoints(
  items: readonly Resolved[],
  ruleset: DeckRuleset,
): { total: number; unknown: boolean } {
  let total = 0;
  let unknown = false;
  for (const { entry, card } of items) {
    if (!card) continue;
    const home = sideboardHomeZone(card, ruleset);
    if (home === 'none') continue;
    const points = home === 'unknown' ? undefined : ruleset.decks[home]?.['sideboardPoints'];
    if (typeof points !== 'number') unknown = true;
    else total += points * entry.quantity;
  }
  return { total, unknown };
}

/** Pontos do sideboard para exibição (cabeçalho da zona). */
export interface SideboardPointsSummary {
  /** Soma pela mesma regra da validação (`POINTS_LIMIT`). */
  readonly points: number;
  /** Limite superior de pontos do ruleset (ex.: 15 no Standard). */
  readonly limit: number;
  /** Alguma carta com pontos indeterminados: `points` pode estar abaixo do real. */
  readonly incomplete: boolean;
  /** Cópias no sideboard. */
  readonly cards: number;
}

/**
 * Resumo de pontos do sideboard, ou `null` quando o formato não tem limite
 * superior de pontos (ex.: Draft, `{">=": 0}`), não tem sideboard (Pantheon)
 * ou o ruleset não está disponível: aí a interface mostra a contagem de cartas.
 */
export function sideboardPointsSummary(
  deck: Deck,
  getCard: (cardId: CardId) => CatalogCard | undefined,
  ruleset: DeckRuleset | null | undefined,
): SideboardPointsSummary | null {
  const rule = ruleset?.decks['sideboard']?.['points'];
  if (!ruleset || rule === undefined) return null;
  const upper = (parseBounds(rule) ?? [])
    .map((b) =>
      b.op === '<=' ? b.value : b.op === '<' ? b.value - 1 : b.op === '=' ? b.value : null,
    )
    .filter((v): v is number => v !== null);
  if (upper.length === 0) return null;
  const items = deck.zones.sideboard.map((entry) => ({
    entry,
    card: getCard(entry.cardId) ?? null,
  }));
  const { total, unknown } = sumSideboardPoints(items, ruleset);
  return {
    points: total,
    limit: Math.min(...upper),
    incomplete: unknown || items.some((i) => !i.card),
    cards: copies(items),
  };
}

const refs = (items: readonly Resolved[]): ValidationCardRef[] =>
  items.map(({ entry, card }) => ({
    cardId: entry.cardId,
    name: card?.name ?? entry.nameSnapshot,
  }));

export function validateDeck(deck: Deck, context: ValidationContext): ValidationReport {
  const { ruleset } = context;
  const t = VALIDATION_MESSAGES[context.locale ?? DEFAULT_LOCALE];
  const issues: ValidationIssue[] = [];
  let incomplete = false;

  const add = (issue: ValidationIssue) => issues.push(issue);
  const error = (
    code: ValidationCode,
    zone: ZoneId | null,
    message: string,
    cards: ValidationCardRef[] = [],
  ) => add({ severity: 'error', code, zone, cards, message });
  const unknownRule = (zone: ZoneId | null, part: Parameters<typeof t.unknownRule>[0]) => {
    incomplete = true;
    add({
      severity: 'warning',
      code: 'UNKNOWN_RULE',
      zone,
      cards: [],
      message: t.unknownRule(part),
    });
  };

  // Zonas fora da legalidade: informadas, nunca avaliadas.
  for (const zone of ['tokens', 'maybeboard'] as const) {
    const n = deck.zones[zone].reduce((sum, e) => sum + e.quantity, 0);
    if (n > 0) {
      add({
        severity: 'info',
        code: 'EXCLUDED_ZONE',
        zone,
        cards: [],
        message: t.excludedZone(ZONES[zone].label, n),
      });
    }
  }

  if (!ruleset) {
    add({
      severity: 'warning',
      code: 'NO_RULESET',
      zone: null,
      cards: [],
      message: t.noRuleset(),
    });
    return { status: 'incomplete', format: deck.format, issues };
  }

  const label = (zone: ZoneId) => ruleset.metadata.decks[zone]?.name ?? ZONES[zone].label;

  // Cartas resolvidas no catálogo.
  const resolved = new Map<ZoneId, Resolved[]>();
  const missing: ValidationCardRef[] = [];
  for (const zone of LEGALITY_ZONES) {
    resolved.set(
      zone,
      deck.zones[zone].map((entry) => {
        const card = context.getCard(entry.cardId) ?? null;
        if (!card) missing.push({ cardId: entry.cardId, name: entry.nameSnapshot });
        return { entry, card };
      }),
    );
  }
  const inZone = (zone: ZoneId) => resolved.get(zone) ?? [];
  const nameOf = (entry: DeckEntry) => context.getCard(entry.cardId)?.name ?? entry.nameSnapshot;
  if (missing.length > 0) {
    incomplete = true;
    add({
      severity: 'warning',
      code: 'CARD_NOT_FOUND',
      zone: null,
      cards: missing,
      message: t.cardsNotFound(missing.map((m) => m.name)),
    });
  }

  // Zonas do ruleset.
  const rulesetZones: ZoneId[] = [];
  for (const [key, rules] of Object.entries(ruleset.decks)) {
    if (!isZoneId(key) || !LEGALITY_ZONES.includes(key)) {
      // Zona oficial que o app ainda não modela (ex.: `song`, Song Deck, 2026-12-05):
      // o deck não tem como ter cartas nela. Se ela pode ficar vazia (contagem só com
      // limite superior), está satisfeita, como no validador oficial: um deck sem
      // `# Song Deck` é válido. Se exige cartas, a validação fica incompleta.
      if (optionalZone(rules)) {
        add({
          severity: 'info',
          code: 'UNSUPPORTED_ZONE',
          zone: null,
          cards: [],
          message: t.unsupportedZone(ruleset.metadata.decks[key]?.name ?? key),
        });
      } else unknownRule(null, { kind: 'zone', key });
      continue;
    }
    rulesetZones.push(key);
    for (const ruleKey of Object.keys(rules)) {
      if (!KNOWN_ZONE_KEYS.has(ruleKey)) {
        unknownRule(key, { kind: 'rule', key: ruleKey, zone: label(key) });
      }
    }
  }

  for (const zone of LEGALITY_ZONES) {
    const n = copies(inZone(zone));
    if (n > 0 && !rulesetZones.includes(zone)) {
      error('UNEXPECTED_DECK', zone, t.unexpectedZone(ZONES[zone].label, n), refs(inZone(zone)));
    }
  }

  // Zona de origem de cada carta do sideboard (pontos e limite de cópias).
  const homeOf = new Map<CardId, ZoneId | 'none' | 'unknown'>();
  for (const { entry, card } of inZone('sideboard')) {
    if (card) homeOf.set(entry.cardId, sideboardHomeZone(card, ruleset));
  }

  for (const zone of rulesetZones) {
    const rules = ruleset.decks[zone] ?? {};
    const items = inZone(zone);
    const name = label(zone);

    // Zona liberada por uma carta (Song Deck: Casella, Volant Songstress no Material).
    if (rules['unlock'] !== undefined) {
      const state = zoneUnlockState(zone, deck.zones, ruleset, nameOf);
      if (state === 'unknown') unknownRule(zone, { kind: 'rule', key: 'unlock', zone: name });
      else if (state === 'locked' && items.length > 0) {
        const unlockDeck = unlockDeckOf(rules['unlock']);
        error(
          'INCORRECT_DECK',
          zone,
          t.zoneLocked(name, zoneUnlockCards(zone, ruleset), unlockDeck ? label(unlockDeck) : null),
          refs(items),
        );
      }
    }

    // Total de cartas da zona (com bônus, ex.: Greater Boon of Proxia: +3 no Material).
    if (rules['count'] !== undefined) {
      const bounds = parseBounds(rules['count']);
      const bonus = countBonus(rules['countBonus'], resolved);
      if (!bounds) unknownRule(zone, { kind: 'count', zone: name });
      else if (bonus === null) unknownRule(zone, { kind: 'count-bonus', zone: name });
      else {
        const total = copies(items);
        for (const bound of bounds) {
          const adjusted =
            bound.op === '>=' || bound.op === '>'
              ? bound
              : { ...bound, value: bound.value + bonus };
          if (!satisfies(total, adjusted)) {
            error('DECK_LIMIT', zone, t.deckLimit(name, total, adjusted, bonus));
          }
        }
      }
    }

    // Cartas permitidas na zona.
    let eligibilityUnknown = false;
    for (const item of items) {
      if (!item.card) continue;
      const result = cardZoneEligibility(item.card, zone, ruleset);
      if (result === 'not-allowed') {
        error('INCORRECT_DECK', zone, t.notAllowed(item.card.name, name), refs([item]));
      } else if (result === 'unknown') eligibilityUnknown = true;
    }
    if (eligibilityUnknown) unknownRule(zone, { kind: 'eligibility', zone: name });

    // Contagem por tipo dentro da whitelist (Pantheon: 1 Lesser Boon e 1 Greater Boon).
    const whitelist = rules['whitelist'];
    if (Array.isArray(whitelist)) {
      for (const rule of whitelist as Rule[]) {
        if (typeof rule !== 'object' || rule === null || rule['count'] === undefined) continue;
        const bounds = parseBounds(rule['count']);
        if (!bounds) {
          unknownRule(zone, { kind: 'type-count', zone: name });
          continue;
        }
        const matched = items.filter((i) => i.card && ruleMatches(i.card, rule) === true);
        if (items.some((i) => i.card && ruleMatches(i.card, rule) === null)) {
          unknownRule(zone, { kind: 'type-count', zone: name });
          continue;
        }
        const n = copies(matched);
        for (const bound of bounds.filter((b) => !satisfies(n, b))) {
          error(
            'TYPE_COUNT',
            zone,
            t.ruleCount(name, bound, ruleFilter(rule), n, []),
            refs(matched),
          );
        }
      }
    }

    // Exigências (ex.: ao menos 1 Champion Spirit de nível 0; no máximo 1 Divine Relic).
    const expect = rules['expect'];
    if (expect !== undefined) {
      if (!Array.isArray(expect)) unknownRule(zone, { kind: 'expect', zone: name });
      else {
        for (const rule of expect as Rule[]) {
          const bounds =
            typeof rule === 'object' && rule !== null ? parseBounds(rule['count']) : null;
          const results = items.map((i) => (i.card ? expectMatches(i.card, rule) : false));
          if (!bounds || results.includes(null)) {
            unknownRule(zone, { kind: 'expect', zone: name });
            continue;
          }
          const matched = items.filter((_, index) => results[index] === true);
          const n = copies(matched);
          for (const bound of bounds.filter((b) => !satisfies(n, b))) {
            const listed = refs(matched).map((r) => r.name);
            error(
              'EXPECT_MISSING',
              zone,
              t.ruleCount(name, bound, ruleFilter(rule), n, listed),
              refs(matched),
            );
          }
        }
      }
    }

    // Cópias por nome: a zona + as cartas dela que estão no sideboard.
    if (rules['quantity'] !== undefined) {
      const bounds = parseBounds(rules['quantity']);
      if (!bounds) unknownRule(zone, { kind: 'quantity', zone: name });
      else {
        const pool =
          zone === 'sideboard'
            ? items
            : [...items, ...inZone('sideboard').filter((i) => homeOf.get(i.entry.cardId) === zone)];
        const byName = new Map<string, Resolved[]>();
        for (const item of pool) {
          const key = item.card?.name ?? item.entry.nameSnapshot;
          byName.set(key, [...(byName.get(key) ?? []), item]);
        }
        for (const [cardName, group] of byName) {
          const n = copies(group);
          const withSideboard = group.some((g) => inZone('sideboard').includes(g));
          for (const bound of bounds.filter((b) => !satisfies(n, b))) {
            error(
              'QUANTITY_LIMIT',
              withSideboard ? 'sideboard' : zone,
              t.copies(cardName, n, name, withSideboard && zone !== 'sideboard', bound),
              refs(group),
            );
          }
        }
      }
    }

    // Pontos do sideboard: cada carta vale os `sideboardPoints` da zona de origem.
    if (rules['points'] !== undefined) {
      const bounds = parseBounds(rules['points']);
      const { total, unknown } = sumSideboardPoints(items, ruleset);
      if (unknown || !bounds) unknownRule(zone, { kind: 'points', zone: name });
      else {
        for (const bound of bounds.filter((b) => !satisfies(total, b))) {
          error('POINTS_LIMIT', zone, t.points(name, total, bound, pointsLegend(ruleset, label)));
        }
      }
    }
  }

  // Legalidade por carta (banidas: limite 0), somando todas as zonas do deck.
  const legalityCopies = new Map<CardId, Resolved[]>();
  for (const zone of LEGALITY_ZONES) {
    for (const item of inZone(zone)) {
      if (item.card)
        legalityCopies.set(item.entry.cardId, [
          ...(legalityCopies.get(item.entry.cardId) ?? []),
          item,
        ]);
    }
  }
  for (const group of legalityCopies.values()) {
    const card = group[0]?.card;
    if (!card) continue;
    const limit = getFormatLimit(card, deck.format);
    const n = copies(group);
    if (limit === null || n <= limit) continue;
    const zones = [
      ...new Set(LEGALITY_ZONES.filter((z) => inZone(z).some((i) => group.includes(i)))),
    ];
    error(
      'LEGALITY_LIMIT',
      zones.length === 1 ? (zones[0] ?? null) : null,
      limit === 0 ? t.banned(card.name) : t.legalityLimit(card.name, n, limit),
      refs(group.slice(0, 1)),
    );
  }

  const hasError = issues.some((i) => i.severity === 'error');
  return {
    status: hasError ? 'invalid' : incomplete ? 'incomplete' : 'valid',
    format: deck.format,
    issues,
  };
}

/** Zona onde fica a carta que libera (`unlock[0].deck`), para a mensagem. */
function unlockDeckOf(unlock: unknown): ZoneId | null {
  const first: unknown = Array.isArray(unlock) ? unlock[0] : null;
  const deck = typeof first === 'object' && first !== null ? (first as Rule)['deck'] : null;
  return isZoneId(deck) ? deck : null;
}

/**
 * Uma zona vazia satisfaz as regras dela? Só quando há `count` reconhecido que
 * aceita 0. As outras chaves (whitelist, quantity, unlock…) restringem cartas
 * presentes e não se aplicam a uma zona vazia; `expect` exige cartas, então
 * a zona não é opcional.
 */
function optionalZone(rules: Rule): boolean {
  if (rules['expect'] !== undefined || rules['countBonus'] !== undefined) return false;
  const bounds = parseBounds(rules['count']);
  return bounds !== null && bounds.every((bound) => satisfies(0, bound));
}

/** Soma dos `countBonus` ativos; `null` se a estrutura não for reconhecida. */
function countBonus(
  value: unknown,
  resolved: ReadonlyMap<ZoneId, readonly Resolved[]>,
): number | null {
  if (value === undefined) return 0;
  if (!Array.isArray(value)) return null;
  let total = 0;
  for (const bonus of value as Rule[]) {
    const { amount: n, card, deck } = bonus ?? {};
    if (typeof n !== 'number' || typeof card !== 'string' || !isZoneId(deck)) return null;
    const present = (resolved.get(deck) ?? []).some(
      (i) => (i.card?.name ?? i.entry.nameSnapshot) === card,
    );
    if (present) total += n;
  }
  return total;
}

/** Pontos de cada cópia do sideboard por zona de origem (ex.: Material Deck 3, Main Deck 1). */
function pointsLegend(
  ruleset: DeckRuleset,
  label: (zone: ZoneId) => string,
): { zone: string; points: number }[] {
  return Object.entries(ruleset.decks)
    .filter(([zone, rules]) => isZoneId(zone) && typeof rules['sideboardPoints'] === 'number')
    .map(([zone, rules]) => ({
      zone: label(zone as ZoneId),
      points: rules['sideboardPoints'] as number,
    }));
}
