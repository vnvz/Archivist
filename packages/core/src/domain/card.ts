/**
 * Modelo interno (enxuto) de uma carta do catálogo.
 *
 * É derivado das respostas reais da API oficial (`https://api.gatcg.com`) pelo
 * mapper em `packages/gatcg-api/src/mappers.ts`. Nenhum campo aqui é inventado: cada
 * propriedade corresponde a um campo da API (ver docs/API-INTEGRATION.md).
 *
 * Valores enumerados (tipos, elementos, classes, raridades, sets) são mantidos
 * como `string`/`number` porque a lista oficial vem do endpoint `/option/search`
 * e pode crescer a cada coleção. Não fixamos uniões fechadas para não quebrar
 * quando a API adicionar novos valores.
 */

/** `uuid` oficial da carta (10 caracteres alfanuméricos). Identificador estável. */
export type CardId = string;

/** `uuid` oficial de uma edição (impressão) da carta. */
export type EditionId = string;

/** Formato de jogo como a API o identifica (`/option/search` → `gameFormat`). */
export type FormatId = string;

/**
 * Custo da carta (campo `cost` da API).
 * `value` é número ou `'X'`. Cartas com `cost.type === 'none'` têm `cost = null`.
 * `aria`: custo pago com contadores de aria do Champion (cartas Unlockable/Song de
 * .asphodel/cantabile, visto na API em 2026-12-05; `cost_memory` e `cost_reserve` vêm nulos).
 */
export interface CardCost {
  readonly kind: 'memory' | 'reserve' | 'aria';
  readonly value: number | 'X';
}

/** Velocidade (campo `speed` da API: `true` = Fast, `false` = Slow, `null` = sem velocidade). */
export type CardSpeed = 'fast' | 'slow' | null;

/** Limite de cópias imposto por formato (campo `legality` da API). `limit: 0` = banida. */
export interface FormatLimit {
  readonly limit: number;
}

export type CardLegality = Readonly<Record<FormatId, FormatLimit>>;

export interface CardRuling {
  readonly title: string | null;
  readonly description: string;
  readonly dateAdded: string | null;
}

export interface CardSet {
  readonly id: string;
  readonly name: string;
  /** Prefixo impresso no rodapé da carta (ex.: `ALC`, `DOA Alter`, `ReC-SLM`). */
  readonly prefix: string;
  readonly language: string;
  readonly releaseDate: string | null;
}

/** Face oposta de uma edição dupla-face (`configuration: 'flip'`). */
export interface CardOtherFace {
  readonly cardId: CardId;
  readonly name: string;
  readonly slug: string;
  readonly editionId: EditionId | null;
  readonly imagePath: string | null;
}

export interface CardEdition {
  readonly id: EditionId;
  readonly slug: string;
  readonly collectorNumber: string;
  /** Raridade numérica oficial; rótulos vêm de `/option/search` → `rarity`. */
  readonly rarity: number;
  readonly set: CardSet;
  /** Caminho relativo da imagem na API (ex.: `/cards/images/abc.jpg`). */
  readonly imagePath: string;
  readonly configuration: 'default' | 'flip';
  readonly orientation: 'front' | 'back' | null;
  readonly isDefault: boolean;
  readonly illustrator: string | null;
  /** Texto de efeito da edição, apenas quando difere do texto da carta. */
  readonly effectText: string | null;
  /** Flavor da edição, apenas quando difere do flavor da carta. */
  readonly flavor: string | null;
  readonly otherFaces: readonly CardOtherFace[];
}

export interface CatalogCard {
  readonly id: CardId;
  readonly slug: string;
  readonly name: string;
  readonly types: readonly string[];
  readonly subtypes: readonly string[];
  readonly classes: readonly string[];
  readonly elements: readonly string[];
  readonly cost: CardCost | null;
  readonly level: number | null;
  readonly power: number | null;
  readonly life: number | null;
  readonly durability: number | null;
  readonly speed: CardSpeed;
  /** Texto de efeito em texto puro (`effect_raw`). */
  readonly effectText: string | null;
  /** Texto de efeito como template com marcação (`effect`). */
  readonly effectMarkup: string | null;
  readonly flavor: string | null;
  /** `null` quando a carta não tem nenhuma limitação registrada pela API. */
  readonly legality: CardLegality | null;
  readonly rulings: readonly CardRuling[];
  readonly defaultEditionId: EditionId | null;
  readonly editions: readonly CardEdition[];
  /** Data da última atualização da carta na API (ISO 8601). */
  readonly lastUpdate: string;
}

/** Edição a ser exibida por padrão: a indicada pela API, ou a primeira disponível. */
export function getDefaultEdition(card: CatalogCard): CardEdition | null {
  return (
    card.editions.find((e) => e.id === card.defaultEditionId) ??
    card.editions.find((e) => e.isDefault) ??
    card.editions[0] ??
    null
  );
}

/** Parte numérica inicial do número de colecionador (`044A` → 44); sem número, vai por último. */
function collectorValue(collectorNumber: string): number {
  const value = Number.parseInt(collectorNumber, 10);
  return Number.isNaN(value) ? Number.POSITIVE_INFINITY : value;
}

/** Comparação por unidades de código: igual em qualquer idioma do navegador. */
function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Edição que representa a carta quando só algumas edições interessam (filtro
 * de coleção/raridade do catálogo, filtro de coleção da wantlist): a edição
 * padrão (`getDefaultEdition`), se ela atender a `matches`; senão, a que
 * atende com menor número de colecionador (parte numérica), depois o número
 * completo (`048A` antes de `048B`) e, em empate total, o `id` da edição.
 * `null` se nenhuma edição atende. Determinística. Ver docs/ARCHITECTURE.md
 * §3.1.
 */
export function resolveDisplayEdition(
  card: CatalogCard,
  matches: (edition: CardEdition) => boolean,
): CardEdition | null {
  const preferred = getDefaultEdition(card);
  if (preferred && matches(preferred)) return preferred;
  let best: CardEdition | null = null;
  for (const edition of card.editions) {
    if (matches(edition) && (best === null || compareEditions(edition, best) < 0)) best = edition;
  }
  return best;
}

function compareEditions(a: CardEdition, b: CardEdition): number {
  return (
    collectorValue(a.collectorNumber) - collectorValue(b.collectorNumber) ||
    byCodeUnits(a.collectorNumber, b.collectorNumber) ||
    byCodeUnits(a.id, b.id)
  );
}

/** Limite de cópias imposto pela legalidade da carta em um formato, se houver. */
export function getFormatLimit(card: CatalogCard, format: FormatId): number | null {
  return card.legality?.[format]?.limit ?? null;
}
