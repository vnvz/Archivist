import type { CardId, CatalogCard } from '../domain/card';
import type { Deck } from '../domain/deck';

/**
 * Mão inicial pela regra oficial (spec 01, docs/GAME-RULES.md §5): no início
 * da partida, cada jogador põe em campo o Champion de nível 0 do Material Deck
 * e resolve as habilidades **On Enter** que dão a mão inicial. As regras não
 * fixam o tamanho da mão nem têm mulligan: o número vem do texto do Champion.
 *
 * O reconhecedor só lê a habilidade On Enter e só aceita formas confirmadas
 * nos textos reais dos 31 Spirits nível 0 (snapshot 8cdc2dac0020330e,
 * 2026-11-24). Qualquer outra coisa é `unknown`: a interface pergunta o número
 * ao usuário, nunca palpita.
 */
export type OpeningDraw =
  | {
      readonly kind: 'known';
      readonly count: number;
      /** "Draw N cards" vai para a mão; "Draw N cards into your memory", para a memória. */
      readonly destination: 'hand' | 'memory';
      /** Glimpse no On Enter (antes ou depois da compra): escolha do jogador, não simulada. */
      readonly glimpse: number | null;
    }
  | {
      readonly kind: 'unknown';
      readonly reason: 'no-on-enter' | 'no-draw' | 'several-draws' | 'unrecognized';
    };

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
};

const NUMBER = `(\\d+|${Object.keys(NUMBER_WORDS).join('|')})`;

/** "Draw N cards", opcionalmente "into your memory", terminando em pontuação, "then" ou no fim. */
const DRAW = new RegExp(
  `\\bdraw\\s+${NUMBER}\\s+cards?(\\s+into\\s+your\\s+memory)?(?=\\s*(?:[.,;]|then\\b|$))`,
  'gi',
);
const ANY_DRAW = /\bdraws?\b/gi;
const GLIMPSE = new RegExp(`\\bglimpse\\s+${NUMBER}\\b`, 'gi');
const ON_ENTER = /^\s*On Enter\s*:\s*(.*)$/gim;

function toNumber(text: string): number {
  return NUMBER_WORDS[text.toLowerCase()] ?? Number.parseInt(text, 10);
}

/** Texto da habilidade On Enter (uma linha), com espaços normalizados; `null` se não houver uma só. */
function onEnterAbility(effect: string | null): string | null {
  const matches = [...(effect ?? '').matchAll(ON_ENTER)];
  if (matches.length !== 1) return null;
  return matches[0]![1]!.replace(/\s+/g, ' ').trim();
}

/** Quantas cartas o Champion compra ao entrar, e para onde. */
export function openingDrawFor(champion: CatalogCard): OpeningDraw {
  const ability = onEnterAbility(champion.effectText);
  if (ability === null) return { kind: 'unknown', reason: 'no-on-enter' };
  const draws = [...ability.matchAll(DRAW)];
  const anyDraw = ability.match(ANY_DRAW)?.length ?? 0;
  if (draws.length === 0)
    return { kind: 'unknown', reason: anyDraw > 0 ? 'unrecognized' : 'no-draw' };
  if (draws.length > 1) return { kind: 'unknown', reason: 'several-draws' };
  // Outra menção a "draw" que não seja a compra reconhecida (ex.: "draw a card"): não arrisca.
  if (anyDraw !== 1) return { kind: 'unknown', reason: 'unrecognized' };
  const glimpses = [...ability.matchAll(GLIMPSE)];
  if (glimpses.length > 1) return { kind: 'unknown', reason: 'unrecognized' };
  const draw = draws[0]!;
  const count = toNumber(draw[1]!);
  if (!Number.isInteger(count) || count < 1) return { kind: 'unknown', reason: 'unrecognized' };
  return {
    kind: 'known',
    count,
    destination: draw[2] ? 'memory' : 'hand',
    glimpse: glimpses.length === 1 ? toNumber(glimpses[0]![1]!) : null,
  };
}

/** Champion que pode começar a partida: Spirit de nível 0 (a mesma exigência do ruleset). */
export function isStartingChampion(card: CatalogCard): boolean {
  return card.types.includes('CHAMPION') && card.classes.includes('SPIRIT') && card.level === 0;
}

/** Spirits de nível 0 do Material Deck, na ordem do deck, sem repetição. */
export function startingChampions(
  deck: Deck,
  getCard: (id: CardId) => CatalogCard | undefined,
): CatalogCard[] {
  const seen = new Set<CardId>();
  const result: CatalogCard[] = [];
  for (const entry of deck.zones.material) {
    const card = getCard(entry.cardId);
    if (!card || seen.has(card.id) || !isStartingChampion(card)) continue;
    seen.add(card.id);
    result.push(card);
  }
  return result;
}
