import {
  getDefaultEdition,
  type CardEdition,
  type CardId,
  type CardSet,
  type CatalogCard,
} from './card';
import type { WantEntry, Wantlist } from './wantlist';

/**
 * Filtro de coleção da wantlist: "o que desta lista dá para atender com cartas
 * da coleção X" (ex.: quem abriu boosters de DTR). Só exibição/exportação: nada
 * é gravado na wantlist. Ver docs/IMPORT-EXPORT.md.
 *
 * Coleção = `set` oficial de uma edição. A comparação usa sempre `set.id`
 * (identificador estável da API); `prefix` e `name` servem só para exibição.
 * Promos, kits, 1st Edition, Alter e afins são coleções próprias na API, com
 * `id` e prefixo próprios (verificado no snapshot de 2026-11-18).
 */

/**
 * A entrada é atendida pela coleção `setId`?
 * 1. Versão específica (`editionId` definido): só se essa versão for da coleção.
 * 2. Qualquer versão: se a carta tiver ao menos uma edição na coleção.
 * 3. Carta fora do catálogo, ou versão que o catálogo não tem mais: não.
 */
export function wantMatchesSet(
  entry: WantEntry,
  card: CatalogCard | null | undefined,
  setId: string,
): boolean {
  if (!card) return false;
  if (entry.editionId !== null) {
    return card.editions.find((e) => e.id === entry.editionId)?.set.id === setId;
  }
  return card.editions.some((e) => e.set.id === setId);
}

/** Parte numérica inicial do número de colecionador (`044A` → 44); sem número, vai por último. */
const collectorValue = (collectorNumber: string): number => {
  const value = Number.parseInt(collectorNumber, 10);
  return Number.isNaN(value) ? Number.POSITIVE_INFINITY : value;
};

/** Comparação por unidades de código: igual em qualquer idioma do navegador. */
const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Edição da carta usada para representá-la na coleção `setId` (arte e
 * raridade): a edição padrão, se for dessa coleção; senão, a de menor número
 * de colecionador (parte numérica), depois o número completo (`048A` antes de
 * `048B`) e, em empate total, o `id` da edição. `null` se a carta não tem
 * edição na coleção.
 */
export function editionInSet(card: CatalogCard, setId: string): CardEdition | null {
  const inSet = card.editions.filter((e) => e.set.id === setId);
  if (inSet.length === 0) return null;
  const preferred = getDefaultEdition(card);
  if (preferred && preferred.set.id === setId) return preferred;
  const sorted = [...inSet].sort(
    (a, b) =>
      collectorValue(a.collectorNumber) - collectorValue(b.collectorNumber) ||
      byCodeUnits(a.collectorNumber, b.collectorNumber) ||
      byCodeUnits(a.id, b.id),
  );
  return sorted[0] ?? null;
}

/**
 * Edição exibida para uma entrada (arte e raridade), com ou sem filtro:
 * - versão específica: essa edição (sem filtro, se o catálogo não a tiver
 *   mais, a edição padrão — como as estatísticas do deck);
 * - qualquer versão: com filtro, `editionInSet`; sem filtro, a edição padrão.
 */
export function wantDisplayEdition(
  entry: WantEntry,
  card: CatalogCard | null | undefined,
  setId: string | null,
): CardEdition | null {
  if (!card) return null;
  if (entry.editionId !== null) {
    const pinned = card.editions.find((e) => e.id === entry.editionId) ?? null;
    if (setId !== null) return pinned?.set.id === setId ? pinned : null;
    return pinned ?? getDefaultEdition(card);
  }
  return setId === null ? getDefaultEdition(card) : editionInSet(card, setId);
}

/**
 * Coleções que atendem ao menos uma carta da wantlist, da mais recente para a
 * mais antiga (`releaseDate` da API); empate pelo nome e pelo `id`; sem data,
 * por último. Datas não são inventadas nem corrigidas: a API informa
 * `1970-01-01` em algumas coleções (ex.: P26, SP4), que por isso ficam no fim.
 */
export function wantlistSets(
  wantlist: Wantlist,
  getCard: (cardId: CardId) => CatalogCard | undefined,
): readonly CardSet[] {
  const sets = new Map<string, CardSet>();
  for (const entry of wantlist.entries) {
    const card = getCard(entry.cardId);
    if (!card) continue;
    const editions =
      entry.editionId === null
        ? card.editions
        : card.editions.filter((e) => e.id === entry.editionId);
    for (const { set } of editions) if (!sets.has(set.id)) sets.set(set.id, set);
  }
  return [...sets.values()].sort(
    (a, b) =>
      Number(a.releaseDate === null) - Number(b.releaseDate === null) ||
      byCodeUnits(b.releaseDate ?? '', a.releaseDate ?? '') ||
      a.name.localeCompare(b.name, 'en') ||
      byCodeUnits(a.id, b.id),
  );
}
