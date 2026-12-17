import type { DeckRuleset } from '../catalog/types';
import type { Binder } from '../domain/binder';
import type { CardId, CatalogCard, FormatId } from '../domain/card';
import type { Deck, DeckEntry } from '../domain/deck';
import type { Tournament, TournamentRound } from '../domain/tournament';
import type { Wantlist } from '../domain/wantlist';
import { ZONES, type ZoneId } from '../domain/zones';
import type { Locale } from '../i18n';
import { WANT_SECTION_FORMAT } from '../rules/want-sections';
import { validateDeck } from '../rules/validate-deck';
import { zoneStats } from '../stats/deck-stats';
import {
  allRounds,
  gameRecord,
  matchRecord,
  tournamentStats,
  type MatchRecord,
} from '../stats/tournament-stats';
import { exportBinderText } from './binder-text';
import { exportOmnidexText, omnidexDefaultZones } from './omnidex-text-export';
import { featuredChampion } from './share-link';
import { tournamentText, type TournamentExportLabels } from './tournament-export';
import type { CardLookup, ExportWarning } from './types';
import { exportWantlistText } from './wantlist-text';

/**
 * Pacote de metagame (spec 13, parte B; docs/IMPORT-EXPORT.md §9): um Markdown com os decks
 * escolhidos, wantlists, log de torneios e binders, para o mantenedor discutir no app do
 * Claude (num Projeto, sem API). Função pura: reaproveita os exportadores e as estatísticas
 * que já existem, não duplica a composição dos decks.
 *
 * Nunca entram: fotos de torneios, e-mails ou ids de conta, preços, código da lista dos
 * torneios. Texto do usuário (nomes, notas, comentários) é escapado fora dos blocos de código;
 * dentro deles, a cerca é sempre mais longa que qualquer sequência de crases do conteúdo.
 * Mesma entrada, mesma saída (nada de data atual nem ordem aleatória).
 */

export interface ClaudePackOptions {
  /** Maybeboard dos decks, marcado como "não faz parte do deck". Padrão: ligado. */
  readonly includeMaybeboard: boolean;
  readonly includeDeckNotes: boolean;
  /** Nomes dos oponentes nos torneios (dados de outras pessoas). Padrão: desligado. */
  readonly includeOpponentNames: boolean;
}

export const DEFAULT_CLAUDE_PACK_OPTIONS: ClaudePackOptions = {
  includeMaybeboard: true,
  includeDeckNotes: true,
  includeOpponentNames: false,
};

export interface ClaudePackMeta {
  /** Data (AAAA-MM-DD) ou data e hora ISO; só a data entra no texto. */
  readonly generatedAt: string;
  readonly siteVersion: string;
  /** Data do snapshot do catálogo; `null` = catálogo indisponível. */
  readonly catalogDate: string | null;
}

export interface ClaudePackInput {
  /** Só os escolhidos, na ordem da lista. */
  readonly decks: readonly Deck[];
  /** Vazio = seção omitida (o mesmo para torneios e binders). */
  readonly wantlists: readonly Wantlist[];
  readonly tournaments: readonly Tournament[];
  readonly binders: readonly Binder[];
  readonly lookup: CardLookup;
  readonly rulesets: (format: FormatId) => DeckRuleset | null;
  /** Nome do formato para pessoas ("Standard"). */
  readonly formatLabel: (format: FormatId) => string;
  /** Rótulos traduzidos do texto dos torneios (os mesmos da exportação do log). */
  readonly tournamentLabels: TournamentExportLabels;
  readonly options: ClaudePackOptions;
  readonly meta: ClaudePackMeta;
  readonly locale: Locale;
  /**
   * Só as seções (decks, wantlists, torneios, binders), sem o título, a linha de geração e o
   * bloco "como ler e devolver listas". Usado pelas ferramentas do conector (`docs/MCP.md`),
   * que já explicam o formato na própria descrição. Padrão: `false` (pacote completo).
   */
  readonly sectionsOnly?: boolean;
}

export interface ClaudePackResult {
  readonly markdown: string;
  readonly warnings: readonly ExportWarning[];
}

