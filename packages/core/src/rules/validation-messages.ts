import { plural, type Locale } from '../i18n';

/**
 * Textos da validação por idioma. A lógica (validate-deck.ts) decide o que
 * reportar; aqui só se escreve a frase. Termos do jogo ficam em inglês.
 */

export type Op = '<=' | '>=' | '=' | '<' | '>';
export interface Bound {
  readonly op: Op;
  readonly value: number;
}

/** Filtro de cartas de uma regra (`types`, `classes`, `level`, `costType`, `effectIncludes`). */
export interface RuleFilter {
  readonly types: readonly string[] | null;
  readonly classes: readonly string[] | null;
  readonly level: number | null;
  readonly costType: 'MEMORY' | 'RESERVE' | null;
  readonly effectIncludes: string | null;
}

/** Parte do ruleset que o app não sabe avaliar. */
export type UnknownPart =
  | { readonly kind: 'zone'; readonly key: string }
  | { readonly kind: 'rule'; readonly key: string; readonly zone: string }
  | {
      readonly kind:
        'count' | 'count-bonus' | 'eligibility' | 'type-count' | 'expect' | 'quantity' | 'points';
      readonly zone: string;
    };

export interface ValidationMessages {
  unknownRule(part: UnknownPart): string;
  excludedZone(zone: string, cards: number): string;
  unsupportedZone(zone: string): string;
  noRuleset(): string;
  cardsNotFound(names: readonly string[]): string;
  unexpectedZone(zone: string, cards: number): string;
  deckLimit(zone: string, total: number, bound: Bound, bonus: number): string;
  notAllowed(card: string, zone: string): string;
  zoneLocked(zone: string, cards: readonly string[], deck: string | null): string;
  /** Contagem por tipo (whitelist) ou exigência (`expect`); `listed` = cartas que contam. */
  ruleCount(
    zone: string,
    bound: Bound,
    rule: RuleFilter,
    n: number,
    listed: readonly string[],
  ): string;
  copies(card: string, n: number, zone: string, withSideboard: boolean, bound: Bound): string;
  points(
    zone: string,
    total: number,
    bound: Bound,
    legend: readonly { zone: string; points: number }[],
  ): string;
  banned(card: string): string;
  legalityLimit(card: string, n: number, limit: number): string;
}

const titleCase = (value: string) =>
  value
    .toLowerCase()
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

// ---------- Português ----------

const ptAmount = ({ op, value }: Bound) =>
  ({
    '>=': `ao menos ${value}`,
    '<=': `no máximo ${value}`,
    '=': `exatamente ${value}`,
    '<': `menos de ${value}`,
    '>': `mais de ${value}`,
  })[op];

const ptLimit = ({ op, value }: Bound) =>
  ({
    '<=': `o máximo é ${value}`,
    '>=': `o mínimo é ${value}`,
    '=': `deve ser exatamente ${value}`,
    '<': `deve ser menos de ${value}`,
    '>': `deve ser mais de ${value}`,
  })[op];

function ptRule(rule: RuleFilter): string {
  const parts: string[] = [];
  if (rule.types) parts.push(`do tipo ${rule.types.map(titleCase).join(' ')}`);
  if (rule.classes) parts.push(`da classe ${rule.classes.map(titleCase).join(' ')}`);
  if (rule.level !== null) parts.push(`de nível ${rule.level}`);
  if (rule.costType === 'MEMORY') parts.push('de custo de memória');
  if (rule.costType === 'RESERVE') parts.push('de custo de reserva');
  if (rule.effectIncludes !== null) parts.push(`com "${rule.effectIncludes}" no texto`);
  return parts.join(', ');
}

const ptUnknown = (part: UnknownPart): string => {
  switch (part.kind) {
    case 'zone':
      return `a zona "${part.key}"`;
    case 'rule':
      return `a regra "${part.key}" em ${part.zone}`;
    case 'count':
      return `um limite de cartas em ${part.zone}`;
    case 'count-bonus':
      return `um bônus de limite em ${part.zone}`;
    case 'eligibility':
      return `uma regra de cartas permitidas em ${part.zone}`;
    case 'type-count':
      return `uma contagem por tipo em ${part.zone}`;
    case 'expect':
      return `uma exigência em ${part.zone}`;
    case 'quantity':
      return `um limite de cópias em ${part.zone}`;
    case 'points':
      return `uma regra de pontos em ${part.zone}`;
  }
};

