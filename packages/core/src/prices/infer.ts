import type { CatalogCard } from '../domain/card';
import type { TcgProduct } from './types';

/**
 * Inferência de sets novos (docs/PRICES.md §3.1). Quando o GA lança um set
 * que ainda não está na tabela (`set-map.ts`), o build tenta descobrir o
 * grupo do TCGplayer sozinho, com o mesmo critério do casamento (número de
 * colecionador e nome). A tabela continua mandando: só prefixos ausentes dela
 * são inferidos. Na dúvida, não infere (o set fica sem preço, como antes).
 *
 * - `XYZ 1st` com o set base `XYZ` mapeado (na tabela ou inferido): os mesmos
 *   grupos, se pelo menos metade das edições casar neles. É o padrão de todas
 *   as linhas 1st da tabela.
 * - Outro prefixo: um grupo que **nenhum set da tabela usa**, em que pelo menos
 *   metade das edições (e no mínimo `MIN_MATCHED`) casa por número e nome, e
 *   que seja o único nessa condição. Grupos já usados nunca são adotados: no
 *   grupo das promos, por exemplo, as mesmas cartas aparecem com os mesmos
 *   números em outra impressão (simulação de 2026-11-24: GSC cairia ali).
 *
 * Simulação com a tabela de 2026-11-23 (tirando cada set e inferindo de
 * novo): nenhum grupo errado; promos anuais (`P27`), Event Packs e sets em
 * grupos compartilhados continuam precisando de uma linha na tabela.
 */

export type SetGroupMap = Readonly<Record<string, readonly number[]>>;

export interface InferredSet {
  readonly prefix: string;
  readonly groupIds: readonly number[];
  /** Edições do set que casaram por número e nome nos grupos inferidos. */
  readonly matched: number;
  readonly total: number;
  readonly basis: 'free-group' | 'first-edition';
}

export const MIN_MATCHED = 3;
export const MIN_RATIO = 0.5;

/** `001` → `1`, `044a` → `44A`. */
export function normalizeCollectorNumber(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/^0+(?=\d)/, '');
}

/** Sem acentos, minúsculas, sem trechos entre parênteses, espaços e pontuação das pontas. */
export function normalizeTcgName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/** O produto é da carta: mesmo nome, ou a frente de uma dupla-face (`Frente // Verso`). */
export function productNameMatches(product: TcgProduct, normalizedCardName: string): boolean {
  return (
    normalizeTcgName(product.name) === normalizedCardName ||
    normalizeTcgName(product.name.split('//')[0] ?? '') === normalizedCardName
  );
}

const isFirstEditionPrefix = (prefix: string) => prefix.endsWith(' 1st');

export function inferSetMap(input: {
  readonly cards: readonly CatalogCard[];
  readonly products: readonly TcgProduct[];
  readonly setMap: SetGroupMap;
}): { readonly setMap: SetGroupMap; readonly inferred: readonly InferredSet[] } {
  const { setMap } = input;

  // Edições de cada prefixo fora da tabela: número normalizado + nome normalizado.
  const missing = new Map<string, { number: string; name: string }[]>();
  for (const card of input.cards) {
    const name = normalizeTcgName(card.name);
    for (const edition of card.editions) {
      const prefix = edition.set.prefix;
      if (Object.hasOwn(setMap, prefix)) continue;
      let list = missing.get(prefix);
      if (!list) missing.set(prefix, (list = []));
      list.push({ number: normalizeCollectorNumber(edition.collectorNumber), name });
    }
  }
  if (missing.size === 0) return { setMap, inferred: [] };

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
  const matchedIn = (editions: { number: string; name: string }[], groups: readonly number[]) =>
    editions.filter((e) =>
      groups.some((g) =>
        byGroup
          .get(g)
          ?.get(e.number)
          ?.some((p) => productNameMatches(p, e.name)),
      ),
    ).length;

  const used = new Set(Object.values(setMap).flat());
  const freeGroups = [...byGroup.keys()].filter((g) => !used.has(g)).sort((a, b) => a - b);
  const result: Record<string, readonly number[]> = { ...setMap };
  const inferred: InferredSet[] = [];
  const prefixes = [...missing.keys()].sort();

  // Primeiro os sets que não são 1ª edição (a 1ª edição herda os grupos do base).
  for (const prefix of prefixes.filter((p) => !isFirstEditionPrefix(p))) {
    const editions = missing.get(prefix) ?? [];
    const candidates = freeGroups
      .map((groupId) => ({ groupId, matched: matchedIn(editions, [groupId]) }))
      .filter((c) => c.matched >= MIN_MATCHED && c.matched / editions.length >= MIN_RATIO);
    const [only] = candidates;
    if (!only || candidates.length > 1) continue;
    result[prefix] = [only.groupId];
    inferred.push({
      prefix,
      groupIds: [only.groupId],
      matched: only.matched,
      total: editions.length,
      basis: 'free-group',
    });
  }

  for (const prefix of prefixes.filter(isFirstEditionPrefix)) {
    const base = prefix.slice(0, -' 1st'.length);
    const groups = Object.hasOwn(result, base) ? result[base] : undefined;
    if (!groups || groups.length === 0) continue;
    const editions = missing.get(prefix) ?? [];
    const matched = matchedIn(editions, groups);
    if (matched / editions.length < MIN_RATIO) continue;
    result[prefix] = groups;
    inferred.push({
      prefix,
      groupIds: groups,
      matched,
      total: editions.length,
      basis: 'first-edition',
    });
  }

  return { setMap: result, inferred };
}