// ---------------------------------------------------------------------------
// Textos fixos por idioma
// ---------------------------------------------------------------------------

interface PackMessages {
  readonly title: string;
  meta(date: string, version: string, catalog: string | null, locale: string): string;
  readonly howToTitle: string;
  readonly howTo: readonly string[];
  readonly howToExample: string;
  decks(n: number): string;
  readonly format: string;
  readonly champion: string;
  readonly noChampion: string;
  readonly validation: string;
  readonly legal: string;
  errors(n: number): string;
  readonly incomplete: string;
  readonly counts: string;
  readonly issues: string;
  readonly severity: Readonly<Record<'error' | 'warning' | 'info', string>>;
  readonly curve: string;
  readonly elements: string;
  readonly types: string;
  unknownCards(n: number): string;
  readonly notes: string;
  readonly decklist: string;
  readonly emptyDeck: string;
  readonly maybeboard: string;
  readonly tokens: string;
  readonly outOfCatalog: string;
  readonly outOfCatalogList: string;
  wantlists(n: number): string;
  cards(n: number): string;
  tournaments(n: number, rounds: number): string;
  readonly overall: string;
  readonly matches: string;
  readonly games: string;
  readonly byChampion: string;
  readonly byDeck: string;
  readonly notRecorded: string;
  readonly matchesUnit: (n: number) => string;
  binders(n: number): string;
  warnDeck(name: string, names: readonly string[]): string;
  warnWantlist(name: string, names: readonly string[]): string;
  warnBinder(name: string, names: readonly string[]): string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Exemplo real aceito pelo validador oficial (docs/IMPORT-EXPORT.md §2.1). */
const OMNIDEX_EXAMPLE = [
  '# Material Deck',
  '1 Spirit of Fire',
  '1 Lorraine, Wandering Warrior',
  '',
  '# Main Deck',
  '4 Slime Eruption',
  '3 Broken Promises',
  '',
  '# Sideboard',
  '2 Scorched Conquest',
].join('\n');

const en: PackMessages = {
  title: 'Archivist — package for Claude',
  meta: (date, version, catalog, locale) =>
    `Generated on ${date} · Archivist ${version} · ` +
    `${catalog ? `catalog from ${catalog}` : 'catalog unavailable'} · language ${locale}`,
  howToTitle: 'How to read and return lists',
  howTo: [
    'Card names are the official English names. Card texts are not in this package.',
    'Validation comes from Archivist and may be incomplete: check the status of each deck.',
    'To suggest a deck or a change, return the **complete list** in the **Omnidex text format**, ' +
      'in a code block: sections `# Material Deck`, `# Main Deck` and `# Sideboard`, one line ' +
      'per card as `<quantity> <exact card name>` (no "x"). Example, in the same format ' +
      'Archivist exports:',
    'The user pastes that text in **Decks → Import decklist**.',
  ],
  howToExample: 'Maybeboard lists are cards under consideration: they are not part of the deck.',
  decks: (n) => `Decks (${n})`,
  format: 'Format',
  champion: 'Champion',
  noChampion: 'none',
  validation: 'Validation',
  legal: 'legal',
  errors: (n) => plural(n, 'error', 'errors'),
  incomplete: 'incomplete',
  counts: 'Counts',
  issues: 'Validation errors and warnings',
  severity: { error: 'error', warning: 'warning', info: 'info' },
  curve: 'Curve (Main)',
  elements: 'Elements',
  types: 'Types',
  unknownCards: (n) => `${plural(n, 'card', 'cards')} out of the catalog, not counted`,
  notes: 'Notes',
  decklist: 'Decklist (Omnidex text):',
  emptyDeck: 'No cards in the official zones.',
  maybeboard: 'Maybeboard (not part of the deck):',
  tokens: 'Tokens (not part of the official list):',
  outOfCatalog: '(out of catalog)',
  outOfCatalogList: 'Out of the catalog (listed by the saved name):',
  wantlists: (n) => `Wantlists (${n})`,
  cards: (n) => plural(n, 'card', 'cards'),
  tournaments: (n, rounds) =>
    `Tournament log (${plural(n, 'tournament', 'tournaments')}, ${plural(rounds, 'round', 'rounds')})`,
  overall: 'Overall record',
  matches: 'Matches',
  games: 'Games',
  byChampion: 'By opponent Champion',
  byDeck: 'By deck used',
  notRecorded: '(not recorded)',
  matchesUnit: (n) => plural(n, 'match', 'matches'),
  binders: (n) => `Binders (${n})`,
  warnDeck: (name, names) =>
    `Deck "${name}": out of the catalog, exported by the saved name: ${names.join(', ')}`,
  warnWantlist: (name, names) =>
    `Wantlist "${name}": out of the catalog, exported by the saved name: ${names.join(', ')}`,
  warnBinder: (name, names) =>
    `Binder "${name}": out of the catalog, exported by the saved name: ${names.join(', ')}`,
};

const ptBR: PackMessages = {
  title: 'Archivist — pacote para o Claude',
  meta: (date, version, catalog, locale) =>
    `Gerado em ${date} · Archivist ${version} · ` +
    `${catalog ? `catálogo de ${catalog}` : 'catálogo indisponível'} · idioma ${locale}`,
  howToTitle: 'Como ler e devolver listas',
  howTo: [
    'Os nomes das cartas são os oficiais, em inglês. Os textos das cartas não estão no pacote.',
    'A validação vem do Archivist e pode estar incompleta: veja o status de cada deck.',
    'Para sugerir um deck ou uma mudança, devolva a **lista completa** no **formato de texto ' +
      'do Omnidex**, num bloco de código: seções `# Material Deck`, `# Main Deck` e ' +
      '`# Sideboard`, uma linha por carta como `<quantidade> <nome exato da carta>` (sem "x"). ' +
      'Exemplo, no mesmo formato que o Archivist exporta:',
    'O usuário cola esse texto em **Decks → Importar decklist**.',
  ],
  howToExample: 'O Maybeboard lista cartas em consideração: não faz parte do deck.',
  decks: (n) => `Decks (${n})`,
  format: 'Formato',
  champion: 'Champion',
  noChampion: 'nenhum',
  validation: 'Status de validação',
  legal: 'legal',
  errors: (n) => plural(n, 'erro', 'erros'),
  incomplete: 'incompleta',
  counts: 'Contagens',
  issues: 'Erros e avisos de validação',
  severity: { error: 'erro', warning: 'aviso', info: 'info' },
  curve: 'Curva (Main)',
  elements: 'Elementos',
  types: 'Tipos',
  unknownCards: (n) => `${plural(n, 'carta', 'cartas')} fora do catálogo, fora da contagem`,
  notes: 'Notas',
  decklist: 'Decklist (texto do Omnidex):',
  emptyDeck: 'Nenhuma carta nas zonas oficiais.',
  maybeboard: 'Maybeboard (não faz parte do deck):',
  tokens: 'Tokens (fora da lista oficial):',
  outOfCatalog: '(fora do catálogo)',
  outOfCatalogList: 'Fora do catálogo (listadas pelo nome salvo):',
  wantlists: (n) => `Wantlists (${n})`,
  cards: (n) => plural(n, 'carta', 'cartas'),
  tournaments: (n, rounds) =>
    `Log de torneios (${plural(n, 'torneio', 'torneios')}, ${plural(rounds, 'rodada', 'rodadas')})`,
  overall: 'Retrospecto geral',
  matches: 'Partidas',
  games: 'Jogos',
  byChampion: 'Por Champion adversário',
  byDeck: 'Por deck usado',
  notRecorded: '(não registrado)',
  matchesUnit: (n) => plural(n, 'partida', 'partidas'),
  binders: (n) => `Binders (${n})`,
  warnDeck: (name, names) =>
    `Deck "${name}": fora do catálogo, exportadas pelo nome salvo: ${names.join(', ')}`,
  warnWantlist: (name, names) =>
    `Wantlist "${name}": fora do catálogo, exportadas pelo nome salvo: ${names.join(', ')}`,
  warnBinder: (name, names) =>
    `Binder "${name}": fora do catálogo, exportadas pelo nome salvo: ${names.join(', ')}`,
};

const MESSAGES: Record<Locale, PackMessages> = { en, 'pt-BR': ptBR };

// ---------------------------------------------------------------------------
// Markdown seguro
// ---------------------------------------------------------------------------

/**
 * Texto do usuário numa linha de Markdown (título, item de lista): uma linha só, com os
 * caracteres de marcação escapados. `#` no início, `` ` ``, `*`, `_`, `[`… não viram estrutura.
 */
export function markdownInline(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]{}<>#|~!]/g, (c) => `\\${c}`);
}