const ptBR: ValidationMessages = {
  unknownRule: (part) =>
    `O ruleset oficial tem ${ptUnknown(part)} que este app ainda não sabe avaliar. A validação está incompleta.`,
  unsupportedZone: (zone) =>
    `${zone}: zona opcional do formato que este app ainda não monta. O deck é validado sem ela, como se estivesse vazia.`,
  excludedZone: (zone, n) =>
    `${zone}: ${plural(n, 'carta', 'cartas')} fora da validação (zona do app, não faz parte do deck oficial).`,
  noRuleset: () =>
    'As regras oficiais do formato não estão disponíveis (catálogo não carregado). O deck não foi validado.',
  cardsNotFound: (names) =>
    `${plural(names.length, 'carta não está', 'cartas não estão')} no catálogo atual e não ${names.length === 1 ? 'pôde' : 'puderam'} ser avaliadas: ${names.join(', ')}.`,
  unexpectedZone: (zone, n) =>
    `${zone} não existe neste formato: remova ${plural(n, 'carta', 'cartas')} dessa zona.`,
  deckLimit: (zone, total, bound, bonus) =>
    `${zone} tem ${plural(total, 'carta', 'cartas')}; deve ter ${ptAmount(bound)}.` +
    (bonus > 0 ? ` (limite ampliado em ${bonus} por carta do deck)` : ''),
  notAllowed: (card, zone) => `${card} não pode ficar em ${zone} pelas regras oficiais do formato.`,
  zoneLocked: (zone, cards, deck) =>
    `${zone} só pode ser usado com ${cards.join(' ou ') || 'a carta que o libera'}${deck ? ` no ${deck}` : ''}.`,
  ruleCount: (zone, bound, rule, n, listed) =>
    `${zone} ${bound.op === '<=' || bound.op === '<' ? 'pode ter' : 'precisa de'} ${ptAmount(bound)} ${bound.value === 1 ? 'carta' : 'cartas'} ${ptRule(rule)} (há ${n}${listed.length > 0 ? `: ${listed.join(', ')}` : ''}).`,
  copies: (card, n, zone, withSideboard, bound) =>
    `${card}: ${plural(n, 'cópia', 'cópias')}${withSideboard ? ` (${zone} + Sideboard)` : ''}; em ${zone}, ${ptLimit(bound)}.`,
  points: (zone, total, bound, legend) =>
    `${zone} soma ${plural(total, 'ponto', 'pontos')}; ${ptLimit(bound)}. ` +
    (legend.length > 0
      ? `Valor de cada cópia por zona de origem — ${legend.map((l) => `${l.zone}: ${plural(l.points, 'ponto', 'pontos')}`).join('; ')}.`
      : ''),
  banned: (card) => `${card} está banida neste formato.`,
  legalityLimit: (card, n, limit) =>
    `${card}: ${plural(n, 'cópia', 'cópias')}; a legalidade oficial do formato permite no máximo ${limit}.`,
};

// ---------- English ----------

const enAmount = ({ op, value }: Bound) =>
  ({
    '>=': `at least ${value}`,
    '<=': `at most ${value}`,
    '=': `exactly ${value}`,
    '<': `fewer than ${value}`,
    '>': `more than ${value}`,
  })[op];

const enLimit = ({ op, value }: Bound) =>
  ({
    '<=': `the maximum is ${value}`,
    '>=': `the minimum is ${value}`,
    '=': `it must be exactly ${value}`,
    '<': `it must be fewer than ${value}`,
    '>': `it must be more than ${value}`,
  })[op];

