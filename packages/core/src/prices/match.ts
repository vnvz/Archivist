import type { CatalogOption } from '../catalog/types';
import type { CardEdition, CatalogCard, EditionId } from '../domain/card';
import {
  inferSetMap,
  normalizeCollectorNumber,
  normalizeTcgName,
  productNameMatches,
  type InferredSet,
  type SetGroupMap,
} from './infer';
import { GA_SET_TO_TCGPLAYER_GROUPS } from './set-map';
import type {
  CurioPrice,
  EditionPrice,
  PriceRow,
  TcgGroup,
  TcgPrice,
  TcgProduct,
  UnmatchedReason,
} from './types';

/**
 * Casamento edição do GA → produto do TCGplayer (docs/PRICES.md §4). Função
 * pura e determinística; recebe dados já validados.
 *
 * 1. Grupos do set pela tabela (`set-map.ts`); set novo, ausente da tabela,
 *    pela inferência de `infer.ts` (grupo livre ou 1ª edição do set base).
 * 2. Produtos com o mesmo número de colecionador (`001` = `1`, `044A` = `44A`).
 * 3. Mesmo nome (sem acentos, sem sufixos entre parênteses; em dupla-face, a
 *    frente: "Coiled Fatestone // Serpentine Judicator"). Nome diferente nunca
 *    casa: não mostramos o preço de outra carta.
 * 4. Raridade, quando há mais de um candidato **ou** quando o próprio GA tem
 *    outra edição da carta no mesmo set e número (PR e CPR de uma promo): aí a
 *    raridade é o que distingue a impressão. Sufixos `(CPR)`, `(CSR)`, `(CUR)`
 *    no nome valem como raridade.
 * 5. Ainda empatado: numa edição ` 1st`, o produto marcado `(… 1E)`/`(1st
 *    Edition)`; nas outras, o que não é marcado.
 * 6. Ainda empatado: o produto sem variante no nome (`(Curio Foil)`,
 *    `(Extended Art)`, qualificatórios…), que corresponde à impressão comum.
 * 7. Sobrou um: casou. Senão, `ambiguous` (tratado como não encontrado).
 *
 * Curio Foil (spec 12 §7.1), regra **separada** da escolha acima (a regra 6 continua
 * escolhendo a impressão comum para Normal/Foil): para a edição casada, procura no mesmo
 * grupo os produtos com o mesmo número, o mesmo nome e a mesma raridade cujo sufixo esteja
 * na tabela `CURIO_SUFFIXES`. Exatamente um: vira `curio`. Mais de um: nenhum (ambíguo,
 * no relatório). Nunca o preço de outro produto.
 */

/**
 * Sufixos de nome do TCGplayer que marcam a variante Curio Foil, verificados em todos os
 * 57 grupos de GA no TCGCSV (2026-12-03, `last-updated` 2026-12-02T20:05:44+0000):
 * `(Curio Foil)` 250 produtos (PTM, RDO, SP4) e `(Interference Curio Foil)` 137 (PRD).
 * Não há "Aurora" em nenhum nome: o Curio Foil Aurora de Radiant Origins é listado como
 * `(Curio Foil)`. Tabela explícita, nunca um "contém Curio".
 */
export const CURIO_SUFFIXES: readonly string[] = ['Curio Foil', 'Interference Curio Foil'];

export type MatchOutcome = 'matched' | 'no-price' | UnmatchedReason;

export interface MatchInput {
  readonly cards: readonly CatalogCard[];
  /** `snapshot.options.rarity` (rótulos oficiais das raridades). */
  readonly rarityOptions: readonly CatalogOption[];
  readonly products: readonly TcgProduct[];
  readonly prices: readonly TcgPrice[];
  /** Todos os grupos do TCGCSV, para listar os que nenhum set usa. */
  readonly groups?: readonly TcgGroup[];
  /** Padrão: `GA_SET_TO_TCGPLAYER_GROUPS`. */
  readonly setMap?: SetGroupMap;
  /** Inferir o grupo de sets ausentes da tabela (padrão: `true`). */
  readonly inferNewSets?: boolean;
}

