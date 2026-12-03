import type { BinderCondition, BinderEntry, BinderFinish, Binder } from './binder';
import { BINDER_CONDITIONS, BINDER_FINISHES } from './binder';
import type { CardEdition, CardId, CatalogCard } from './card';

/**
 * Linhas de exibição de um binder (spec 12 §6): cada entrada com a carta e a edição do
 * catálogo, e o filtro/ordenação do conteúdo do binder. Puro; nada disso é gravado.
 */
export interface BinderLine {
  readonly entry: BinderEntry;
  /** `null`: carta fora do catálogo carregado (mostra o nome salvo). */
  readonly card: CatalogCard | null;
  /** `null`: edição que não está no catálogo atual (o rótulo vem do id). */
  readonly edition: CardEdition | null;
  readonly name: string;
}

export function binderLines(
  binder: Pick<Binder, 'entries'>,
  getCard: (cardId: CardId) => CatalogCard | undefined,
): readonly BinderLine[] {
  return binder.entries.map((entry) => {
    const card = getCard(entry.cardId) ?? null;
    return {
      entry,
      card,
      edition: card?.editions.find((e) => e.id === entry.editionId) ?? null,
      name: card?.name ?? entry.nameSnapshot,
    };
  });
}

export type BinderSortKey = 'name' | 'set' | 'rarity' | 'cost' | 'quantity';
export const BINDER_SORT_KEYS: readonly BinderSortKey[] = [
  'name',
  'set',
  'rarity',
  'cost',
  'quantity',
];

export interface BinderFilter {
  /** Trecho do nome (sem acentos nem maiúsculas). */
  readonly text: string;
  /** Prefixo do set da edição (`HVN`, `ALC 1st`…); `null` = todos. */
  readonly set: string | null;
  readonly finish: BinderFinish | null;
  readonly condition: BinderCondition | null;
}

export const EMPTY_BINDER_FILTER: BinderFilter = {
  text: '',
  set: null,
  finish: null,
  condition: null,
};

export const isBinderFilterActive = (filter: BinderFilter): boolean =>
  filter.text.trim() !== '' ||
  filter.set !== null ||
  filter.finish !== null ||
  filter.condition !== null;

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** Prefixo do set de uma linha (`null` se a edição não está no catálogo). */
export const binderLineSet = (line: BinderLine): string | null => line.edition?.set.prefix ?? null;

export function filterBinderLines(
  lines: readonly BinderLine[],
  filter: BinderFilter,
): readonly BinderLine[] {
  if (!isBinderFilterActive(filter)) return lines;
  const text = fold(filter.text);
  return lines.filter(
    (line) =>
      (text === '' || fold(line.name).includes(text)) &&
      (filter.set === null || binderLineSet(line) === filter.set) &&
      (filter.finish === null || line.entry.finish === filter.finish) &&
      (filter.condition === null || line.entry.condition === filter.condition),
  );
}

/** Sets presentes no binder (para o filtro), na ordem do rótulo. */
export function binderSets(lines: readonly BinderLine[]): readonly string[] {
  const sets = new Set<string>();
  for (const line of lines) {
    const set = binderLineSet(line);
    if (set) sets.add(set);
  }
  return [...sets].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

const byName = (a: BinderLine, b: BinderLine) => a.name.localeCompare(b.name, 'en');
const numberOf = (line: BinderLine) => line.edition?.collectorNumber ?? '';
/** Custo numérico; `X` e sem custo ficam de fora (ordenados no fim). */
const costOf = (line: BinderLine) => {
  const value = line.card?.cost?.value;
  return typeof value === 'number' ? value : null;
};
/** Desempate estável: nome, set/número, acabamento e condição na ordem das listas. */
function tieBreak(a: BinderLine, b: BinderLine): number {
  return (
    byName(a, b) ||
    (binderLineSet(a) ?? '').localeCompare(binderLineSet(b) ?? '', 'en', { numeric: true }) ||
    numberOf(a).localeCompare(numberOf(b), 'en', { numeric: true }) ||
    BINDER_FINISHES.indexOf(a.entry.finish) - BINDER_FINISHES.indexOf(b.entry.finish) ||
    BINDER_CONDITIONS.indexOf(a.entry.condition) - BINDER_CONDITIONS.indexOf(b.entry.condition)
  );
}

/** Nulos (custo X, carta fora do catálogo) sempre no fim. */
function compareNullable(a: number | null, b: number | null, direction: 1 | -1): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * direction;
}

/** Ordena as linhas; `name` e `set` crescentes, `rarity` e `quantity` decrescentes. */
export function sortBinderLines(
  lines: readonly BinderLine[],
  key: BinderSortKey,
): readonly BinderLine[] {
  const compare = (a: BinderLine, b: BinderLine): number => {
    switch (key) {
      case 'name':
        return 0;
      case 'set':
        return (
          (binderLineSet(a) ?? '￿').localeCompare(binderLineSet(b) ?? '￿', 'en', {
            numeric: true,
          }) || numberOf(a).localeCompare(numberOf(b), 'en', { numeric: true })
        );
      case 'rarity':
        return compareNullable(a.edition?.rarity ?? null, b.edition?.rarity ?? null, -1);
      case 'cost':
        return compareNullable(costOf(a), costOf(b), 1);
      case 'quantity':
        return b.entry.quantity - a.entry.quantity;
    }
  };
  return [...lines].sort((a, b) => compare(a, b) || tieBreak(a, b));
}