/**
 * Bloco de código com o conteúdo intacto. A cerca tem mais crases que a maior sequência do
 * conteúdo (CommonMark §4.5), então um `` ``` `` dentro de uma nota não fecha o bloco.
 */
export function markdownFence(content: string, info = 'text'): string {
  const longest = Math.max(0, ...(content.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  const body = content.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  return `${fence}${info}\n${body}\n${fence}`;
}

// ---------------------------------------------------------------------------
// Montagem
// ---------------------------------------------------------------------------

const collator = new Intl.Collator('en', { sensitivity: 'base' });
const ZONE_ORDER: readonly ZoneId[] = [
  'material',
  'main',
  'pantheon',
  'sideboard',
  'song',
  'tokens',
  'maybeboard',
];
const zoneCount = (entries: readonly DeckEntry[]) => entries.reduce((n, e) => n + e.quantity, 0);

/** Nomes (salvos) das cartas que o catálogo não reconhece, sem repetição, em ordem. */
function missingNames(
  items: readonly { readonly cardId: CardId; readonly nameSnapshot: string }[],
  getCard: (id: CardId) => CatalogCard | undefined,
): string[] {
  const names = new Set<string>();
  for (const item of items) if (!getCard(item.cardId)) names.add(item.nameSnapshot);
  return [...names].sort(collator.compare);
}

const record = (labels: TournamentExportLabels, r: MatchRecord) =>
  labels.record(r.wins, r.losses, r.draws, r.byes, r.noShows);

/** Partidas jogadas (sem bye nem no show), como no agrupamento por Champion. */
const played = (rounds: readonly TournamentRound[]) =>
  rounds.filter((r) => r.result !== 'bye' && r.result !== 'noShow');

export function buildClaudePack(input: ClaudePackInput): ClaudePackResult {
  const { lookup, options, locale, tournamentLabels: labels } = input;
  const t = MESSAGES[locale];
  const getCard = (id: CardId) => lookup.getById(id);
  const warnings: ExportWarning[] = [];
  const out: string[] = [
    `# ${t.title}`,
    t.meta(
      input.meta.generatedAt.slice(0, 10),
      input.meta.siteVersion,
      input.meta.catalogDate ? input.meta.catalogDate.slice(0, 10) : null,
      locale,
    ),
  ];
  const sections: string[][] = [];

  // Decks ------------------------------------------------------------------
  if (input.decks.length > 0) {
    const lines = [`## ${t.decks(input.decks.length)}`];
    for (const deck of input.decks) {
      const ruleset = input.rulesets(deck.format);
      const report = validateDeck(deck, { ruleset, getCard, locale });
      const issues = report.issues.filter(
        (issue) => issue.code !== 'EXCLUDED_ZONE' && issue.code !== 'UNSUPPORTED_ZONE',
      );
      const errorCount = issues.filter((issue) => issue.severity === 'error').length;
      const status =
        report.status === 'valid'
          ? t.legal
          : report.status === 'invalid'
            ? t.errors(errorCount)
            : t.incomplete;
      const champion = featuredChampion(deck, getCard);
      const counted = ZONE_ORDER.filter(
        (zone) =>
          deck.zones[zone].length > 0 && (zone !== 'maybeboard' || options.includeMaybeboard),
      );
      const main = zoneStats(deck.zones.main, getCard);
      const curve = main.costCurve
        .filter((bucket) => bucket.count > 0)
        .map((bucket) => `${bucket.label}:${bucket.count}`);
      const counts = (items: readonly { value: string; count: number }[]) =>
        items.map((item) => `${item.value} ${item.count}`).join(', ');

      lines.push('', `### ${markdownInline(deck.name)}`);
      lines.push(
        `- ${t.format}: ${markdownInline(input.formatLabel(deck.format))} · ${t.champion}: ` +
          `${champion ? markdownInline(champion.name) : t.noChampion} · ${t.validation}: ${status}`,
      );
      if (counted.length > 0) {
        lines.push(
          `- ${t.counts}: ` +
            counted
              .map((zone) => `${ZONES[zone].label} ${zoneCount(deck.zones[zone])}`)
              .join(' · '),
        );
      }
      if (issues.length > 0) {
        lines.push(`- ${t.issues}:`);
        for (const issue of issues) {
          lines.push(`  - ${t.severity[issue.severity]}: ${markdownInline(issue.message)}`);
        }
      }
      if (main.total > 0) {
        const parts = [
          curve.length > 0 ? `${t.curve}: ${curve.join(' · ')}` : '',
          main.elements.length > 0 ? `${t.elements}: ${counts(main.elements)}` : '',
          main.types.length > 0 ? `${t.types}: ${counts(main.types)}` : '',
          main.unknown > 0 ? t.unknownCards(main.unknown) : '',
        ].filter(Boolean);
        if (parts.length > 0) lines.push(`- ${parts.join(' · ')}`);
      }
      if (options.includeDeckNotes && deck.notes.trim()) {
        lines.push(`- ${t.notes}:`, '', markdownFence(deck.notes.trim()));
      }

      const omnidex = exportOmnidexText({
        deck,
        lookup,
        ruleset,
        zones: omnidexDefaultZones(deck, ruleset),
        locale,
      });
      lines.push('', t.decklist, '');
      lines.push(omnidex.output ? markdownFence(omnidex.output) : t.emptyDeck);

      const extraZones: { zone: ZoneId; title: string }[] = [
        { zone: 'tokens', title: t.tokens },
        ...(options.includeMaybeboard
          ? [{ zone: 'maybeboard' as const, title: t.maybeboard }]
          : []),
      ];
      for (const { zone, title } of extraZones) {
        const entries = deck.zones[zone];
        if (entries.length === 0) continue;
        lines.push('', title);
        const named = entries
          .map((entry) => {
            const card = getCard(entry.cardId);
            const name = card?.name ?? entry.nameSnapshot;
            return {
              name,
              line: `- ${entry.quantity} ${markdownInline(name)}${card ? '' : ` ${t.outOfCatalog}`}`,
            };
          })
          .sort((a, b) => collator.compare(a.name, b.name));
        lines.push(...named.map((item) => item.line));
      }

      const included = ZONE_ORDER.filter(
        (zone) => zone !== 'maybeboard' || options.includeMaybeboard,
      ).flatMap((zone) => deck.zones[zone]);
      const missing = missingNames(included, getCard);
      if (missing.length > 0) {
        lines.push('', t.outOfCatalogList);
        lines.push(...missing.map((name) => `- ${markdownInline(name)} ${t.outOfCatalog}`));
        warnings.push({ code: 'card-not-in-catalog', message: t.warnDeck(deck.name, missing) });
      }
    }
    sections.push(lines);
  }

  // Wantlists --------------------------------------------------------------
  if (input.wantlists.length > 0) {
    const ruleset = input.rulesets(WANT_SECTION_FORMAT);
    const lines = [`## ${t.wantlists(input.wantlists.length)}`];
    for (const wantlist of input.wantlists) {
      const total = wantlist.entries.reduce((n, e) => n + e.quantity, 0);
      lines.push('', `### ${markdownInline(wantlist.name)} — ${t.cards(total)}`);
      const text = exportWantlistText(wantlist, getCard, locale, null, ruleset);
      if (text) lines.push('', markdownFence(text));
      const missing = missingNames(wantlist.entries, getCard);
      if (missing.length > 0) {
        lines.push('', t.outOfCatalogList);
        lines.push(...missing.map((name) => `- ${markdownInline(name)} ${t.outOfCatalog}`));
        warnings.push({
          code: 'card-not-in-catalog',
          message: t.warnWantlist(wantlist.name, missing),
        });
      }
    }
    sections.push(lines);
  }

  // Torneios ---------------------------------------------------------------
  if (input.tournaments.length > 0) {
    const rounds = allRounds(input.tournaments);
    const stats = tournamentStats(rounds);
    const games = gameRecord(rounds);
    const lines = [
      `## ${t.tournaments(input.tournaments.length, rounds.length)}`,
      '',
      `### ${t.overall}`,
      `- ${t.matches}: ${record(labels, stats.record)} · ${t.games}: ` +
        `${games.wins}-${games.losses}-${games.draws}`,
    ];
    const byChampion = stats.byChampion.map(
      (group) =>
        `${markdownInline(group.name)}: ${record(labels, group.record)} ` +
        `(${t.matchesUnit(group.record.matches)})`,
    );
    const withoutChampion = played(rounds).filter((round) => !round.opponentChampion);
    if (withoutChampion.length > 0) {
      const r = matchRecord(withoutChampion);
      byChampion.push(`${t.notRecorded}: ${record(labels, r)} (${t.matchesUnit(r.matches)})`);
    }
    if (byChampion.length > 0) {
      lines.push(`- ${t.byChampion}:`, ...byChampion.map((line) => `  - ${line}`));
    }
    const byDeck = new Map<string, { name: string; rounds: TournamentRound[] }>();
    for (const tournament of input.tournaments) {
      const name = tournament.deck?.name.trim() ?? '';
      const key = name.toLowerCase();
      const group = byDeck.get(key) ?? { name, rounds: [] };
      group.rounds.push(...tournament.rounds);
      byDeck.set(key, group);
    }
    const deckLines = [...byDeck.values()]
      .map((group) => ({ name: group.name, record: matchRecord(group.rounds) }))
      .sort(
        (a, b) =>
          b.record.matches - a.record.matches ||
          // "(não registrado)" por último entre empatados.
          Number(a.name === '') - Number(b.name === '') ||
          collator.compare(a.name, b.name),
      )
      .map(
        (group) =>
          `${group.name ? markdownInline(group.name) : t.notRecorded}: ` +
          `${record(labels, group.record)} (${t.matchesUnit(group.record.matches)})`,
      );
    if (deckLines.length > 0) {
      lines.push(`- ${t.byDeck}:`, ...deckLines.map((line) => `  - ${line}`));
    }
    for (const tournament of input.tournaments) {
      const heading = [markdownInline(tournament.name), tournament.date].filter(Boolean);
      lines.push('', `### ${heading.join(' — ')}`, '');
      lines.push(
        markdownFence(
          tournamentText(tournament, labels, {
            includeOpponentNames: options.includeOpponentNames,
            includeListCode: false,
          }),
        ),
      );
    }
    sections.push(lines);
  }

  // Binders ----------------------------------------------------------------
  if (input.binders.length > 0) {
    const lines = [`## ${t.binders(input.binders.length)}`];
    for (const binder of input.binders) {
      const total = binder.entries.reduce((n, e) => n + e.quantity, 0);
      lines.push('', `### ${markdownInline(binder.name)} — ${t.cards(total)}`);
      const text = exportBinderText(binder, getCard);
      if (text) lines.push('', markdownFence(text));
      const missing = missingNames(binder.entries, getCard);
      if (missing.length > 0) {
        lines.push('', t.outOfCatalogList);
        lines.push(...missing.map((name) => `- ${markdownInline(name)} ${t.outOfCatalog}`));
        warnings.push({ code: 'card-not-in-catalog', message: t.warnBinder(binder.name, missing) });
      }
    }
    sections.push(lines);
  }

  if (input.sectionsOnly) {
    const body = sections.map((section) => section.join('\n')).join('\n\n');
    return { markdown: body ? `${body}\n` : '', warnings };
  }
  if (sections.length > 0) {
    out.push(
      '',
      `## ${t.howToTitle}`,
      '',
      ...t.howTo.slice(0, 3).map((item, i) => `${i + 1}. ${item}`),
      '',
      markdownFence(OMNIDEX_EXAMPLE),
      '',
      `4. ${t.howTo[3]}`,
      '',
      t.howToExample,
    );
    for (const section of sections) out.push('', ...section);
  }
  return { markdown: `${out.join('\n')}\n`, warnings };
}