export interface UnmatchedEdition {
  readonly editionId: EditionId;
  readonly cardName: string;
  readonly prefix: string;
  readonly collectorNumber: string;
  readonly reason: UnmatchedReason;
}

/** Produto Curio que nenhuma edição recebeu (para revisão; o build nunca falha por isso). */
export interface UnattachedCurio {
  readonly productId: number;
  readonly groupId: number;
  readonly name: string;
  readonly number: string | null;
  readonly reason: 'no-edition' | 'ambiguous';
}

export interface PriceMatchReport {
  readonly totalEditions: number;
  /** Variantes Curio Foil: ligadas a uma edição (com e sem preço) e as que sobraram. */
  readonly curio: {
    readonly attached: number;
    readonly priced: number;
    readonly unattached: readonly UnattachedCurio[];
  };
  readonly counts: Readonly<Record<MatchOutcome, number>>;
  readonly byPrefix: Readonly<Record<string, Readonly<Partial<Record<MatchOutcome, number>>>>>;
  /** Prefixos do GA ausentes da tabela e sem inferência (sets novos). */
  readonly unmappedPrefixes: readonly string[];
  /** Sets ausentes da tabela cujo grupo foi inferido: confirmar e copiar para a tabela. */
  readonly inferredSets: readonly InferredSet[];
  /** Grupos do TCGplayer que nenhum prefixo usa (sets novos do TCGplayer). */
  readonly unusedGroups: readonly TcgGroup[];
  readonly unmatched: readonly UnmatchedEdition[];
}

export interface MatchResult {
  readonly editions: Readonly<Record<EditionId, EditionPrice>>;
  readonly unmatched: Readonly<Record<EditionId, UnmatchedReason>>;
  readonly report: PriceMatchReport;
}

/** Trechos entre parênteses do nome do produto (`Frostbind (CPR)` → `['CPR']`). */
function nameTags(name: string): string[] {
  return [...name.matchAll(/\(([^)]*)\)/g)].map((m) => (m[1] ?? '').trim());
}

const isFirstEditionTag = (tag: string) => /^1st edition$/i.test(tag) || /^[A-Z]{2,6}1E$/.test(tag);

/** Sufixos que não indicam outra impressão: raridade, Kickstarter ou o próprio número. */
const isNeutralTag = (tag: string) =>
  /^(CSR|CPR|CUR|UR|SR|KS)$/.test(tag) || /^\d{1,3}[A-Z]?$/.test(tag);

const TAG_RARITY: Readonly<Record<string, string>> = {
  CPR: 'collector promo',
  CSR: 'collector super rare',
  CUR: 'collector ultra rare',
};

/** O TCGplayer abrevia os rótulos de promo do GA; os demais são iguais. */
const GA_TO_TCG_RARITY: Readonly<Record<string, string>> = {
  'promotional rare': 'promo',
  'collector promo rare': 'collector promo',
};

function productRarity(product: TcgProduct): string | null {
  for (const tag of nameTags(product.name)) {
    const rarity = TAG_RARITY[tag];
    if (rarity) return rarity;
  }
  return product.rarity?.trim().toLowerCase() ?? null;
}

const isFirstEditionPrefix = (prefix: string) => prefix.endsWith(' 1st');

const isCurioProduct = (product: TcgProduct) =>
  nameTags(product.name).some((tag) => CURIO_SUFFIXES.includes(tag));

/** Linha de preço do Curio: a `Foil`; sem ela, a única outra linha do mesmo produto. */
function curioRow(prices: readonly TcgPrice[]): PriceRow | null {
  const foil = prices.find((p) => p.subTypeName === 'Foil');
  if (foil) return priceRow(foil);
  return prices.length === 1 && prices[0] ? priceRow(prices[0]) : null;
}

function priceRow(price: TcgPrice): PriceRow | null {
  if (price.marketPrice === null && price.lowPrice === null) return null;
  return { market: price.marketPrice, low: price.lowPrice };
}

const OUTCOMES: readonly MatchOutcome[] = [
  'matched',
  'no-price',
  'unmapped-set',
  'no-tcgplayer-set',
  'no-number-match',
  'name-mismatch',
  'ambiguous',
];

