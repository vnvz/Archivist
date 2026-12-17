import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets.json';
import importCatalog from '../../test/fixtures/import-catalog.json';
import cardsFixture from '../../test/fixtures/validation-cards.json';
import type { DeckRuleset } from '../catalog/types';
import { addToBinder, createBinder } from '../domain/binder';
import type { CatalogCard } from '../domain/card';
import type { Deck } from '../domain/deck';
import { addCard, setNotes } from '../domain/deck-ops';
import { addRound, createTournament, newRound } from '../domain/tournament-ops';
import type { Tournament } from '../domain/tournament';
import { addWant, createWantlist } from '../domain/wantlist';
import type { Locale } from '../i18n';
import { createCardLookup } from './card-lookup';
import {
  DEFAULT_CLAUDE_PACK_OPTIONS,
  buildClaudePack,
  markdownFence,
  markdownInline,
  type ClaudePackInput,
} from './claude-pack';
import { buildImportedDeck, omnidexSections, parseOmnidexText } from './omnidex-text';
import { exportOmnidexText, omnidexDefaultZones } from './omnidex-text-export';
import type { TournamentExportLabels } from './tournament-export';

const rulesets = rulesetsFixture as unknown as Record<string, DeckRuleset>;
const cards = [
  ...new Map(
    [...cardsFixture, ...importCatalog].map((c) => [c.id, c as unknown as CatalogCard]),
  ).values(),
];
const lookup = createCardLookup(cards);
const ruleset = (format: string) => rulesets[format] ?? null;
const NOW = '2026-12-04T12:00:00.000Z';
const silvieText = (
  await Bun.file(
    new URL('../../test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
  ).text()
).replace('Reduce to Ashes', 'Reduce to Ash');

function deckFrom(text: string, name: string, id = name): Deck {
  const preview = parseOmnidexText(text, lookup, omnidexSections(rulesets));
  return buildImportedDeck({ preview, choices: new Map(), id, name, format: 'STANDARD', now: NOW })
    .deck;
}

const card = (name: string) => lookup.findByName(name)[0]!;

const labels: TournamentExportLabels = {
  headers: {
    tournament: 'Tournament',
    date: 'Date',
    format: 'Format',
    deck: 'Deck',
    round: 'Round',
    stage: 'Stage',
    result: 'Result',
    matchType: 'Type',
    games: 'Games',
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
  stage: { swiss: 'Swiss', playoff: 'Playoff' },
  result: { win: 'win', loss: 'loss', draw: 'draw', bye: 'bye', noShow: 'no show' },
  matchType: { bo1: 'Bo1', bo3: 'Bo3' },
  started: { me: 'me', opponent: 'opponent' },
  decidedBy: { random: 'die roll', standing: 'standing' },
  list: { decklist: 'decklist', photo: 'photo' },
  format: (id) => id.charAt(0) + id.slice(1).toLowerCase(),
  record: (w, l, d, b, n) => `${w}-${l}-${d}${b ? `, ${b} bye` : ''}${n ? `, ${n} no show` : ''}`,
  placement: (p) => `${p} place`,
};

/** Torneio com vitória (Lorraine), derrota sem Champion, no show e bye. */
function tournament(): Tournament {
  let t = createTournament({
    id: 't1',
    name: 'Copa Slime',
    date: '2026-11-20',
    format: 'STANDARD',
    now: NOW,
  });
  t = {
    ...t,
    deck: { deckId: null, name: 'Slimes', champion: 'Silvie' },
    list: { kind: 'decklist', code: 'GADB1;SEGREDO;STANDARD', sourceDeckId: null, savedAt: NOW },
  };
  t = addRound(t, {
    ...newRound(t, 'r1'),
    opponentName: 'Ana Souza',
    opponentChampion: { cardId: null, name: 'Lorraine' },
    games: { wins: 2, losses: 1, draws: 0 },
    result: 'win',
    matchType: 'bo3',
  });
  t = addRound(t, {
    ...newRound(t, 'r2'),
    opponentName: 'Bruno Lima',
    result: 'loss',
    matchType: 'bo3',
  });
  t = addRound(t, {
    ...newRound(t, 'r3'),
    opponentName: 'Carla Dias',
    opponentChampion: { cardId: null, name: 'Rai' },
    result: 'noShow',
    matchType: 'bo3',
  });
  t = addRound(t, { ...newRound(t, 'r4'), result: 'bye', matchType: 'bo3' });
  return t;
}

function input(overrides: Partial<ClaudePackInput> = {}): ClaudePackInput {
  return {
    decks: [],
    wantlists: [],
    tournaments: [],
    binders: [],
    lookup,
    rulesets: ruleset,
    formatLabel: labels.format,
    tournamentLabels: labels,
    options: DEFAULT_CLAUDE_PACK_OPTIONS,
    meta: { generatedAt: NOW, siteVersion: '0.16.0', catalogDate: '2026-12-03T17:57:47.748Z' },
    locale: 'pt-BR',
    ...overrides,
  };
}

/** Conteúdo do primeiro bloco de código depois de `marker`. */
function fencedAfter(markdown: string, marker: string): string {
  const start = markdown.indexOf(marker);
  const open = markdown.indexOf('```text\n', start) + '```text\n'.length;
  return markdown.slice(open, markdown.indexOf('\n```', open));
}

/** Linhas fora dos blocos de código, como um leitor CommonMark as vê (cerca de crases). */
function outsideFences(markdown: string): string[] {
  const lines: string[] = [];
  let fence = 0;
  for (const line of markdown.split('\n')) {
    const run = /^(`{3,})/.exec(line)?.[1]?.length ?? 0;
    if (fence === 0 && run > 0) fence = run;
    else if (fence > 0 && run >= fence && /^`+\s*$/.test(line)) fence = 0;
    else if (fence === 0) lines.push(line);
  }
  return lines;
}

const silvie = deckFrom(silvieText, 'Silvie Slimes');

describe('markdownInline e markdownFence', () => {
  it('escapa marcação e junta em uma linha', () => {
    expect(markdownInline('# Título *forte*\n[link](x)')).toBe(
      '\\# Título \\*forte\\* \\[link\\](x)',
    );
  });

  it('a cerca é mais longa que as crases do conteúdo', () => {
    expect(markdownFence('a')).toBe('```text\na\n```');
    expect(markdownFence('x ``` y\n````')).toBe('`````text\nx ``` y\n````\n`````');
  });
});

describe('buildClaudePack', () => {
  it('nada escolhido: só o cabeçalho', () => {
    const { markdown, warnings } = buildClaudePack(input());
    expect(markdown).toBe(
      '# Archivist — pacote para o Claude\n' +
        'Gerado em 2026-12-04 · Archivist 0.16.0 · catálogo de 2026-12-03 · idioma pt-BR\n',
    );
    expect(warnings).toEqual([]);
  });

  it('um deck: título, contagens, validação e bloco Omnidex idêntico ao exportador', () => {
    const { markdown, warnings } = buildClaudePack(input({ decks: [silvie] }));
    expect(warnings).toEqual([]);
    expect(markdown).toContain('## Como ler e devolver listas');
    expect(markdown).toContain('## Decks (1)\n\n### Silvie Slimes\n');
    expect(markdown).toContain('Champion: Silvie, Slime Sovereign');
    expect(markdown).toContain('Formato: Standard');
    expect(markdown).toMatch(/Contagens: Material Deck 12 · Main Deck 60 · Sideboard \d+/);
    expect(markdown).toMatch(/Curva \(Main\): 0:\d+/);
    const expected = exportOmnidexText({
      deck: silvie,
      lookup,
      ruleset: ruleset('STANDARD'),
      zones: omnidexDefaultZones(silvie, ruleset('STANDARD')),
      locale: 'pt-BR',
    }).output.trimEnd();
    expect(fencedAfter(markdown, 'Decklist (texto do Omnidex):')).toBe(expected);
    expect(markdown).not.toContain('## Wantlists');
    expect(markdown).not.toContain('## Log de torneios');
    expect(markdown).not.toContain('## Binders');
  });

  it('só as seções: sem título, sem linha de geração e sem instruções', () => {
    const full = buildClaudePack(input({ decks: [silvie] })).markdown;
    const { markdown } = buildClaudePack({ ...input({ decks: [silvie] }), sectionsOnly: true });
    expect(markdown.startsWith('## Decks (1)\n\n### Silvie Slimes\n')).toBe(true);
    expect(markdown).not.toContain('# Archivist');
    expect(markdown).not.toContain('## Como ler e devolver listas');
    expect(full.endsWith(markdown)).toBe(true);
    expect(buildClaudePack({ ...input(), sectionsOnly: true }).markdown).toBe('');
  });

  it('Maybeboard ligado (marcado como fora do deck) e desligado', () => {
    const deck = addCard(silvie, 'maybeboard', {
      cardId: card('Inferno Slime').id,
      name: 'Inferno Slime',
    });
    const on = buildClaudePack(input({ decks: [deck] })).markdown;
    expect(on).toContain('Maybeboard (não faz parte do deck):\n- 1 Inferno Slime');
    expect(on).toContain('Maybeboard 1');
    const off = buildClaudePack(
      input({
        decks: [deck],
        options: { ...DEFAULT_CLAUDE_PACK_OPTIONS, includeMaybeboard: false },
      }),
    ).markdown;
    expect(off).not.toContain('Maybeboard (não faz parte do deck)');
    expect(off).not.toContain('Maybeboard 1');
    // O Maybeboard nunca entra no bloco do Omnidex.
    expect(fencedAfter(on, 'Decklist')).not.toContain('Maybeboard');
  });

  it('notas ligadas e desligadas; nota com ``` e # não quebra a estrutura', () => {
    const deck = setNotes(silvie, '# Plano\nMulligan agressivo\n```\n## Fim');
    const on = buildClaudePack(input({ decks: [deck] })).markdown;
    expect(on).toContain('- Notas:\n\n````text\n# Plano\nMulligan agressivo\n```\n## Fim\n````');
    // Fora dos blocos de código, só os títulos do próprio pacote.
    const headings = outsideFences(on).filter((line) => /^#{1,3} /.test(line));
    expect(headings).toEqual([
      '# Archivist — pacote para o Claude',
      '## Como ler e devolver listas',
      '## Decks (1)',
      '### Silvie Slimes',
    ]);
    const off = buildClaudePack(
      input({
        decks: [deck],
        options: { ...DEFAULT_CLAUDE_PACK_OPTIONS, includeDeckNotes: false },
      }),
    ).markdown;
    expect(off).not.toContain('Mulligan agressivo');
  });

  it('nome do deck com marcação é escapado', () => {
    const deck = { ...silvie, name: '# Deck *top* `x`' };
    expect(buildClaudePack(input({ decks: [deck] })).markdown).toContain(
      '### \\# Deck \\*top\\* \\`x\\`\n',
    );
  });

  it('carta fora do catálogo: aparece marcada, nunca some, e gera aviso', () => {
    const deck = addCard(silvie, 'main', { cardId: 'zzzzzzzzzz', name: 'Carta Fantasma' }, 2);
    const { markdown, warnings } = buildClaudePack(input({ decks: [deck] }));
    expect(fencedAfter(markdown, 'Decklist')).toContain('2 Carta Fantasma');
    expect(markdown).toContain('- Carta Fantasma (fora do catálogo)');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.code).toBe('card-not-in-catalog');
    expect(warnings[0]!.message).toContain('Carta Fantasma');
  });

  it('torneios: retrospecto por Champion com bye, no show e rodada sem Champion', () => {
    const { markdown } = buildClaudePack(input({ tournaments: [tournament()] }));
    expect(markdown).toContain('## Log de torneios (1 torneio, 4 rodadas)');
    expect(markdown).toContain('- Partidas: 3-1-0, 1 bye, 1 no show · Jogos: 4-1-0');
    // Bye e no show ficam fora do "por Champion" (Rai só aparece no no show).
    expect(markdown).toContain(
      '- Por Champion adversário:\n  - Lorraine: 1-0-0 (1 partida)\n' +
        '  - (não registrado): 0-1-0 (1 partida)\n',
    );
    expect(markdown).not.toMatch(/ {2}- Rai:/);
    expect(markdown).toContain(
      '- Por deck usado:\n  - Slimes: 3-1-0, 1 bye, 1 no show (4 partidas)',
    );
    expect(markdown).toContain('### Copa Slime — 2026-11-20');
    // O código da lista nunca sai.
    expect(markdown).not.toContain('SEGREDO');
  });

  it('nomes dos oponentes: só aparecem quando a opção está ligada', () => {
    const names = ['Ana Souza', 'Bruno Lima', 'Carla Dias'];
    const off = buildClaudePack(input({ tournaments: [tournament()] })).markdown;
    for (const name of names) expect(off).not.toContain(name);
    const on = buildClaudePack(
      input({
        tournaments: [tournament()],
        options: { ...DEFAULT_CLAUDE_PACK_OPTIONS, includeOpponentNames: true },
      }),
    ).markdown;
    for (const name of names.slice(0, 2)) expect(on).toContain(name);
  });

  it('wantlists e binders: textos existentes em blocos, com total', () => {
    let wantlist = createWantlist({ id: 'w1', name: 'Faltam', now: NOW });
    wantlist = addWant(wantlist, { cardId: card('Slime Eruption').id, name: 'Slime Eruption' }, 2);
    wantlist = addWant(wantlist, { cardId: 'zzzzzzzzzz', name: 'Sumida' }, 1);
    let binder = createBinder({ id: 'b1', name: 'Coleção', now: NOW });
    const eruption = card('Slime Eruption');
    binder = addToBinder(
      binder,
      { cardId: eruption.id, editionId: eruption.editions[0]!.id, name: eruption.name },
      3,
    );
    const { markdown, warnings } = buildClaudePack(
      input({ wantlists: [wantlist], binders: [binder] }),
    );
    expect(markdown).toContain('## Wantlists (1)\n\n### Faltam — 3 cartas');
    expect(fencedAfter(markdown, '### Faltam')).toContain('2 Slime Eruption');
    expect(markdown).toContain('- Sumida (fora do catálogo)');
    expect(markdown).toContain('## Binders (1)\n\n### Coleção — 3 cartas');
    expect(fencedAfter(markdown, '### Coleção')).toMatch(/^Coleção\n\n3 Slime Eruption \[/);
    expect(warnings.map((w) => w.message)).toEqual([
      'Wantlist "Faltam": fora do catálogo, exportadas pelo nome salvo: Sumida',
    ]);
  });

  it('sem preços nem códigos de lista: nada de "$" nem "GADB1"', () => {
    const { markdown } = buildClaudePack(input({ decks: [silvie], tournaments: [tournament()] }));
    expect(markdown).not.toContain('GADB1');
    expect(markdown).not.toContain('$');
  });

  it('determinístico, em en e pt-BR', () => {
    for (const locale of ['en', 'pt-BR'] as Locale[]) {
      const make = () =>
        buildClaudePack(input({ decks: [silvie, silvie], tournaments: [tournament()], locale }))
          .markdown;
      expect(make()).toBe(make());
    }
    const english = buildClaudePack(input({ decks: [silvie], locale: 'en' })).markdown;
    expect(english).toStartWith('# Archivist — package for Claude\nGenerated on 2026-12-04');
    expect(english).toContain('## How to read and return lists');
    expect(english).toContain('Validation: ');
  });

  it('decks na ordem recebida', () => {
    const other = { ...silvie, id: 'b', name: 'Segundo' };
    const { markdown } = buildClaudePack(input({ decks: [other, silvie] }));
    expect(markdown.indexOf('### Segundo')).toBeLessThan(markdown.indexOf('### Silvie Slimes'));
  });
});
