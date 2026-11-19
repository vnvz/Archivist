/**
 * Contador de dano para dois jogadores (docs/ARCHITECTURE.md §5.12). Lógica
 * pura, sem React nem armazenamento: valores, limites, toque e segurar,
 * zerar e desfazer. Independente de decks, Champion e validação.
 *
 * Fica em `apps/web` (e não em `packages/core`): é uma ferramenta de mesa da
 * interface, sem relação com o domínio de decks e cartas que o `core` modela
 * e compartilha com o servidor.
 */

export const DAMAGE_MIN = 0;
export const DAMAGE_MAX = 99;

/** Toque curto: ±1. */
export const TAP_STEP = 1;
/** Segurando: ±5 por repetição. */
export const HOLD_STEP = 5;
/** Tempo segurando até a primeira repetição (ms). */
export const HOLD_DELAY_MS = 500;
/** Intervalo entre repetições enquanto o dedo continua pressionado (ms). */
export const HOLD_INTERVAL_MS = 400;
/** Por quanto tempo "Desfazer" fica disponível depois de zerar (ms). */
export const UNDO_WINDOW_MS = 5000;
/** Tamanho máximo do nome de um jogador. */
export const PLAYER_NAME_MAX_LENGTH = 24;

/** 0 = jogador de baixo (lado de quem segura o celular); 1 = jogador de cima (girado). */
export type PlayerIndex = 0 | 1;
export const PLAYERS: readonly PlayerIndex[] = [0, 1];

export interface CounterState {
  readonly damage: readonly [number, number];
  /** Nome escolhido; vazio = nome padrão no idioma da interface ("Jogador 1"). */
  readonly names: readonly [string, string];
}

export const INITIAL_STATE: CounterState = { damage: [0, 0], names: ['', ''] };

/** Limita ao intervalo 0–99 (sempre até dois dígitos); valores inválidos viram 0. */
export function clampDamage(value: number): number {
  if (!Number.isFinite(value)) return DAMAGE_MIN;
  return Math.min(DAMAGE_MAX, Math.max(DAMAGE_MIN, Math.trunc(value)));
}

function withPlayer<T>(pair: readonly [T, T], player: PlayerIndex, value: T): readonly [T, T] {
  return player === 0 ? [value, pair[1]] : [pair[0], value];
}

/**
 * Soma `delta` ao dano do jogador, dentro dos limites. Devolve o mesmo
 * objeto se nada mudou (ex.: já em 0 e tocou em diminuir).
 */
export function applyDelta(state: CounterState, player: PlayerIndex, delta: number): CounterState {
  const current = state.damage[player];
  const next = clampDamage(current + delta);
  if (next === current) return state;
  return { ...state, damage: withPlayer(state.damage, player, next) };
}

/**
 * Quantas repetições de ±5 já aconteceram depois de `heldMs` segurando:
 * 0 antes do atraso; 1 no atraso; +1 a cada intervalo. Um toque que solta
 * antes do atraso vale ±1 (ver `releaseDelta`).
 */
export function holdRepeats(
  heldMs: number,
  delayMs: number = HOLD_DELAY_MS,
  intervalMs: number = HOLD_INTERVAL_MS,
): number {
  if (heldMs < delayMs) return 0;
  return 1 + Math.floor((heldMs - delayMs) / intervalMs);
}

/**
 * Delta aplicado ao soltar: ±1 se foi um toque (nenhuma repetição aconteceu);
 * 0 se foi um "segurar" (as repetições já foram aplicadas durante o toque).
 */
export function releaseDelta(direction: 1 | -1, repeatsApplied: number): number {
  return repeatsApplied === 0 ? direction * TAP_STEP : 0;
}

/** Zera os danos (os nomes ficam). Devolve o estado anterior para "Desfazer". */
export function resetMatch(state: CounterState): { state: CounterState; undo: CounterState } {
  return { state: { ...state, damage: [0, 0] }, undo: state };
}

/** Desfaz o "zerar": volta os danos de antes, mantendo os nomes atuais. */
export function undoReset(current: CounterState, previous: CounterState): CounterState {
  return { ...current, damage: previous.damage };
}

/** Nome digitado: espaços colapsados, sem controles, até o limite. */
export function normalizePlayerName(name: string): string {
  return (
    name
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, PLAYER_NAME_MAX_LENGTH)
  );
}

export function setPlayerNames(
  state: CounterState,
  names: readonly [string, string],
): CounterState {
  return { ...state, names: [normalizePlayerName(names[0]), normalizePlayerName(names[1])] };
}
