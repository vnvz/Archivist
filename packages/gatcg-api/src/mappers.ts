import type {
  CardCost,
  CardEdition,
  CardLegality,
  CardOtherFace,
  CardRuling,
  CardSpeed,
  CatalogCard,
  CatalogOption,
  CatalogOptionGroups,
  DeckRuleset,
  FormatLimit,
} from '@ga-deckbuilder/core';
import type { ApiMetaDto } from './dto';
import {
  ParseError,
  readArray,
  readBoolean,
  readEnum,
  readNullableNumber,
  readNullableString,
  readNumber,
  readObject,
  readString,
  readStringArray,
  type JsonObject,
} from './parse';

/**
 * Conversão das respostas da API (JSON desconhecido) para o modelo de domínio.
 * Valida apenas o que é consumido; campos extras são ignorados para tolerar
 * a evolução da API. Ver docs/API-INTEGRATION.md.
 */

export function parseCost(value: unknown, path: string): CardCost | null {
  const obj = readObject(value, path);
  const type = readEnum(obj, 'type', ['memory', 'reserve', 'aria', 'none'], path);
  if (type === 'none') return null;
  const raw = readString(obj, 'value', path);
  if (raw === 'X') return { kind: type, value: 'X' };
  if (!/^\d+$/.test(raw)) throw new ParseError(`${path}.value`, 'inteiro ou "X"', raw);
  return { kind: type, value: Number(raw) };
}

export function parseSpeed(obj: JsonObject, path: string): CardSpeed {
  const value = obj['speed'];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'boolean') throw new ParseError(`${path}.speed`, 'boolean | null', value);
  return value ? 'fast' : 'slow';
}

export function parseLegality(value: unknown, path: string): CardLegality | null {
  if (value === null || value === undefined) return null;
  const obj = readObject(value, path);
  const result: Record<string, FormatLimit> = {};
  for (const [format, entry] of Object.entries(obj)) {
    // `{"DRAFT": null}` (dielectric-prelate, 2026-12-05): nenhum limite informado para o
    // formato; tratado como a chave ausente (docs/API-INTEGRATION.md).
    if (entry === null) continue;
    const entryObj = readObject(entry, `${path}.${format}`);
    result[format] = { limit: readNumber(entryObj, 'limit', `${path}.${format}`) };
  }
  return result;
}

function parseRulings(value: unknown, path: string): CardRuling[] {
  if (value === null || value === undefined) return [];
  return readArray(value, path).map((item, i) => {
    const p = `${path}[${i}]`;
    const obj = readObject(item, p);
    const title = readNullableString(obj, 'title', p);
    return {
      title: title === '' ? null : title,
      description: readString(obj, 'description', p),
      dateAdded: readNullableString(obj, 'date_added', p),
    };
  });
}

function parseOtherFaces(value: unknown, path: string): CardOtherFace[] {
  if (value === null || value === undefined) return [];
  return readArray(value, path).map((item, i) => {
    const p = `${path}[${i}]`;
    const obj = readObject(item, p);
    const edition =
      obj['edition'] === null || obj['edition'] === undefined
        ? null
        : readObject(obj['edition'], `${p}.edition`);
    return {
      cardId: readString(obj, 'uuid', p),
      name: readString(obj, 'name', p),
      slug: readString(obj, 'slug', p),
      editionId: readNullableString(obj, 'edition_id', p),
      imagePath: edition ? readNullableString(edition, 'image', `${p}.edition`) : null,
    };
  });
}

export function parseEdition(value: unknown, path: string): CardEdition {
  const obj = readObject(value, path);
  const setObj = readObject(obj['set'], `${path}.set`);
  const setPath = `${path}.set`;
  return {
    id: readString(obj, 'uuid', path),
    slug: readString(obj, 'slug', path),
    collectorNumber: readString(obj, 'collector_number', path),
    rarity: readNumber(obj, 'rarity', path),
    set: {
      id: readString(setObj, 'id', setPath),
      name: readString(setObj, 'name', setPath),
      prefix: readString(setObj, 'prefix', setPath),
      language: readString(setObj, 'language', setPath),
      releaseDate: readNullableString(setObj, 'release_date', setPath),
    },
    imagePath: readString(obj, 'image', path),
    configuration: readEnum(obj, 'configuration', ['default', 'flip'], path),
    orientation:
      obj['orientation'] === null || obj['orientation'] === undefined
        ? null
        : readEnum(obj, 'orientation', ['front', 'back'], path),
    isDefault: readBoolean(obj, 'is_default', path),
    illustrator: readNullableString(obj, 'illustrator', path),
    effectText: readNullableString(obj, 'effect_raw', path),
    flavor: readNullableString(obj, 'flavor', path),
    otherFaces: parseOtherFaces(obj['other_orientations'], `${path}.other_orientations`),
  };
}

