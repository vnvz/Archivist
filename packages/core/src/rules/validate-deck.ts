import type { DeckRuleset } from '../catalog/types';
import { getFormatLimit, type CardId, type CatalogCard, type FormatId } from '../domain/card';
import type { Deck, DeckEntry } from '../domain/deck';
import { LEGALITY_ZONES, ZONES, isZoneId, type ZoneId } from '../domain/zones';
import { cardZoneEligibility, ruleMatches, sideboardHomeZone } from './zone-eligibility';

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
  | 'EXCLUDED_ZONE';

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
}

type Op = '<=' | '>=' | '=' | '<' | '>';
interface Bound {
  readonly op: Op;
  readonly value: number;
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

/** "ao menos 1", "no máximo 12"… */
function amount({ op, value }: Bound): string {
  const text: Record<Op, string> = {
    '>=': `ao menos ${value}`,
    '<=': `no máximo ${value}`,
    '=': `exatamente ${value}`,
    '<': `menos de ${value}`,
    '>': `mais de ${value}`,
  };
  return text[op];
}

/** "pode ter no máximo 1" / "precisa de ao menos 1". */
const need = (bound: Bound) =>
  `${bound.op === '<=' || bound.op === '<' ? 'pode ter' : 'precisa de'} ${amount(bound)}`;

/** "o máximo é 4", "o mínimo é 60"… */
function limitText({ op, value }: Bound): string {
  const text: Record<Op, string> = {
    '<=': `o máximo é ${value}`,
    '>=': `o mínimo é ${value}`,
    '=': `deve ser exatamente ${value}`,
    '<': `deve ser menos de ${value}`,
    '>': `deve ser mais de ${value}`,
  };
  return text[op];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const titleCase = (value: string) =>
  value
    .toLowerCase()
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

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

/** "carta do tipo Champion, da classe Spirit, de nível 0". */
function describeRule(rule: Rule): string {
  const parts: string[] = [];
  const types = rule['types'];
  const classes = rule['classes'];
  if (Array.isArray(types)) parts.push(`do tipo ${types.map(String).map(titleCase).join(' ')}`);
  if (Array.isArray(classes))
    parts.push(`da classe ${classes.map(String).map(titleCase).join(' ')}`);
  if (typeof rule['level'] === 'number') parts.push(`de nível ${rule['level']}`);
  if (rule['costType'] === 'MEMORY') parts.push('de custo de memória');
  if (rule['costType'] === 'RESERVE') parts.push('de custo de reserva');
  if (typeof rule['effectIncludes'] === 'string') {
    parts.push(`com "${rule['effectIncludes']}" no texto`);
  }
  return parts.join(', ');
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
]);

interface Resolved {
  readonly entry: DeckEntry;
  readonly card: CatalogCard | null;
}

const copies = (items: readonly Resolved[]) => items.reduce((sum, i) => sum + i.entry.quantity, 0);

const refs = (items: readonly Resolved[]): ValidationCardRef[] =>
  items.map(({ entry, card }) => ({
    cardId: entry.cardId,
    name: card?.name ?? entry.nameSnapshot,
  }));

export function validateDeck(deck: Deck, context: ValidationContext): ValidationReport {
  const { ruleset } = context;
  const issues: ValidationIssue[] = [];
  let incomplete = false;

  const add = (issue: ValidationIssue) => issues.push(issue);
  const error = (
    code: ValidationCode,
    zone: ZoneId | null,
    message: string,
    cards: ValidationCardRef[] = [],
  ) => add({ severity: 'error', code, zone, cards, message });
  const unknownRule = (zone: ZoneId | null, what: string) => {
    incomplete = true;
    add({
      severity: 'warning',
      code: 'UNKNOWN_RULE',
      zone,
      cards: [],
      message: `O ruleset oficial tem ${what} que este app ainda não sabe avaliar. A validação está incompleta.`,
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
        message: `${ZONES[zone].label}: ${plural(n, 'carta', 'cartas')} fora da validação (zona do app, não faz parte do deck oficial).`,
      });
    }
  }