export function matchEditions(input: MatchInput): MatchResult {
  const table = input.setMap ?? GA_SET_TO_TCGPLAYER_GROUPS;
  const { setMap, inferred } =
    input.inferNewSets === false
      ? { setMap: table, inferred: [] }
      : inferSetMap({ cards: input.cards, products: input.products, setMap: table });
  const rarityLabels = new Map(
    input.rarityOptions.map((o) => [Number(o.value), o.text.trim().toLowerCase()]),
  );

  // Grupo → número normalizado → produtos (selados, sem número, ficam de fora).
  const byGroup = new Map<number, Map<string, TcgProduct[]>>();
  for (const product of input.products) {
    if (product.number === null) continue;
    let numbers = byGroup.get(product.groupId);
    if (!numbers) byGroup.set(product.groupId, (numbers = new Map()));
    const key = normalizeCollectorNumber(product.number);
    const list = numbers.get(key);
    if (list) list.push(product);
    else numbers.set(key, [product]);
  }
  const pricesByProduct = new Map<number, TcgPrice[]>();
  for (const price of input.prices) {
    const list = pricesByProduct.get(price.productId);
    if (list) list.push(price);
    else pricesByProduct.set(price.productId, [price]);
  }

  const editions: Record<EditionId, EditionPrice> = {};
  const unmatched: Record<EditionId, UnmatchedReason> = {};
  const counts = Object.fromEntries(OUTCOMES.map((o) => [o, 0])) as Record<MatchOutcome, number>;
  const byPrefix: Record<string, Partial<Record<MatchOutcome, number>>> = {};
  const unmappedPrefixes = new Set<string>();
  const usedGroups = new Set<number>();
  const unmatchedList: UnmatchedEdition[] = [];
  /** Produto → edições que o usam, para marcar impressões compartilhadas. */
  const productUsers = new Map<number, EditionId[]>();
  const prefixOf = new Map<EditionId, string>();
  let totalEditions = 0;
  const attachedCurio = new Set<number>();
  const ambiguousCurio = new Set<number>();
  let curioPriced = 0;

  const record = (card: CatalogCard, edition: CardEdition, outcome: MatchOutcome) => {
    counts[outcome] += 1;
    const perPrefix = (byPrefix[edition.set.prefix] ??= {});
    perPrefix[outcome] = (perPrefix[outcome] ?? 0) + 1;
    if (outcome !== 'matched' && outcome !== 'no-price') {
      unmatched[edition.id] = outcome;
      unmatchedList.push({
        editionId: edition.id,
        cardName: card.name,
        prefix: edition.set.prefix,
        collectorNumber: edition.collectorNumber,
        reason: outcome,
      });
    }
  };

  for (const card of input.cards) {
    const wantedName = normalizeTcgName(card.name);
    // Quantas edições da carta existem em cada set+número (PR e CPR de uma promo).
    const siblings = new Map<string, number>();
    for (const edition of card.editions) {
      const key = `${edition.set.prefix}|${normalizeCollectorNumber(edition.collectorNumber)}`;
      siblings.set(key, (siblings.get(key) ?? 0) + 1);
    }

    for (const edition of card.editions) {
      totalEditions += 1;
      const prefix = edition.set.prefix;
      prefixOf.set(edition.id, prefix);
      const groups = Object.hasOwn(setMap, prefix) ? setMap[prefix] : undefined;
      if (!groups) {
        unmappedPrefixes.add(prefix);
        record(card, edition, 'unmapped-set');
        continue;
      }
      if (groups.length === 0) {
        record(card, edition, 'no-tcgplayer-set');
        continue;
      }
      for (const group of groups) usedGroups.add(group);

      const number = normalizeCollectorNumber(edition.collectorNumber);
      const byNumber = groups.flatMap((group) => byGroup.get(group)?.get(number) ?? []);
      if (byNumber.length === 0) {
        record(card, edition, 'no-number-match');
        continue;
      }

      let candidates = byNumber.filter((p) => productNameMatches(p, wantedName));
      if (candidates.length === 0) {
        record(card, edition, 'name-mismatch');
        continue;
      }

      const hasSiblings = (siblings.get(`${prefix}|${number}`) ?? 0) > 1;
      if (candidates.length > 1 || hasSiblings) {
        const label = rarityLabels.get(edition.rarity);
        const wanted = label ? (GA_TO_TCG_RARITY[label] ?? label) : null;
        candidates = candidates.filter((p) => wanted !== null && productRarity(p) === wanted);
      }
      if (candidates.length > 1) {
        const tagged = candidates.filter((p) => nameTags(p.name).some(isFirstEditionTag));
        if (isFirstEditionPrefix(prefix)) {
          if (tagged.length > 0) candidates = tagged;
        } else if (tagged.length < candidates.length) {
          candidates = candidates.filter((p) => !tagged.includes(p));
        }
      }
      if (candidates.length > 1) {
        const plain = candidates.filter((p) =>
          nameTags(p.name).every((tag) => isNeutralTag(tag) || isFirstEditionTag(tag)),
        );
        if (plain.length > 0) candidates = plain;
      }
      const [product] = candidates;
      if (!product || candidates.length > 1) {
        record(card, edition, 'ambiguous');
        continue;
      }

      let normal: PriceRow | null = null;
      let foil: PriceRow | null = null;
      for (const price of pricesByProduct.get(product.productId) ?? []) {
        if (price.subTypeName === 'Normal') normal = priceRow(price);
        else if (price.subTypeName === 'Foil') foil = priceRow(price);
      }
      // Curio Foil: mesmo grupo, número, nome e raridade da impressão comum escolhida.
      let curio: CurioPrice | null = null;
      if (!isCurioProduct(product)) {
        const variants = (byGroup.get(product.groupId)?.get(number) ?? []).filter(
          (p) =>
            isCurioProduct(p) &&
            productNameMatches(p, wantedName) &&
            productRarity(p) === productRarity(product),
        );
        if (variants.length > 1) {
          for (const p of variants) ambiguousCurio.add(p.productId);
        } else if (variants[0]) {
          const row = curioRow(pricesByProduct.get(variants[0].productId) ?? []);
          curio = {
            productId: variants[0].productId,
            productName: variants[0].name,
            ...(row ? { row } : {}),
          };
          attachedCurio.add(variants[0].productId);
          if (row) curioPriced += 1;
        }
      }
      editions[edition.id] = {
        productId: product.productId,
        productName: product.name,
        groupId: product.groupId,
        ...(normal ? { normal } : {}),
        ...(foil ? { foil } : {}),
        ...(curio ? { curio } : {}),
      };
      const users = productUsers.get(product.productId);
      if (users) users.push(edition.id);
      else productUsers.set(product.productId, [edition.id]);
      record(card, edition, normal || foil ? 'matched' : 'no-price');
    }
  }

  // Impressão compartilhada: o mesmo produto atende uma edição ` 1st` e outra.
  for (const users of productUsers.values()) {
    if (users.length < 2) continue;
    const prefixes = users.map((id) => prefixOf.get(id) ?? '');
    if (!prefixes.some(isFirstEditionPrefix)) continue;
    for (const id of users) {
      const price = editions[id];
      if (price) editions[id] = { ...price, note: 'shared-printing' };
    }
  }

  const unusedGroups = (input.groups ?? [])
    .filter((group) => !usedGroups.has(group.groupId))
    .sort((a, b) => a.groupId - b.groupId);

  // Curios de grupos usados que não foram ligados a nenhuma edição (relatório).
  const unattachedCurio: UnattachedCurio[] = input.products
    .filter(
      (p) => isCurioProduct(p) && usedGroups.has(p.groupId) && !attachedCurio.has(p.productId),
    )
    .map((p) => ({
      productId: p.productId,
      groupId: p.groupId,
      name: p.name,
      number: p.number,
      reason: ambiguousCurio.has(p.productId) ? ('ambiguous' as const) : ('no-edition' as const),
    }));

  return {
    editions,
    unmatched,
    report: {
      totalEditions,
      curio: {
        attached: attachedCurio.size,
        priced: curioPriced,
        unattached: unattachedCurio,
      },
      counts,
      byPrefix,
      unmappedPrefixes: [...unmappedPrefixes].sort(),
      inferredSets: inferred,
      unusedGroups,
      unmatched: unmatchedList,
    },
  };
}
