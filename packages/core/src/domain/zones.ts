/**
 * Zonas (categorias) de um deck.
 *
 * - `main`, `material` e `sideboard` correspondem às zonas oficiais usadas pelo
 *   validador oficial (`GET /omnidex/decklist-validator`).
 * - `pantheon` é a zona oficial de Boons do formato Pantheon (mesma fonte).
 * - `song` é o Song Deck oficial (mesma fonte, desde 2026-12-04): Songs
 *   Unlockable, liberado pelo `unlock` do ruleset (Casella, Volant Songstress
 *   no Material Deck). Ver `zone-unlock.ts`.
 * - `tokens` é uma categoria de apoio, NÃO oficial, para cartas que o jogo gera
 *   ou que ficam fora dos decks (tipos TOKEN, MASTERY e STATUS — decisão do
 *   usuário em 2026-11-13). Não participa da legalidade.
 * - `maybeboard` é uma categoria pessoal, NÃO oficial: nunca participa da
 *   validação de legalidade e é excluída por padrão das exportações competitivas.
 */
export const ZONE_IDS = [
  'main',
  'material',
  'sideboard',
  'pantheon',
  'song',
  'tokens',
  'maybeboard',
] as const;

export type ZoneId = (typeof ZONE_IDS)[number];

export interface ZoneDefinition {
  readonly id: ZoneId;
  readonly label: string;
  /** Zona oficial do jogo (participa da validação de legalidade). */
  readonly official: boolean;
}

export const ZONES: Readonly<Record<ZoneId, ZoneDefinition>> = {
  main: { id: 'main', label: 'Main Deck', official: true },
  material: { id: 'material', label: 'Material Deck', official: true },
  sideboard: { id: 'sideboard', label: 'Sideboard', official: true },
  pantheon: { id: 'pantheon', label: 'Pantheon', official: true },
  song: { id: 'song', label: 'Song Deck', official: true },
  tokens: { id: 'tokens', label: 'Tokens', official: false },
  maybeboard: { id: 'maybeboard', label: 'Maybeboard', official: false },
};

export function isZoneId(value: unknown): value is ZoneId {
  return typeof value === 'string' && (ZONE_IDS as readonly string[]).includes(value);
}

/** Zonas que participam da validação de legalidade. */
export const LEGALITY_ZONES: readonly ZoneId[] = ZONE_IDS.filter((id) => ZONES[id].official);
