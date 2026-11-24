import type { FormatId } from '../domain/card';

/**
 * Probabilidades de compra da Mão de exemplo (spec 01, docs/GAME-RULES.md §5).
 * Distribuição hipergeométrica exata (sem reposição), só com o Main Deck e as
 * compras normais: mão inicial do Champion nível 0 e 1 carta por Draw Phase.
 */

/**
 * Se quem começa compra no primeiro turno, por formato (rules.gatcg.com,
 * 2026-11-24): em partidas de 2 jogadores (Standard, Draft) quem começa pula a
 * Draw Phase do turno 1; no Pantheon, compra. Outros formatos não foram
 * conferidos: `null` (a interface não simula).
 */
const FIRST_PLAYER_DRAWS: Readonly<Record<string, boolean>> = {
  STANDARD: false,
  DRAFT: false,
  PANTHEON: true,
};

export function isSimulatedFormat(format: FormatId): boolean {
  return format in FIRST_PLAYER_DRAWS;
}

export interface TurnOptions {
  readonly goesFirst: boolean;
  readonly format: FormatId;
}

/**
 * Compras da Draw Phase até o fim da Draw Phase do turno `turn` do jogador
 * (1 = o primeiro turno dele). Lança erro em formato não conferido.
 */
export function drawsByTurn(turn: number, { goesFirst, format }: TurnOptions): number {
  assertInteger(turn, 'turn', 1);
  const firstDraws = FIRST_PLAYER_DRAWS[format];
  if (firstDraws === undefined) throw new Error(`Formato sem regra de compra conferida: ${format}`);
  return goesFirst && !firstDraws ? turn - 1 : turn;
}

/**
 * Cartas vistas (mão inicial, inclusive as compradas para a memória, mais as
 * compras) até o fim da Draw Phase do turno `turn`, limitado ao tamanho do
 * Main Deck quando informado.
 */
export function cardsSeenByTurn(
  openingCount: number,
  turn: number,
  options: TurnOptions & { readonly deckSize?: number },
): number {
  assertInteger(openingCount, 'openingCount', 0);
  const seen = openingCount + drawsByTurn(turn, options);
  return options.deckSize === undefined ? seen : Math.min(seen, options.deckSize);
}

const lnFactorials: number[] = [0];

function lnFactorial(n: number): number {
  for (let i = lnFactorials.length; i <= n; i++)
    lnFactorials[i] = lnFactorials[i - 1]! + Math.log(i);
  return lnFactorials[n]!;
}

function lnChoose(n: number, k: number): number {
  return lnFactorial(n) - lnFactorial(k) - lnFactorial(n - k);
}

function assertInteger(value: number, name: string, min: number): void {
  if (!Number.isInteger(value) || value < min) throw new RangeError(`${name} inválido: ${value}`);
}

function validate(N: number, K: number, n: number, k: number): number {
  assertInteger(N, 'N', 0);
  assertInteger(K, 'K', 0);
  assertInteger(n, 'n', 0);
  assertInteger(k, 'k', 0);
  if (K > N) throw new RangeError(`K (${K}) maior que N (${N})`);
  // Amostra maior que a população: todas as cartas foram vistas.
  return Math.min(n, N);
}

/** P(X = k): exatamente `k` sucessos ao comprar `n` de `N` cartas com `K` sucessos. */
export function probExactly(N: number, K: number, n: number, k: number): number {
  const sample = validate(N, K, n, k);
  if (k > K || k > sample || sample - k > N - K) return 0;
  const p = Math.exp(lnChoose(K, k) + lnChoose(N - K, sample - k) - lnChoose(N, sample));
  return Math.min(1, Math.max(0, p));
}

/** P(X ≥ k). */
export function probAtLeast(N: number, K: number, n: number, k: number): number {
  const sample = validate(N, K, n, k);
  if (k === 0) return 1;
  let total = 0;
  for (let i = k; i <= Math.min(K, sample); i++) total += probExactly(N, K, sample, i);
  return Math.min(1, Math.max(0, total));
}
