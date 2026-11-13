import { FALLBACK_FORMATS, type FormatId } from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';

export interface FormatOption {
  readonly value: FormatId;
  readonly label: string;
}

/**
 * Formatos disponíveis para decks: os que têm ruleset oficial no catálogo,
 * com rótulos de `/option/search`. Sem catálogo, usa a lista decidida no
 * ROADMAP (`FALLBACK_FORMATS`) com os identificadores como rótulo.
 */
export function useFormatOptions(): {
  readonly options: readonly FormatOption[];
  readonly labelOf: (format: FormatId) => string;
} {
  const { snapshot, data } = useCatalogContext();
  const labels = new Map(data?.facets.formats.map((f) => [f.value, f.label]) ?? []);
  const labelOf = (format: FormatId) => labels.get(format) ?? format;
  const ids = snapshot ? Object.keys(snapshot.rulesets) : FALLBACK_FORMATS;
  return { options: ids.map((value) => ({ value, label: labelOf(value) })), labelOf };
}