export function parseCard(value: unknown, path = 'card'): CatalogCard {
  const obj = readObject(value, path);
  return {
    id: readString(obj, 'uuid', path),
    slug: readString(obj, 'slug', path),
    name: readString(obj, 'name', path),
    types: readStringArray(obj, 'types', path),
    subtypes: readStringArray(obj, 'subtypes', path),
    classes: readStringArray(obj, 'classes', path),
    elements: readStringArray(obj, 'elements', path),
    cost: parseCost(obj['cost'], `${path}.cost`),
    level: readNullableNumber(obj, 'level', path),
    power: readNullableNumber(obj, 'power', path),
    life: readNullableNumber(obj, 'life', path),
    durability: readNullableNumber(obj, 'durability', path),
    speed: parseSpeed(obj, path),
    effectText: readNullableString(obj, 'effect_raw', path),
    effectMarkup: readNullableString(obj, 'effect', path),
    flavor: readNullableString(obj, 'flavor', path),
    legality: parseLegality(obj['legality'], `${path}.legality`),
    rulings: parseRulings(obj['rule'], `${path}.rule`),
    defaultEditionId: readNullableString(obj, 'default_edition', path),
    editions: readArray(obj['editions'], `${path}.editions`).map((e, i) =>
      parseEdition(e, `${path}.editions[${i}]`),
    ),
    lastUpdate: readString(obj, 'last_update', path),
  };
}

export interface RejectedCard {
  readonly index: number;
  readonly slug: string | null;
  readonly reason: string;
}

export interface CardSearchPage {
  readonly cards: CatalogCard[];
  /** Cartas recebidas que não puderam ser interpretadas (não descartadas em silêncio). */
  readonly rejected: RejectedCard[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalCards: number;
  readonly totalPages: number;
  readonly hasMore: boolean;
}

/**
 * Lê uma página de `/cards/search`. Um wrapper inválido lança `ParseError`;
 * uma carta inválida é registrada em `rejected` sem invalidar a página inteira.
 */
export function parseSearchPage(value: unknown): CardSearchPage {
  const path = 'search';
  const obj = readObject(value, path);
  const data = readArray(obj['data'], `${path}.data`);
  const cards: CatalogCard[] = [];
  const rejected: RejectedCard[] = [];
  data.forEach((item, index) => {
    try {
      cards.push(parseCard(item, `${path}.data[${index}]`));
    } catch (error) {
      if (!(error instanceof ParseError)) throw error;
      const obj = typeof item === 'object' && item !== null ? (item as JsonObject) : null;
      const slug = typeof obj?.['slug'] === 'string' ? obj['slug'] : null;
      rejected.push({ index, slug, reason: error.message });
    }
  });
  return {
    cards,
    rejected,
    page: readNumber(obj, 'page', path),
    pageSize: readNumber(obj, 'page_size', path),
    totalCards: readNumber(obj, 'total_cards', path),
    totalPages: readNumber(obj, 'total_pages', path),
    hasMore: readBoolean(obj, 'has_more', path),
  };
}

export function parseMeta(value: unknown): ApiMetaDto {
  const path = 'meta';
  const obj = readObject(value, path);
  return {
    message: readString(obj, 'message', path),
    db: readString(obj, 'db', path),
    commit_hash: readString(obj, 'commit_hash', path),
    deploy_hash: readString(obj, 'deploy_hash', path),
    request_received: readNumber(obj, 'request_received', path),
  };
}

/**
 * Lê `/option/search`. Grupos que não são listas (ex.: estruturas futuras) são
 * ignorados; itens de lista precisam ter `text` e `value`.
 */
export function parseOptions(value: unknown): CatalogOptionGroups {
  const path = 'options';
  const obj = readObject(value, path);
  const result: Record<string, CatalogOption[]> = {};
  for (const [group, list] of Object.entries(obj)) {
    if (!Array.isArray(list)) continue;
    result[group] = list.map((item, i): CatalogOption => {
      const p = `${path}.${group}[${i}]`;
      const o = readObject(item, p);
      const display = readNullableString(o, 'display', p);
      return {
        text: readString(o, 'text', p),
        value: readString(o, 'value', p),
        ...(display === null ? {} : { display }),
      };
    });
  }
  return result;
}

/** Valida a forma estrutural do ruleset; a semântica é tratada na Fase 4. */
export function parseDeckRuleset(value: unknown): DeckRuleset {
  const path = 'ruleset';
  const obj = readObject(value, path);
  const decksObj = readObject(obj['decks'], `${path}.decks`);
  const decks: Record<string, Record<string, unknown>> = {};
  for (const [zone, rules] of Object.entries(decksObj)) {
    decks[zone] = { ...readObject(rules, `${path}.decks.${zone}`) };
  }
  const meta = readObject(obj['metadata'], `${path}.metadata`);
  const metaDecks = readObject(meta['decks'], `${path}.metadata.decks`);
  const names: Record<string, { name: string }> = {};
  for (const [zone, info] of Object.entries(metaDecks)) {
    const p = `${path}.metadata.decks.${zone}`;
    names[zone] = { name: readString(readObject(info, p), 'name', p) };
  }
  return {
    decks,
    metadata: { format: readString(meta, 'format', `${path}.metadata`), decks: names },
  };
}
