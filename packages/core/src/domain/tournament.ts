import type { CardId, FormatId } from './card';

/**
 * Log pessoal de torneios (spec 09): torneios que o jogador jogou e, em cada um, as rodadas.
 * É um diário privado (navegador e conta do próprio usuário), sem nada público.
 *
 * Regras de torneio usadas (trg.gatcg.com, conferidas em 2026-11-27; spec 09 §2.1):
 * - o sorteio (dado) só decide quem começa o **jogo 1** de rodadas normais (suíço); no
 *   playoff, quem está mais bem colocado escolhe; nos jogos seguintes decide quem perdeu;
 * - bye vale como vitória na partida (2-0-0 no Bo3);
 * - empate intencional é um empate comum.
 *
 * No show (o oponente sorteado não apareceu; decisão do usuário, 2026-11-28): conta como
 * vitória, mostrado à parte como o bye, sem dado, placar nem quem começou; o nome e o
 * Champion do oponente ficam se o jogador souber, mas a rodada fica fora das estatísticas
 * por Champion.
 *
 * Esquema:
 * - 1: versão inicial (0.13.0);
 * - 2: resultado `noShow` e `finished` (torneio finalizado fica só leitura até reabrir).
 *   Um app que só entende a versão 1 vê o registro como "salvo por uma versão mais nova",
 *   sem sobrescrever nem descartar.
 */

export const TOURNAMENT_SCHEMA_VERSION = 2;

export type TournamentId = string;
export type RoundId = string;

export type RoundResult = 'win' | 'loss' | 'draw' | 'bye' | 'noShow';

/** Resultados que contam como vitória sem partida jogada (mostrados à parte). */
export const isWalkover = (result: RoundResult): boolean => result === 'bye' || result === 'noShow';
export type MatchType = 'bo1' | 'bo3';
export type RoundStage = 'swiss' | 'playoff';

/** Limites de texto e de quantidade (spec 09 §4). */
export const TOURNAMENT_LIMITS = {
  name: 80,
  location: 80,
  placement: 20,
  notes: 1000,
  deckName: 80,
  roundLabel: 30,
  opponentName: 60,
  opponentDeckName: 60,
  championName: 80,
  comment: 500,
  rounds: 30,
  playerCount: 10000,
} as const;

/**
 * Foto da lista usada (spec 09 §4.1): **valores iniciais**, a ajustar depois dos testes do
 * usuário com fotos reais. Fonte única: o app usa estes números e a migração do bucket
 * (`supabase/migrations/20261127000100_tournament_photos.sql`) repete os mesmos (um teste
 * confere que batem).
 */
export const TOURNAMENT_PHOTO_LIMITS = {
  /** Lado maior da foto preparada, em pixels. */
  maxSide: 2000,
  /** Alvo da foto preparada: reduz qualidade e depois dimensões até caber. */
  targetBytes: 800 * 1024,
  /** Limite do arquivo no bucket `tournament-photos`. */
  bucketBytes: 1024 * 1024,
  /** Fotos por conta no bucket. */
  perAccount: 200,
  /** Maior arquivo aceito para preparar (antes de reduzir). */
  maxInputBytes: 25 * 1024 * 1024,
  /** Tipos guardados (WebP; JPEG onde o navegador não gera WebP). */
  mimes: ['image/webp', 'image/jpeg'] as const,
} as const;

export const TOURNAMENT_PHOTO_BUCKET = 'tournament-photos';

/** Quem começou o jogo 1 e como foi decidido (TRG, spec 09 §2.1). */
export interface FirstGameStart {
  /** `random` na rodada normal (dado/sorteio); `standing` no playoff (colocação). */
  readonly decidedBy: 'random' | 'standing';
  /** Rodada normal: `true` = ganhou o dado. */
  readonly iStarted: boolean;
}

export interface OpponentChampion {
  /** `null` quando digitado à mão (carta fora do catálogo ou sem catálogo). */
  readonly cardId: CardId | null;
  /** Nome no momento do registro (sempre preenchido). */
  readonly name: string;
}

export interface GameScore {
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
}

export interface TournamentRound {
  readonly id: RoundId;
  /** Vazio = rótulo padrão ("Rodada N", pela posição, traduzido na interface). */
  readonly label: string;
  readonly stage: RoundStage;
  readonly opponentName: string;
  readonly opponentChampion: OpponentChampion | null;
  readonly opponentDeckName: string;
  readonly matchType: MatchType;
  /** Placar em jogos; `null` = não informado. */
  readonly games: GameScore | null;
  /** `null` = não registrado. Só o jogo 1 (spec 09 §2.1). */
  readonly firstGameStart: FirstGameStart | null;
  readonly result: RoundResult;
  readonly comment: string;
}

/** Lista usada no torneio (spec 09 §4.1): cópia da decklist ou foto. */
export type TournamentList =
  | {
      readonly kind: 'decklist';
      /** Código GADB1 do momento em que foi escolhida (cópia; editar o deck não muda). */
      readonly code: string;
      readonly sourceDeckId: string | null;
      readonly savedAt: string;
    }
  | {
      readonly kind: 'photo';
      readonly photoId: string;
      readonly mime: 'image/webp' | 'image/jpeg';
      readonly width: number;
      readonly height: number;
      readonly bytes: number;
      readonly savedAt: string;
    };

/** Deck usado (identificação; opcional). `deckId` só serve para abrir o deck, se existir. */
export interface TournamentDeck {
  readonly deckId: string | null;
  readonly name: string;
  readonly champion: string | null;
}

export interface Tournament {
  readonly schemaVersion: typeof TOURNAMENT_SCHEMA_VERSION;
  readonly id: TournamentId;
  readonly name: string;
  /** `YYYY-MM-DD`, data local do evento. */
  readonly date: string;
  readonly location: string;
  readonly format: FormatId;
  readonly deck: TournamentDeck | null;
  readonly list: TournamentList | null;
  readonly placement: string;
  readonly playerCount: number | null;
  readonly notes: string;
  readonly rounds: readonly TournamentRound[];
  /** Finalizado: só leitura até reabrir (2026-11-28). */
  readonly finished: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: number;
}

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** A data existe no calendário (`2026-02-30` não). */
export function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
