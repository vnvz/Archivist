import type { CardId } from '../domain/card';
import type { Deck } from '../domain/deck';
import { drawsByTurn, type TurnOptions } from '../stats/draw-odds';

/**
 * Mesa de teste da Mão de exemplo (docs/ARCHITECTURE.md §5.20): o lado do
 * jogador numa mesa, para jogar "sozinho" (goldfish). Só o arranjo inicial e
 * as compras seguem regras conferidas (docs/GAME-RULES.md §5): Spirit nível 0
 * em campo, mão inicial do texto dele, uma compra por turno, quem começa pula
 * a do turno 1 em 2 jogadores. Todo o resto é movimento livre feito pelo
 * usuário: o app não valida custos, alvos nem zonas.
 */

export type TableZone =
  'hand' | 'field' | 'memory' | 'deck' | 'graveyard' | 'banishment' | 'material';

export const TABLE_ZONES: readonly TableZone[] = [
  'hand',
  'field',
  'memory',
  'deck',
  'graveyard',
  'banishment',
  'material',
];

/** Uma cópia física na mesa; `uid` distingue cópias da mesma carta. */
export interface TableCard {
  readonly uid: string;
  readonly cardId: CardId;
  /** Em repouso (girada), marcado à mão pelo usuário; só faz sentido no field. */
  readonly rested: boolean;
}

export interface TableState {
  /** Em cada zona, a ordem de exibição; no deck, o índice 0 é o topo. */
  readonly zones: Readonly<Record<TableZone, readonly TableCard[]>>;
  readonly turn: number;
  readonly options: TurnOptions;
  /** Última compra pedida com o deck vazio (pelas regras, o jogador perderia). */
  readonly deckedOut: boolean;
}

export interface TableSetup {
  /** Main Deck já embaralhado (topo primeiro), ex.: `shuffledMainDeck`. */
  readonly order: readonly CardId[];
  /** Spirit nível 0 que começa em campo; `null` se o deck não tiver um. */
  readonly championId: CardId | null;
  readonly openingCount: number;
  readonly openingTo: 'hand' | 'memory';
  readonly options: TurnOptions;
}

const emptyZones = (): Record<TableZone, TableCard[]> => ({
  hand: [],
  field: [],
  memory: [],
  deck: [],
  graveyard: [],
  banishment: [],
  material: [],
});

/**
 * Arranjo do início da partida: Spirit em campo, resto do Material Deck à
 * parte, Main Deck na ordem dada, mão inicial comprada (para a mão ou a
 * memória) e a compra do turno 1, se a regra der uma.
 */
export function setupTable(deck: Deck, setup: TableSetup): TableState {
  let next = 0;
  const make = (cardId: CardId): TableCard => ({ uid: `c${next++}`, cardId, rested: false });
  const zones = emptyZones();

  let championPlaced = false;
  for (const entry of deck.zones.material) {
    for (let i = 0; i < entry.quantity; i++) {
      const card = make(entry.cardId);
      if (!championPlaced && entry.cardId === setup.championId) {
        zones.field.push(card);
        championPlaced = true;
      } else zones.material.push(card);
    }
  }
  zones.deck = setup.order.map(make);
  const opening = zones.deck.splice(0, Math.max(0, setup.openingCount));
  zones[setup.openingTo].push(...opening);

  const state: TableState = { zones, turn: 1, options: setup.options, deckedOut: false };
  return drawCards(state, drawsByTurn(1, setup.options));
}

/** Compra `count` cartas do topo para a mão; sem cartas, marca `deckedOut`. */
export function drawCards(state: TableState, count = 1): TableState {
  let current = state;
  for (let i = 0; i < count; i++) {
    const [top, ...rest] = current.zones.deck;
    if (!top) return { ...current, deckedOut: true };
    current = {
      ...current,
      deckedOut: false,
      zones: { ...current.zones, deck: rest, hand: [...current.zones.hand, top] },
    };
  }
  return current;
}

/** Próximo turno: a compra da Draw Phase (sempre 1 depois do turno 1). */
export function nextTurn(state: TableState): TableState {
  const turn = state.turn + 1;
  const draws = drawsByTurn(turn, state.options) - drawsByTurn(state.turn, state.options);
  return drawCards({ ...state, turn }, draws);
}

/**
 * Move uma carta para outra zona (ou dentro da mesma). No deck, `position`
 * escolhe o topo (padrão) ou o fundo; nas demais, a carta vai para o fim.
 * Sair do field desfaz o repouso. Carta inexistente: estado inalterado.
 */
export function moveTableCard(
  state: TableState,
  uid: string,
  to: TableZone,
  position: 'top' | 'bottom' = 'top',
): TableState {
  const from = TABLE_ZONES.find((zone) => state.zones[zone].some((c) => c.uid === uid));
  if (!from) return state;
  const card = state.zones[from].find((c) => c.uid === uid)!;
  const moved = to === 'field' ? card : { ...card, rested: false };
  const zones = { ...state.zones, [from]: state.zones[from].filter((c) => c.uid !== uid) };
  const target = zones[to];
  zones[to] = to === 'deck' && position === 'top' ? [moved, ...target] : [...target, moved];
  return { ...state, zones, deckedOut: false };
}

/** Alterna o repouso de uma carta do field. */
export function toggleRested(state: TableState, uid: string): TableState {
  return {
    ...state,
    zones: {
      ...state.zones,
      field: state.zones.field.map((c) => (c.uid === uid ? { ...c, rested: !c.rested } : c)),
    },
  };
}

/** Embaralha o deck (Fisher–Yates) com o `rng` dado. */
export function shuffleTableDeck(state: TableState, rng: () => number): TableState {
  const deck = [...state.zones.deck];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return { ...state, zones: { ...state.zones, deck } };
}
