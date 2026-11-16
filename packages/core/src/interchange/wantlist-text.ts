import type { CardId, CatalogCard } from '../domain/card';
import { compareWants, editionShortLabel, type WantEntry, type Wantlist } from '../domain/wantlist';
import type { Locale } from '../i18n';

/**
 * Wantlist em texto simples, para colar em grupos e fóruns. Formato próprio do
 * app (não há um padrão da comunidade para wantlists), documentado em
 * docs/IMPORT-EXPORT.md:
 *
 *   <nome da wantlist>
 *
 *   2 Slime Eruption
 *   1 Silvie, Wilds Whisperer [DOA Alter #198]
 *   1 Lost in Thought (Foil)
 *
 * `[…]` = versão específica (coleção e número de colecionador); `(…)` =
 * observação. Sem colchetes, qualquer versão serve.
 */

const UNKNOWN_VERSION: Record<Locale, string> = {
  en: 'version not in catalog',
  'pt-BR': 'versão fora do catálogo',
};

/** Linha pronta para exibição de uma entrada (nome, versão e observação). */
export interface WantLine {
  readonly entry: WantEntry;
  readonly card: CatalogCard | null;
  readonly name: string;
  /** Rótulo da versão pedida; `null` = qualquer versão. */
  readonly versionLabel: string | null;
}

/** Entradas com nome e versão resolvidos, na ordem de exibição (`compareWants`). */
export function wantLines(
  wantlist: Wantlist,
  getCard: (cardId: CardId) => CatalogCard | undefined,
  locale: Locale,
): readonly WantLine[] {
  return wantlist.entries
    .map((entry) => {
      const card = getCard(entry.cardId) ?? null;
      const versionLabel =
        entry.editionId === null
          ? null
          : ((card && editionShortLabel(card, entry.editionId)) ?? UNKNOWN_VERSION[locale]);
      return { entry, card, name: card?.name ?? entry.nameSnapshot, versionLabel };
    })
    .sort(compareWants);
}

export function exportWantlistText(
  wantlist: Wantlist,
  getCard: (cardId: CardId) => CatalogCard | undefined,
  locale: Locale,
): string {
  const lines = wantLines(wantlist, getCard, locale).map(
    ({ entry, name, versionLabel }) =>
      `${entry.quantity} ${name}` +
      (versionLabel ? ` [${versionLabel}]` : '') +
      (entry.note ? ` (${entry.note})` : ''),
  );
  return lines.length === 0 ? '' : `${wantlist.name}\n\n${lines.join('\n')}\n`;
}