function enRule(rule: RuleFilter, many: boolean): string {
  const noun = many ? 'cards' : 'card';
  const lead = [
    rule.level !== null ? `level ${rule.level}` : null,
    rule.classes ? rule.classes.map(titleCase).join(' ') : null,
    rule.types ? rule.types.map(titleCase).join(' ') : null,
  ].filter(Boolean);
  const tail: string[] = [];
  if (rule.costType === 'MEMORY') tail.push('with a memory cost');
  if (rule.costType === 'RESERVE') tail.push('with a reserve cost');
  if (rule.effectIncludes !== null) tail.push(`with "${rule.effectIncludes}" in the text`);
  return [lead.length > 0 ? `${lead.join(' ')} ${noun}` : noun, ...tail].join(' ');
}

const enUnknown = (part: UnknownPart): string => {
  switch (part.kind) {
    case 'zone':
      return `the zone "${part.key}"`;
    case 'rule':
      return `the rule "${part.key}" in ${part.zone}`;
    case 'count':
      return `a card limit in ${part.zone}`;
    case 'count-bonus':
      return `a limit bonus in ${part.zone}`;
    case 'eligibility':
      return `an allowed-cards rule in ${part.zone}`;
    case 'type-count':
      return `a per-type count in ${part.zone}`;
    case 'expect':
      return `a requirement in ${part.zone}`;
    case 'quantity':
      return `a copy limit in ${part.zone}`;
    case 'points':
      return `a points rule in ${part.zone}`;
  }
};

const en: ValidationMessages = {
  unknownRule: (part) =>
    `The official ruleset has ${enUnknown(part)} that this app cannot evaluate yet. Validation is incomplete.`,
  unsupportedZone: (zone) =>
    `${zone}: optional zone of this format that this app cannot build yet. The deck is validated without it, as if it were empty.`,
  excludedZone: (zone, n) =>
    `${zone}: ${plural(n, 'card', 'cards')} not validated (app zone, not part of the official deck).`,
  noRuleset: () =>
    'The official format rules are not available (catalog not loaded). The deck was not validated.',
  cardsNotFound: (names) =>
    `${plural(names.length, 'card is', 'cards are')} not in the current catalog and could not be evaluated: ${names.join(', ')}.`,
  unexpectedZone: (zone, n) =>
    `${zone} does not exist in this format: remove ${plural(n, 'card', 'cards')} from it.`,
  deckLimit: (zone, total, bound, bonus) =>
    `${zone} has ${plural(total, 'card', 'cards')}; it must have ${enAmount(bound)}.` +
    (bonus > 0 ? ` (limit raised by ${bonus} by a card in the deck)` : ''),
  notAllowed: (card, zone) => `${card} is not allowed in ${zone} by the official format rules.`,
  zoneLocked: (zone, cards, deck) =>
    `${zone} can only be used with ${cards.join(' or ') || 'the card that unlocks it'}${deck ? ` in the ${deck}` : ''}.`,
  ruleCount: (zone, bound, rule, n, listed) =>
    `${zone} ${bound.op === '<=' || bound.op === '<' ? 'can have' : 'needs'} ${enAmount(bound)} ${enRule(rule, bound.value !== 1)} (has ${n}${listed.length > 0 ? `: ${listed.join(', ')}` : ''}).`,
  copies: (card, n, zone, withSideboard, bound) =>
    `${card}: ${plural(n, 'copy', 'copies')}${withSideboard ? ` (${zone} + Sideboard)` : ''}; in ${zone}, ${enLimit(bound)}.`,
  points: (zone, total, bound, legend) =>
    `${zone} adds up to ${plural(total, 'point', 'points')}; ${enLimit(bound)}. ` +
    (legend.length > 0
      ? `Value of each copy by home zone — ${legend.map((l) => `${l.zone}: ${plural(l.points, 'point', 'points')}`).join('; ')}.`
      : ''),
  banned: (card) => `${card} is banned in this format.`,
  legalityLimit: (card, n, limit) =>
    `${card}: ${plural(n, 'copy', 'copies')}; the format's official legality allows at most ${limit}.`,
};

export const VALIDATION_MESSAGES: Record<Locale, ValidationMessages> = { en, 'pt-BR': ptBR };
