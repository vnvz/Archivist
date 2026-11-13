/**
 * Tipos das respostas da API oficial (DTOs), no formato em que são RECEBIDAS.
 *
 * Fonte: documentação (https://api-docs.gatcg.com/) + respostas reais
 * inspecionadas em 2026-11-13. Divergências entre docs e respostas reais estão
 * registradas em docs/API-INTEGRATION.md. Apenas os campos consumidos (ou úteis
 * para diagnóstico) estão tipados; demais campos são ignorados pelo mapper.
 *
 * Estes tipos NÃO devem vazar para a UI: use os modelos de `@ga-deckbuilder/core`.
 */

export interface ApiMetaDto {
  message: string;
  db: string;
  commit_hash: string;
  deploy_hash: string;
  request_received: number;
}

export interface ApiCostDto {
  type: 'memory' | 'reserve' | 'none';
  /** String numérica ou `"X"`; `null` quando `type === 'none'`. */
  value: string | null;
}

export interface ApiSetDto {
  id: string;
  name: string;
  prefix: string;
  language: string;
  release_date: string | null;
}

export interface ApiOtherOrientationDto {
  uuid: string;
  name: string;
  slug: string;
  edition_id?: string | null;
  edition?: { uuid: string; image: string | null; orientation: string | null } | null;
}

export interface ApiEditionDto {
  uuid: string;
  card_id: string;
  slug: string;
  image: string;
  collector_number: string;
  rarity: number;
  set: ApiSetDto;
  configuration: 'default' | 'flip';
  orientation: 'front' | 'back' | null;
  is_default: boolean;
  illustrator: string | null;
  effect: string | null;
  effect_raw: string | null;
  flavor: string | null;
  other_orientations?: ApiOtherOrientationDto[];
}

export interface ApiRuleDto {
  title: string | null;
  description: string;
  date_added: string | null;
}

/**
 * Legalidade observada nas respostas reais: `{ "STANDARD": { "limit": 0 } }`.
 * (A documentação descreve como mapa formato → número; o real é formato → objeto.)
 */
export type ApiLegalityDto = Record<string, { limit: number }> | null;

export interface ApiCardDto {
  uuid: string;
  slug: string;
  name: string;
  types: string[];
  subtypes: string[];
  classes: string[];
  elements: string[];
  cost: ApiCostDto;
  level: number | null;
  power: number | null;
  life: number | null;
  durability: number | null;
  /** `true` = Fast, `false` = Slow, `null` = sem velocidade. */
  speed: boolean | null;
  effect: string | null;
  effect_raw: string | null;
  flavor: string | null;
  rule: ApiRuleDto[];
  legality: ApiLegalityDto;
  default_edition: string | null;
  editions: ApiEditionDto[];
  last_update: string;
  /** @deprecated pela API — use `cost`. */
  cost_memory?: number | null;
  /** @deprecated pela API — use `cost`. `-1` indica X. */
  cost_reserve?: number | null;
  /** @deprecated pela API — use `elements`. */
  element?: string;
}

export interface ApiCardSearchPageDto {
  data: ApiCardDto[];
  has_more: boolean;
  page: number;
  page_size: number;
  paginated_cards_count: number;
  total_cards: number;
  total_pages: number;
  sort: string;
  order: 'ASC' | 'DESC';
}
