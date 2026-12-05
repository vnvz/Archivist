import type { DeckRuleset } from '../catalog/types';
import type { Deck } from '../domain/deck';
import { ZONES, type ZoneId } from '../domain/zones';
import { DEFAULT_LOCALE, type Locale } from '../i18n';
import { INTERCHANGE_MESSAGES } from './messages';
import type { CardLookup, ExportResult, ExportWarning } from './types';

/**
 * Exportação no formato de texto do Omnidex (o mesmo que o importador lê):
 * uma seção `# {nome da zona}` por zona, com os nomes oficiais de
 * `ruleset.metadata.decks`, e uma linha `quantidade nome` por carta.
 * Formato confirmado no validador oficial e pelo usuário na importação do
 * Omnidex (docs/IMPORT-EXPORT.md §2).
 */

/** Zonas do app: o Omnidex ignora essas seções (verificado no validador oficial). */
const APP_ZONES: readonly ZoneId[] = ['tokens', 'maybeboard'];

/** Ordem das seções: a do ruleset do formato, depois as zonas do app. */
export function omnidexExportZones(deck: Deck, ruleset: DeckRuleset | null): readonly ZoneId[] {
  const official: ZoneId[] = ruleset
    ? (Object.keys(ruleset.metadata.decks).filter((z) => z in ZONES) as ZoneId[])
    : ['material', 'main', 'pantheon', 'sideboard', 'song'];
  // Zonas com cartas fora do ruleset (ex.: Sideboard num deck Pantheon) não somem em silêncio.
  const extra = (['material', 'main', 'pantheon', 'sideboard', 'song'] as const).filter(
    (z) => !official.includes(z) && deck.zones[z].length > 0,
  );
  return [...official, ...extra, ...APP_ZONES];
}

/** Zonas marcadas por padrão: as oficiais do formato (nunca Tokens nem Maybeboard). */
export function omnidexDefaultZones(deck: Deck, ruleset: DeckRuleset | null): readonly ZoneId[] {
  return omnidexExportZones(deck, ruleset).filter((z) => !APP_ZONES.includes(z));
}

function sectionTitle(zone: ZoneId, ruleset: DeckRuleset | null): string {
  return ruleset?.metadata.decks[zone]?.name ?? ZONES[zone].label;
}

export interface OmnidexExportInput {
  readonly deck: Deck;
  readonly lookup: CardLookup;
  readonly ruleset: DeckRuleset | null;
  /** Zonas a incluir, na ordem de `omnidexExportZones`. */
  readonly zones: readonly ZoneId[];
  /** Idioma dos avisos (padrão: inglês). A saída é sempre a do formato. */
  readonly locale?: Locale;
}

export function exportOmnidexText({
  deck,
  lookup,
  ruleset,
  zones,
  locale = DEFAULT_LOCALE,
}: OmnidexExportInput): ExportResult<string> {
  const t = INTERCHANGE_MESSAGES[locale];
  const warnings: ExportWarning[] = [];
  const sections: string[] = [];
  const collator = new Intl.Collator('en', { sensitivity: 'base' });
  const ambiguous = new Set<string>();
  const missing = new Set<string>();

  for (const zone of omnidexExportZones(deck, ruleset).filter((z) => zones.includes(z))) {
    const lines = deck.zones[zone]
      .map((entry) => {
        const card = lookup.getById(entry.cardId);
        const name = card?.name ?? entry.nameSnapshot;
        if (!card) missing.add(name);
        else if (lookup.findByName(name).length > 1) ambiguous.add(name);
        return { name, quantity: entry.quantity };
      })
      .sort((a, b) => collator.compare(a.name, b.name))
      .map(({ name, quantity }) => `${quantity} ${name}`);
    if (lines.length === 0) continue;
    sections.push([`# ${sectionTitle(zone, ruleset)}`, ...lines].join('\n'));
    if (APP_ZONES.includes(zone)) {
      warnings.push({
        code: 'zone-not-supported',
        zone,
        message: t.appZoneIgnored(ZONES[zone].label),
      });
    }
  }

  if (missing.size > 0) {
    warnings.push({
      code: 'card-not-in-catalog',
      message: t.exportedBySavedName([...missing]),
    });
  }
  if (ambiguous.size > 0) {
    warnings.push({
      code: 'ambiguous-name',
      message: t.ambiguousExport([...ambiguous]),
    });
  }
  return { output: sections.length > 0 ? `${sections.join('\n\n')}\n` : '', warnings };
}
