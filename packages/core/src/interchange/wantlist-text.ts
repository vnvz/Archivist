import type { DeckRuleset } from '../catalog/types';
import type { CardEdition, CardId, CardSet, CatalogCard } from '../domain/card';
import type { DeckEntry } from '../domain/deck';
import { compareWants, editionShortLabel, type WantEntry, type Wantlist } from '../domain/wantlist';
import { wantDisplayEdition, wantMatchesSet } from '../domain/wantlist-sets';
import { ZONES } from '../domain/zones';
import type { Locale } from '../i18n';
import { groupWantSections } from '../rules/want-sections';

/**
 * Wantlist em texto simples, para colar em grupos e fóruns. Formato próprio do
 * app (não há um padrão da comunidade para wantlists), documentado em
 * docs/IMPORT-EXPORT.md:
 *
 *   <nome da wantlist>
 *
 *   # Material Deck
 *   1 Silvie, Wilds Whisperer [DOA Alter #198]
 *
 *   # Main Deck
 *   2 Slime Eruption
 *   1 Lost in Thought (Foil)
 *
 * As seções (F04) seguem `groupWantSections` (mesma regra do deckbuilder);
 * seção vazia não aparece. Sem o ruleset (catálogo não carregado), a lista
 * sai sem seções, como antes. Cartas que não puderam ser classificadas vão
 * para o Main Deck (o aviso fica na interface).
 *
 * `[…]` = versão específica (coleção e número de colecionador); `(…)` =
 * observação. Sem colchetes, qualquer versão serve.
 *
 * Com o filtro de coleção (`domain/wantlist-sets.ts`), só entram as cartas que
 * a coleção atende e o cabeçalho vira `<nome> · <prefixo>`; as linhas não
 * mudam (`[…]` continua sendo a versão fixada pelo usuário).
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
  /**
   * Edição exibida (arte e raridade), resolvida por `wantDisplayEdition`: com
   * filtro de coleção, uma edição dessa coleção. Só exibição, nunca gravada.
   */
  readonly displayEdition: CardEdition | null;
}

/**
 * Entradas com nome e versão resolvidos, na ordem de exibição (`compareWants`).
 * Com `set`, só as entradas que a coleção atende (`wantMatchesSet`).
 */
export function wantLines(
  wantlist: Wantlist,
  getCard: (cardId: CardId) => CatalogCard | undefined,
  locale: Locale,
  set: CardSet | null = null,
): readonly WantLine[] {
  const setId = set?.id ?? null;
  return wantlist.entries
    .map((entry) => ({ entry, card: getCard(entry.cardId) ?? null }))
    .filter(({ entry, card }) => setId === null || wantMatchesSet(entry, card, setId))
    .map(({ entry, card }) => {
      const versionLabel =
        entry.editionId === null
          ? null
          : ((card && editionShortLabel(card, entry.editionId)) ?? UNKNOWN_VERSION[locale]);
      return {
        entry,
        card,
        name: card?.name ?? entry.nameSnapshot,
        versionLabel,
        displayEdition: wantDisplayEdition(entry, card, setId),
      };
    })
    .sort(compareWants);
}

/**
 * Entradas derivadas, só para as estatísticas (`zoneStats`): a edição de cada
 * uma é a exibida, para a raridade bater com a arte. Nada disso é gravado.
 */
export function wantDisplayEntries(lines: readonly WantLine[]): readonly DeckEntry[] {
  return lines.map(({ entry, displayEdition }) => ({
    cardId: entry.cardId,
    quantity: entry.quantity,
    nameSnapshot: entry.nameSnapshot,
    editionId: displayEdition?.id ?? entry.editionId,
  }));
}

/** Total de cópias das linhas (com filtro, só as filtradas). */
export function countWantLines(lines: readonly WantLine[]): number {
  return lines.reduce((sum, line) => sum + line.entry.quantity, 0);
}

export function exportWantlistText(
  wantlist: Wantlist,
  getCard: (cardId: CardId) => CatalogCard | undefined,
  locale: Locale,
  set: CardSet | null = null,
  ruleset: DeckRuleset | null = null,
): string {
  const lines = wantLines(wantlist, getCard, locale, set);
  if (lines.length === 0) return '';
  const text = ({ entry, name, versionLabel }: WantLine) =>
    `${entry.quantity} ${name}` +
    (versionLabel ? ` [${versionLabel}]` : '') +
    (entry.note ? ` (${entry.note})` : '');
  const title = set ? `${wantlist.name} · ${set.prefix}` : wantlist.name;
  const body = ruleset
    ? groupWantSections(lines, ruleset)
        .filter((group) => group.lines.length > 0)
        .map((group) => [`# ${ZONES[group.section].label}`, ...group.lines.map(text)].join('\n'))
        .join('\n\n')
    : lines.map(text).join('\n');
  return `${title}\n\n${body}\n`;
}
