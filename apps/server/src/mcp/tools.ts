import {
  COST_BUCKETS,
  EMPTY_QUERY,
  ZONES,
  buildClaudePack,
  buildImportedDeck,
  featuredChampion,
  normalizeText,
  omnidexSections,
  parseOmnidexText,
  searchCatalogTolerant,
  suggestedImportFormat,
  validateDeck,
  zonesMissingInFormat,
  type CardQuery,
  type CatalogCard,
  type CostBucket,
  type Deck,
  type TournamentExportLabels,
  type ZoneId,
} from '../../../../packages/core/src/index';
import type { CatalogData, RecordKind, UserRecords } from './data';
import {
  ToolInputError,
  optionalBoolean,
  optionalInteger,
  optionalString,
  optionalStringList,
  requiredString,
  type McpTool,
} from './protocol';

/**
 * Ferramentas do conector (`docs/MCP.md` §5). Todas só leem: nenhuma grava, altera ou apaga
 * dados da conta. Os textos saem em inglês (nomes oficiais das cartas) e reaproveitam o
 * `core`: busca do catálogo, validação, estatísticas, exportador Omnidex e pacote de metagame.
 */

export interface ToolContext {
  readonly catalog: () => Promise<CatalogData>;
  readonly records: (kinds: readonly RecordKind[]) => Promise<UserRecords>;
  readonly siteVersion: string;
  readonly now: () => Date;
}

const LOCALE = 'en' as const;