  if (!ruleset) {
    add({
      severity: 'warning',
      code: 'NO_RULESET',
      zone: null,
      cards: [],
      message:
        'As regras oficiais do formato não estão disponíveis (catálogo não carregado). O deck não foi validado.',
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
  if (missing.length > 0) {
    incomplete = true;
    add({
      severity: 'warning',
      code: 'CARD_NOT_FOUND',
      zone: null,
      cards: missing,
      message: `${plural(missing.length, 'carta não está', 'cartas não estão')} no catálogo atual e não ${missing.length === 1 ? 'pôde' : 'puderam'} ser avaliadas: ${missing.map((m) => m.name).join(', ')}.`,
    });
  }

  // Zonas do ruleset.
  const rulesetZones: ZoneId[] = [];
  for (const [key, rules] of Object.entries(ruleset.decks)) {
    if (!isZoneId(key) || !LEGALITY_ZONES.includes(key)) {
      unknownRule(null, `a zona "${key}"`);
      continue;
    }
    rulesetZones.push(key);
    for (const ruleKey of Object.keys(rules)) {
      if (!KNOWN_ZONE_KEYS.has(ruleKey)) unknownRule(key, `a regra "${ruleKey}" em ${label(key)}`);
    }
  }

  for (const zone of LEGALITY_ZONES) {
    const n = copies(inZone(zone));
    if (n > 0 && !rulesetZones.includes(zone)) {
      error(
        'UNEXPECTED_DECK',
        zone,
        `${ZONES[zone].label} não existe neste formato: remova ${plural(n, 'carta', 'cartas')} dessa zona.`,
        refs(inZone(zone)),
      );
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

    // Total de cartas da zona (com bônus, ex.: Greater Boon of Proxia: +3 no Material).
    if (rules['count'] !== undefined) {
      const bounds = parseBounds(rules['count']);
      const bonus = countBonus(rules['countBonus'], resolved);
      if (!bounds) unknownRule(zone, `um limite de cartas em ${name}`);
      else if (bonus === null) unknownRule(zone, `um bônus de limite em ${name}`);
      else {
        const total = copies(items);
        for (const bound of bounds) {
          const adjusted =
            bound.op === '>=' || bound.op === '>'
              ? bound
              : { ...bound, value: bound.value + bonus };
          if (!satisfies(total, adjusted)) {
            error(
              'DECK_LIMIT',
              zone,
              `${name} tem ${plural(total, 'carta', 'cartas')}; deve ter ${amount(adjusted)}.` +
                (bonus > 0 ? ` (limite ampliado em ${bonus} por carta do deck)` : ''),
            );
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
        error(
          'INCORRECT_DECK',
          zone,
          `${item.card.name} não pode ficar em ${name} pelas regras oficiais do formato.`,
          refs([item]),
        );
      } else if (result === 'unknown') eligibilityUnknown = true;
    }
    if (eligibilityUnknown) unknownRule(zone, `uma regra de cartas permitidas em ${name}`);

    // Contagem por tipo dentro da whitelist (Pantheon: 1 Lesser Boon e 1 Greater Boon).
    const whitelist = rules['whitelist'];
    if (Array.isArray(whitelist)) {
      for (const rule of whitelist as Rule[]) {
        if (typeof rule !== 'object' || rule === null || rule['count'] === undefined) continue;
        const bounds = parseBounds(rule['count']);
        if (!bounds) {
          unknownRule(zone, `uma contagem por tipo em ${name}`);
          continue;
        }
        const matched = items.filter((i) => i.card && ruleMatches(i.card, rule) === true);
        if (items.some((i) => i.card && ruleMatches(i.card, rule) === null)) {
          unknownRule(zone, `uma contagem por tipo em ${name}`);
          continue;
        }
        const n = copies(matched);
        for (const bound of bounds.filter((b) => !satisfies(n, b))) {
          error(
            'TYPE_COUNT',
            zone,
            `${name} ${need(bound)} ${bound.value === 1 ? 'carta' : 'cartas'} ${describeRule(rule)} (há ${n}).`,
            refs(matched),
          );
        }
      }
    }

    // Exigências (ex.: ao menos 1 Champion Spirit de nível 0; no máximo 1 Divine Relic).
    const expect = rules['expect'];
    if (expect !== undefined) {
      if (!Array.isArray(expect)) unknownRule(zone, `uma exigência em ${name}`);
      else {
        for (const rule of expect as Rule[]) {
          const bounds =
            typeof rule === 'object' && rule !== null ? parseBounds(rule['count']) : null;
          const results = items.map((i) => (i.card ? expectMatches(i.card, rule) : false));
          if (!bounds || results.includes(null)) {
            unknownRule(zone, `uma exigência em ${name}`);
            continue;
          }
          const matched = items.filter((_, index) => results[index] === true);
          const n = copies(matched);
          for (const bound of bounds.filter((b) => !satisfies(n, b))) {
            const listed =
              matched.length > 0
                ? `: ${refs(matched)
                    .map((r) => r.name)
                    .join(', ')}`
                : '';
            error(
              'EXPECT_MISSING',
              zone,
              `${name} ${need(bound)} ${bound.value === 1 ? 'carta' : 'cartas'} ${describeRule(rule)} (há ${n}${listed}).`,
              refs(matched),
            );
          }
        }
      }
    }

    // Cópias por nome: a zona + as cartas dela que estão no sideboard.
    if (rules['quantity'] !== undefined) {
      const bounds = parseBounds(rules['quantity']);
      if (!bounds) unknownRule(zone, `um limite de cópias em ${name}`);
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
              `${cardName}: ${plural(n, 'cópia', 'cópias')}${withSideboard && zone !== 'sideboard' ? ` (${name} + Sideboard)` : ''}; em ${name}, ${limitText(bound)}.`,
              refs(group),
            );
          }
        }
      }
    }

    // Pontos do sideboard: cada carta vale os `sideboardPoints` da zona de origem.
    if (rules['points'] !== undefined) {
      const bounds = parseBounds(rules['points']);
      let total = 0;
      let unknown = !bounds;
      for (const item of items) {
        const home = homeOf.get(item.entry.cardId);
        if (!home || home === 'none') continue; // ausente do catálogo ou INCORRECT_DECK
        const points = home === 'unknown' ? undefined : ruleset.decks[home]?.['sideboardPoints'];
        if (typeof points !== 'number') unknown = true;
        else total += points * item.entry.quantity;
      }
      if (unknown || !bounds) unknownRule(zone, `uma regra de pontos em ${name}`);
      else {
        for (const bound of bounds.filter((b) => !satisfies(total, b))) {
          error(
            'POINTS_LIMIT',
            zone,
            `${name} soma ${plural(total, 'ponto', 'pontos')}; ${limitText(bound)}. ${pointsLegend(ruleset, label)}`,
          );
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
      limit === 0
        ? `${card.name} está banida neste formato.`
        : `${card.name}: ${plural(n, 'cópia', 'cópias')}; a legalidade oficial do formato permite no máximo ${limit}.`,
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

/** "Cartas do Material Deck valem 3 pontos; do Main Deck, 1." */
function pointsLegend(ruleset: DeckRuleset, label: (zone: ZoneId) => string): string {
  const parts = Object.entries(ruleset.decks)
    .filter(([zone, rules]) => isZoneId(zone) && typeof rules['sideboardPoints'] === 'number')
    .map(
      ([zone, rules]) =>
        `${label(zone as ZoneId)}: ${plural(rules['sideboardPoints'] as number, 'ponto', 'pontos')}`,
    );
  return parts.length > 0 ? `Valor de cada cópia por zona de origem — ${parts.join('; ')}.` : '';
}
