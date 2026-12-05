import type { CardId, EditionId, FormatId } from './card';
import { ZONE_IDS, type ZoneId } from './zones';

/**
 * Versão do esquema persistido de decks. Incrementar ao mudar a forma de
 * `Deck`/`DeckEntry` e adicionar uma migração em `deck-schema.ts`.
 *
 * Histórico:
 * - 1: modelo inicial (Fase 0).
 * - 2: `revision` (controle de concorrência entre abas e sincronização futura).
 * - 3: zona `tokens` (Tokens, Masteries e Status).
 * - 4: `favorite` (decks favoritos, Fase 7).
 * - 5: `folder`, `tags` e `versions` (organização e versões salvas, Fase 7).
 * - 6: zona `song` (Song Deck, 2026-12-05).
 */
export const DECK_SCHEMA_VERSION = 6;

export type DeckId = string;

/**
 * Formato com a zona Pantheon (Boons). Identificador como a API o expõe
 * (`/option/search` → `gameFormat`, ruleset `GET /omnidex/decklist-validator?format=PANTHEON`).
 */
export const PANTHEON_FORMAT: FormatId = 'PANTHEON';

/**
 * Formatos oferecidos na criação de decks quando o catálogo (que traz os
 * rulesets oficiais) ainda não está disponível. Decisão registrada no ROADMAP
 * (2026-11-13): STANDARD, DRAFT e PANTHEON.
 */
export const FALLBACK_FORMATS: readonly FormatId[] = ['STANDARD', 'DRAFT', PANTHEON_FORMAT];

/**
 * Entrada de deck: referencia a carta pelo identificador oficial estável e
 * guarda quantidade separadamente. A zona é dada pela lista em que a entrada está.
 * Invariantes: no máximo uma entrada por `cardId` em cada zona; `quantity` é
 * inteiro ≥ 1.
 */
export interface DeckEntry {
  readonly cardId: CardId;
  readonly quantity: number;
  /**
   * Nome da carta no momento em que foi adicionada (ou na última atualização
   * com o catálogo). Permite exibir e exportar o deck sem o catálogo carregado.
   * O catálogo continua sendo a fonte da verdade quando disponível.
   */
  readonly nameSnapshot: string;
  /** Edição preferida para exibição/exportação de imagem. `null` = edição padrão. */
  readonly editionId: EditionId | null;
}

export type DeckZones = Readonly<Record<ZoneId, readonly DeckEntry[]>>;

/**
 * Versão salva manualmente pelo usuário ("Salvar versão"): uma cópia do
 * conteúdo (formato e zonas) num momento, para restaurar ou comparar.
 */
export interface DeckVersion {
  readonly id: string;
  /** Nome dado pelo usuário (pode ser vazio). */
  readonly label: string;
  readonly createdAt: string;
  readonly format: FormatId;
  readonly zones: DeckZones;
}

export interface Deck {
  readonly schemaVersion: typeof DECK_SCHEMA_VERSION;
  readonly id: DeckId;
  readonly name: string;
  /** Formato selecionado para validação (ex.: `STANDARD`). */
  readonly format: FormatId;
  /** Todas as zonas existem em todo deck (listas vazias quando não usadas). */
  readonly zones: DeckZones;
  readonly notes: string;
  /** Marcado como favorito na lista de decks (organização pessoal). */
  readonly favorite: boolean;
  /** Pasta do deck (no máximo uma); `null` = sem pasta. */
  readonly folder: string | null;
  /** Tags livres, sem repetição (comparação sem diferenciar maiúsculas). */
  readonly tags: readonly string[];
  /** Versões salvas manualmente, da mais antiga para a mais nova. */
  readonly versions: readonly DeckVersion[];
  readonly createdAt: string;
  readonly updatedAt: string;
  /**
   * Número de gravações bem-sucedidas. Controlado pelo repositório: cada
   * gravação exige a revisão atual e a incrementa (detecta edição em outra aba).
   */
  readonly revision: number;
}

export function createEmptyZones(): DeckZones {
  return Object.fromEntries(ZONE_IDS.map((id) => [id, []])) as unknown as DeckZones;
}

export interface NewDeckInput {
  readonly id: DeckId;
  readonly name: string;
  readonly format: FormatId;
  /** Data/hora ISO 8601; injetada para manter a função pura e testável. */
  readonly now: string;
}

export function createDeck({ id, name, format, now }: NewDeckInput): Deck {
  return {
    schemaVersion: DECK_SCHEMA_VERSION,
    id,
    name,
    format,
    zones: createEmptyZones(),
    notes: '',
    favorite: false,
    folder: null,
    tags: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
    revision: 0,
  };
}

/** Total de cartas (somando quantidades) de uma zona. */
export function countZone(deck: Deck, zone: ZoneId): number {
  return deck.zones[zone].reduce((sum, entry) => sum + entry.quantity, 0);
}

/**
 * Zonas que um formato pode usar, na ordem de exibição. A zona Pantheon existe
 * apenas em decks do formato Pantheon; o Song Deck, nos demais (o ruleset do
 * Pantheon não tem `song`, 2026-12-05). Se a zona Song aparece no editor
 * depende também do deck: `visibleZones` (`rules/zone-unlock.ts`).
 */
export function zonesForFormat(format: FormatId): readonly ZoneId[] {
  const pantheon = format === PANTHEON_FORMAT;
  return ZONE_IDS.filter((zone) =>
    zone === 'pantheon' ? pantheon : zone === 'song' ? !pantheon : true,
  );
}

/**
 * O formato Pantheon é escolhido na criação do deck e não pode ser trocado
 * depois (nem para outro formato, nem a partir de outro). Assim cartas da zona
 * Pantheon nunca ficam escondidas. Trocas entre os demais formatos são livres.
 */
export function canChangeFormat(from: FormatId, to: FormatId): boolean {
  return from === to || (from !== PANTHEON_FORMAT && to !== PANTHEON_FORMAT);
}