/** Rótulos do log de torneios (os mesmos de `apps/web/src/i18n/en.ts`, exportação CSV). */
const TOURNAMENT_LABELS = (formatLabel: (format: string) => string): TournamentExportLabels => ({
  headers: {
    tournament: 'Tournament',
    date: 'Date',
    format: 'Format',
    deck: 'Deck used',
    round: 'Round',
    stage: 'Stage',
    result: 'Result',
    matchType: 'Type',
    games: 'Score',
    firstGame: 'Started game 1',
    decidedBy: 'Decided by',
    opponentChampion: 'Opponent Champion',
    opponentDeck: 'Opponent deck',
    opponentName: 'Opponent',
    comment: 'Comment',
    list: 'List',
    listCode: 'List code',
  },
  round: (n) => `Round ${n}`,
  stage: { swiss: 'Normal', playoff: 'Playoff' },
  result: { win: 'win', loss: 'loss', draw: 'draw', bye: 'bye', noShow: 'no show' },
  matchType: { bo1: 'Bo1', bo3: 'Bo3' },
  started: { me: 'me', opponent: 'opponent' },
  decidedBy: { random: 'die roll', standing: 'standing' },
  list: { decklist: 'decklist', photo: 'photo' },
  format: formatLabel,
  record: (w, l, d, byes, noShows = 0) => {
    const extra = [
      byes ? `${byes} ${byes === 1 ? 'bye' : 'byes'}` : '',
      noShows ? `${noShows} no-show${noShows === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    return `${w}-${l}-${d}${extra.length ? `, with ${extra.join(' and ')}` : ''}`;
  },
  placement: (value) => value,
});

export const SERVER_INSTRUCTIONS = [
  'Archivist is a deckbuilder for the Grand Archive TCG. These tools read the official card',
  'catalog and the signed-in player’s own saved decks, wantlists, binders and tournament log.',
  'All tools are read-only: they never change the player’s data.',
  'Use official English card names. Check card text with get_card instead of relying on memory.',
  'Before suggesting a list, check it with validate_decklist.',
  'To give the player a deck, write the complete list in the Omnidex text format inside a code',
  'block: sections "# Material Deck", "# Main Deck" and "# Sideboard", one line per card as',
  '"<quantity> <exact card name>" (no "x"). The player pastes it in Archivist under',
  'Decks → Import decklist.',
  'Decks only appear here after they sync to the player’s account (signed in on the site).',
].join(' ');

// ---------------------------------------------------------------------------
// Texto das cartas
// ---------------------------------------------------------------------------

function costText(card: CatalogCard): string | null {
  if (!card.cost) return null;
  return `cost ${card.cost.value} ${card.cost.kind}`;
}

function cardLine(card: CatalogCard, data: CatalogData): string {
  const typeLine = [
    card.types.map((t) => data.labels('type', t)).join(' '),
    card.subtypes.length > 0
      ? `— ${card.subtypes.map((s) => data.labels('subtype', s)).join(' ')}`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const parts = [
    typeLine,
    card.elements.map((e) => data.labels('element', e)).join('/'),
    card.classes.length > 0 ? card.classes.map((c) => data.labels('class', c)).join('/') : '',
    costText(card),
    card.level !== null ? `level ${card.level}` : '',
    card.power !== null ? `power ${card.power}` : '',
    card.life !== null ? `life ${card.life}` : '',
    card.durability !== null ? `durability ${card.durability}` : '',
    card.speed ? card.speed : '',
  ].filter(Boolean);
  return `${card.name} — ${parts.join(' · ')}`;
}

function legalityText(card: CatalogCard, data: CatalogData): string | null {
  if (!card.legality) return null;
  const parts = Object.entries(card.legality).map(([format, { limit }]) =>
    limit === 0
      ? `${data.formatLabel(format)}: banned`
      : `${data.formatLabel(format)}: max ${limit}`,
  );
  return parts.length > 0 ? parts.join(' · ') : null;
}

function cardDetail(card: CatalogCard, data: CatalogData): string {
  const lines = [`## ${card.name}`, cardLine(card, data)];
  if (card.effectText) lines.push('', card.effectText);
  if (card.flavor) lines.push('', `Flavor: ${card.flavor}`);
  const legality = legalityText(card, data);
  lines.push('', `Limits: ${legality ?? 'no format restriction recorded'}`);
  const printings = card.editions.map((edition) => {
    const rarity = data.labels('rarity', String(edition.rarity));
    return `${edition.set.prefix} ${edition.collectorNumber} (${edition.set.name}, ${rarity})`;
  });
  if (printings.length > 0) lines.push(`Printings: ${printings.join('; ')}`);
  if (card.rulings.length > 0) {
    lines.push('', 'Rulings:');
    for (const ruling of card.rulings) {
      const head = [ruling.dateAdded?.slice(0, 10), ruling.title].filter(Boolean).join(' — ');
      lines.push(`- ${head ? `${head}: ` : ''}${ruling.description}`);
    }
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Filtros da busca
// ---------------------------------------------------------------------------

/** Aceita o valor oficial (`ALLY`) ou o rótulo (`Ally`), sem diferenciar maiúsculas. */
function optionValues(
  data: CatalogData,
  group: string,
  key: string,
  values: readonly string[],
): string[] {
  const options = data.snapshot.options[group] ?? [];
  return values.map((value) => {
    const wanted = normalizeText(value);
    const option = options.find(
      (o) => normalizeText(o.value) === wanted || normalizeText(o.text) === wanted,
    );
    if (!option) {
      throw new ToolInputError(
        `Unknown ${key} "${value}". Valid values: ${options.map((o) => o.text).join(', ')}.`,
      );
    }
    return option.value;
  });
}

function formatValue(data: CatalogData, value: string | null): string | null {
  if (value === null) return null;
  const format = Object.keys(data.snapshot.rulesets).find(
    (id) =>
      normalizeText(id) === normalizeText(value) ||
      normalizeText(data.formatLabel(id)) === normalizeText(value),
  );
  if (!format) {
    throw new ToolInputError(
      `Unknown format "${value}". Valid formats: ${Object.keys(data.snapshot.rulesets)
        .map((id) => data.formatLabel(id))
        .join(', ')}.`,
    );
  }
  return format;
}

// ---------------------------------------------------------------------------
// Decks
// ---------------------------------------------------------------------------

/** Zonas oficiais na ordem da lista do Omnidex (Material primeiro). */
const OFFICIAL_ZONES: readonly ZoneId[] = ['material', 'main', 'sideboard', 'pantheon', 'song'];

function zoneCounts(deck: Deck): string {
  return OFFICIAL_ZONES.filter((zone) => deck.zones[zone].length > 0)
    .map((zone) => `${ZONES[zone].label} ${deck.zones[zone].reduce((n, e) => n + e.quantity, 0)}`)
    .join(', ');
}

function validationText(deck: Deck, data: CatalogData): string {
  const report = validateDeck(deck, {
    ruleset: data.snapshot.rulesets[deck.format] ?? null,
    getCard: (id) => data.lookup.getById(id),
    locale: LOCALE,
  });
  if (report.status === 'valid') return 'legal';
  if (report.status === 'incomplete') return 'validation incomplete';
  const errors = report.issues.filter((issue) => issue.severity === 'error').length;
  return `${errors} ${errors === 1 ? 'error' : 'errors'}`;
}

/** Deck pelo id ou pelo nome (exato; senão parte do nome, se só um casar). */
function findDeck(decks: readonly Deck[], wanted: string): Deck {
  const byId = decks.find((deck) => deck.id === wanted);
  if (byId) return byId;
  const name = normalizeText(wanted);
  const exact = decks.filter((deck) => normalizeText(deck.name) === name);
  if (exact.length === 1) return exact[0]!;
  const partial =
    exact.length > 1 ? exact : decks.filter((d) => normalizeText(d.name).includes(name));
  if (partial.length === 1) return partial[0]!;
  if (partial.length === 0) {
    throw new ToolInputError(
      `No saved deck matches "${wanted}". Use list_decks to see the decks and their ids.`,
    );
  }
  throw new ToolInputError(
    `"${wanted}" matches more than one deck: ${partial
      .slice(0, 10)
      .map((deck) => `${deck.name} (id ${deck.id})`)
      .join('; ')}. Use the id.`,
  );
}

const byRecent = (a: { updatedAt: string }, b: { updatedAt: string }) =>
  b.updatedAt.localeCompare(a.updatedAt);

const unreadableNote = (records: UserRecords) =>
  records.unreadable > 0
    ? `\n\n(${records.unreadable} saved item(s) were saved by a newer version of Archivist and are not shown.)`
    : '';

function packFor(
  data: CatalogData,
  context: ToolContext,
  input: {
    decks: readonly Deck[];
    records?: UserRecords;
    sectionsOnly: boolean;
    includeOpponentNames?: boolean;
  },
): string {
  return buildClaudePack({
    decks: input.decks,
    wantlists: input.records?.wantlists ?? [],
    tournaments: input.records?.tournaments ?? [],
    binders: input.records?.binders ?? [],
    lookup: data.lookup,
    rulesets: (format) => data.snapshot.rulesets[format] ?? null,
    formatLabel: data.formatLabel,
    tournamentLabels: TOURNAMENT_LABELS(data.formatLabel),
    options: {
      includeMaybeboard: true,
      includeDeckNotes: true,
      includeOpponentNames: input.includeOpponentNames ?? false,
    },
    meta: {
      generatedAt: context.now().toISOString(),
      siteVersion: context.siteVersion,
      catalogDate: data.snapshot.generatedAt,
    },
    locale: LOCALE,
    sectionsOnly: input.sectionsOnly,
  }).markdown.trimEnd();
}

// ---------------------------------------------------------------------------
// Ferramentas
// ---------------------------------------------------------------------------

const stringList = (description: string) => ({
  type: 'array',
  items: { type: 'string' },
  description,
});

export const TOOLS: readonly McpTool<ToolContext>[] = [
  {
    name: 'search_cards',
    title: 'Search cards',
    description:
      'Search the official Grand Archive card catalog. Combine words in the name (or in the ' +
      'card text with search_text) with filters. Returns one line per card with type, element, ' +
      'class, cost and stats, plus the card text. Use get_card for rulings, limits and printings.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to find in the card name, type or subtype.' },
        search_text: {
          type: 'boolean',
          description: 'Also match the words in the card text. Default false.',
        },
        types: stringList('Card types, e.g. "Ally", "Action", "Champion", "Regalia".'),
        elements: stringList('Elements, e.g. "Fire", "Water", "Norm".'),
        classes: stringList('Classes, e.g. "Mage", "Warrior".'),
        costs: stringList(`Costs: ${COST_BUCKETS.join(', ')}.`),
        cost_kind: {
          type: 'string',
          enum: ['any', 'memory', 'reserve'],
          description: 'Memory (Material Deck) or reserve (Main Deck) cost. Default any.',
        },
        set: { type: 'string', description: 'Set prefix printed on the card, e.g. "DOA".' },
        legal_in: {
          type: 'string',
          description: 'Hide cards banned in this format, e.g. "Standard".',
        },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Default 20.' },
      },
      additionalProperties: false,
    },
    async run(args, context) {
      const data = await context.catalog();
      const costs = optionalStringList(args, 'costs', 10).map((cost) => {
        const bucket = COST_BUCKETS.find((b) => b === cost.toUpperCase());
        if (!bucket) {
          throw new ToolInputError(`Unknown cost "${cost}". Valid: ${COST_BUCKETS.join(', ')}.`);
        }
        return bucket as CostBucket;
      });
      const costKind = optionalString(args, 'cost_kind') ?? 'any';
      if (costKind !== 'any' && costKind !== 'memory' && costKind !== 'reserve') {
        throw new ToolInputError('"cost_kind" must be any, memory or reserve.');
      }
      const query: CardQuery = {
        ...EMPTY_QUERY,
        text: optionalString(args, 'query') ?? '',
        searchEffect: optionalBoolean(args, 'search_text', false),
        types: optionValues(data, 'type', 'type', optionalStringList(args, 'types')),
        elements: optionValues(data, 'element', 'element', optionalStringList(args, 'elements')),
        classes: optionValues(data, 'class', 'class', optionalStringList(args, 'classes')),
        costs,
        costKind,
        setPrefix: optionalString(args, 'set'),
        hideBannedIn: formatValue(data, optionalString(args, 'legal_in')),
      };
      const limit = optionalInteger(args, 'limit', 20, 1, 50);
      const { results, approximate } = searchCatalogTolerant(data.index, query);
      if (results.length === 0) return { text: 'No card matches this search.' };
      const shown = results.slice(0, limit);
      const head =
        `${results.length} card(s) found${approximate ? ' (approximate name match)' : ''}` +
        `${results.length > shown.length ? `, showing the first ${shown.length}` : ''}.`;
      const lines = shown.map(({ card }) => {
        const text = card.effectText ? `\n  ${card.effectText.replace(/\n+/g, ' ')}` : '';
        return `- ${cardLine(card, data)}${text}`;
      });
      return { text: [head, '', ...lines].join('\n') };
    },
  },
  {
    name: 'get_card',
    title: 'Get card',
    description:
      'Full details of one card by its exact or approximate name: type line, stats, card text, ' +
      'format limits (banned or max copies), printings and official rulings.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Card name.' } },
      required: ['name'],
      additionalProperties: false,
    },
    async run(args, context) {
      const data = await context.catalog();
      const name = requiredString(args, 'name');
      const exact = data.lookup.findByName(name);
      if (exact.length > 0)
        return { text: exact.map((card) => cardDetail(card, data)).join('\n\n') };
      const { results } = searchCatalogTolerant(data.index, { ...EMPTY_QUERY, text: name });
      const names = [...new Set(results.map((r) => r.card.name))];
      if (names.length === 1) {
        const cards = data.lookup.findByName(names[0]!);
        return { text: cards.map((card) => cardDetail(card, data)).join('\n\n') };
      }
      const suggestions =
        names.length > 0 ? names : data.lookup.suggest(name, 5).map((c) => c.name);
      if (suggestions.length === 0) return { text: `No card named "${name}".`, isError: true };
      return {
        text: `No card named exactly "${name}". Did you mean: ${suggestions.slice(0, 10).join('; ')}?`,
        isError: true,
      };
    },
  },
  {
    name: 'list_decks',
    title: 'List my decks',
    description:
      'The decks saved in the player’s Archivist account: id, name, format, Champion, card ' +
      'counts, validation status, favorite, folder and tags. Most recently edited first.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run(_args, context) {
      const [data, records] = await Promise.all([context.catalog(), context.records(['deck'])]);
      if (records.decks.length === 0) {
        return {
          text:
            'No decks saved in this account yet. Decks appear here after they sync ' +
            '(signed in on the Archivist site).' +
            unreadableNote(records),
        };
      }
      const getCard = (id: string) => data.lookup.getById(id);
      const lines = [...records.decks].sort(byRecent).map((deck) => {
        const champion = featuredChampion(deck, getCard);
        const extras = [
          deck.favorite ? 'favorite' : '',
          deck.folder ? `folder ${deck.folder}` : '',
          deck.tags.length > 0 ? `tags ${deck.tags.join(', ')}` : '',
        ].filter(Boolean);
        return (
          `- ${deck.name} (id ${deck.id}) · ${data.formatLabel(deck.format)} · ` +
          `Champion ${champion?.name ?? 'none'} · ${zoneCounts(deck) || 'empty'} · ` +
          `${validationText(deck, data)} · edited ${deck.updatedAt.slice(0, 10)}` +
          (extras.length > 0 ? ` · ${extras.join(' · ')}` : '')
        );
      });
      return {
        text: `${records.decks.length} deck(s):\n\n${lines.join('\n')}${unreadableNote(records)}`,
      };
    },
  },
  {
    name: 'get_deck',
    title: 'Get deck',
    description:
      'One saved deck by id or name: format, Champion, counts, validation errors and warnings, ' +
      'cost curve, elements and types, notes, the decklist in Omnidex text, Tokens and the ' +
      'Maybeboard (cards under consideration, not part of the deck).',
    inputSchema: {
      type: 'object',
      properties: { deck: { type: 'string', description: 'Deck id or name.' } },
      required: ['deck'],
      additionalProperties: false,
    },
    async run(args, context) {
      const wanted = requiredString(args, 'deck');
      const [data, records] = await Promise.all([context.catalog(), context.records(['deck'])]);
      const deck = findDeck(records.decks, wanted);
      return { text: packFor(data, context, { decks: [deck], sectionsOnly: true }) };
    },
  },
  {
    name: 'validate_decklist',
    title: 'Validate decklist',
    description:
      'Check a decklist written in the Omnidex text format (sections "# Material Deck", ' +
      '"# Main Deck", "# Sideboard"; lines "<quantity> <card name>") with Archivist’s rules ' +
      'engine: unknown or ambiguous card names, construction errors and warnings for the ' +
      'format, counts and cost curve. Nothing is saved.',
    inputSchema: {
      type: 'object',
      properties: {
        decklist: { type: 'string', description: 'The list in the Omnidex text format.' },
        format: {
          type: 'string',
          description: 'Format to validate against, e.g. "Standard". Default: Standard.',
        },
        name: { type: 'string', description: 'Optional deck name for the report.' },
      },
      required: ['decklist'],
      additionalProperties: false,
    },
    async run(args, context) {
      const data = await context.catalog();
      const text = requiredString(args, 'decklist', 50_000);
      const requested = formatValue(data, optionalString(args, 'format'));
      const name = optionalString(args, 'name', 100)?.trim() || 'Decklist';
      const preview = parseOmnidexText(
        text,
        data.lookup,
        omnidexSections(data.snapshot.rulesets),
        LOCALE,
      );
      const problems: string[] = preview.issues.map(
        (issue) => `- line ${issue.line ?? '?'}: ${issue.message}`,
      );
      for (const candidate of preview.candidates) {
        if (candidate.matches.length === 0) {
          const hint = candidate.suggestions.map((card) => card.name).slice(0, 3);
          problems.push(
            `- line ${candidate.line}: unknown card "${candidate.rawName}"` +
              (hint.length > 0 ? ` (did you mean ${hint.join('; ')}?)` : ''),
          );
        } else if (candidate.matches.length > 1) {
          problems.push(
            `- line ${candidate.line}: "${candidate.rawName}" matches more than one card`,
          );
        }
      }
      if (preview.candidates.length === 0) {
        return {
          text: ['No card lines found. Expected the Omnidex text format.', ...problems].join('\n'),
          isError: true,
        };
      }
      const format = requested ?? suggestedImportFormat(preview, 'STANDARD');
      const missing = zonesMissingInFormat(preview, format);
      if (missing.length > 0) {
        problems.push(
          `- ${missing.map((zone) => ZONES[zone].label).join(', ')} not used in ` +
            `${data.formatLabel(format)}: those cards were left out of the check.`,
        );
      }
      const usable = {
        ...preview,
        candidates: preview.candidates.filter((c) => !missing.includes(c.zone)),
      };
      const { deck } = buildImportedDeck({
        preview: usable,
        choices: new Map(),
        id: 'decklist',
        name,
        format,
        now: context.now().toISOString(),
      });
      const report = packFor(data, context, { decks: [deck], sectionsOnly: true });
      const head =
        problems.length > 0
          ? `Lines that could not be read (not counted below):\n${problems.join('\n')}\n\n`
          : 'All lines were recognized.\n\n';
      return { text: head + report };
    },
  },
  {
    name: 'metagame_pack',
    title: 'Metagame pack',
    description:
      'Everything Archivist knows about the player in one Markdown report: chosen decks (with ' +
      'validation, stats and lists), wantlists, the tournament log with records by opponent ' +
      'Champion and by deck, and binders (owned cards). Without "decks", includes the favorite ' +
      'decks, or the 10 most recently edited if there are no favorites.',
    inputSchema: {
      type: 'object',
      properties: {
        decks: stringList('Deck ids or names to include.'),
        wantlists: { type: 'boolean', description: 'Include wantlists. Default true.' },
        tournaments: { type: 'boolean', description: 'Include the tournament log. Default true.' },
        binders: { type: 'boolean', description: 'Include binders. Default true.' },
        opponent_names: {
          type: 'boolean',
          description: 'Include opponents’ names in the tournament log. Default false.',
        },
      },
      additionalProperties: false,
    },
    async run(args, context) {
      const wantedDecks = optionalStringList(args, 'decks', 100);
      const kinds: RecordKind[] = ['deck'];
      if (optionalBoolean(args, 'wantlists', true)) kinds.push('wantlist');
      if (optionalBoolean(args, 'tournaments', true)) kinds.push('tournament');
      if (optionalBoolean(args, 'binders', true)) kinds.push('binder');
      const includeOpponentNames = optionalBoolean(args, 'opponent_names', false);
      const [data, records] = await Promise.all([context.catalog(), context.records(kinds)]);
      let decks: readonly Deck[];
      if (wantedDecks.length > 0) {
        decks = wantedDecks.map((wanted) => findDeck(records.decks, wanted));
      } else {
        const favorites = records.decks.filter((deck) => deck.favorite);
        decks = (favorites.length > 0 ? favorites : [...records.decks].sort(byRecent).slice(0, 10))
          .slice()
          .sort(byRecent);
      }
      const text = packFor(data, context, {
        decks: [...new Map(decks.map((deck) => [deck.id, deck])).values()],
        records: {
          ...records,
          wantlists: [...records.wantlists].sort(byRecent),
          binders: [...records.binders].sort(byRecent),
          tournaments: [...records.tournaments].sort((a, b) => b.date.localeCompare(a.date)),
        },
        sectionsOnly: false,
        includeOpponentNames,
      });
      return { text: text + unreadableNote(records) };
    },
  },
];
