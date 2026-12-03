import { describe, expect, it } from 'bun:test';
import cardsFixture from '../../test/fixtures/catalog-cards.json';
import editionCards from '../../test/fixtures/catalog-edition-cards.json';
import { addToBinder, createBinder, mergeBinderEntries } from '../domain/binder';
import type { CatalogCard } from '../domain/card';
import { binderCsv, csvCell, detectBinderCsv, parseCsv } from './binder-csv';
import { binderImportEntries, exportBinderText, previewBinderImport } from './binder-text';
import { createCardLookup } from './card-lookup';

// Cartas reais (fixtures `catalog-cards.json` e `catalog-edition-cards.json`, ver README).
const cards = [
  ...(cardsFixture as unknown as CatalogCard[]),
  ...(editionCards as unknown as CatalogCard[]),
];
const byId = new Map(cards.map((c) => [c.id, c]));
const getCard = (id: string) => byId.get(id);
const lookup = createCardLookup(cards);
const NOW = '2026-12-03T00:00:00.000Z';

let binder = createBinder({ id: 'b1', name: 'Coleção', now: NOW });
binder = addToBinder(
  binder,
  { cardId: 'LMyKyVC2O9', editionId: 'eslfpwkkbb', name: 'Spirit of Fire', finish: 'foil' },
  3,
  'assinada; "rara"',
);
binder = addToBinder(
  binder,
  {
    cardId: 'm3zkl7lpvn',
    editionId: '8do76hac6o',
    name: 'Slime Eruption',
    finish: 'curio-foil',
    condition: 'LP',
  },
  2,
  '=HYPERLINK("x")',
);
binder = addToBinder(
  binder,
  { cardId: 'heq49UQGvQ', editionId: '437wrwhqq1', name: 'Aesan Protector' },
  1,
);

describe('texto do binder', () => {
  const text = exportBinderText(binder, getCard);

  it('uma entrada por linha: quantidade, nome, coleção/número, acabamento, condição e observação', () => {
    expect(text).toBe(
      'Coleção\n\n' +
        '1 Aesan Protector [DOA Alter #198] [Normal, NM]\n' +
        '2 Slime Eruption [ReC-SLM #021] [Curio Foil, LP] // =HYPERLINK("x")\n' +
        '3 Spirit of Fire [DOA Alter #001] [Foil, NM] // assinada; "rara"\n',
    );
  });

  it('ida e volta: a importação reconstrói as mesmas entradas', () => {
    const preview = previewBinderImport(text, lookup);
    expect(preview.format).toBe('text');
    expect(preview.title).toBe('Coleção');
    expect(preview.rows.every((r) => r.problem === null && !r.assumedEdition)).toBe(true);
    const rebuilt = mergeBinderEntries(
      createBinder({ id: 'b2', name: 'x', now: NOW }),
      binderImportEntries(preview, new Map()),
    );
    expect([...rebuilt.entries].sort((a, b) => a.cardId.localeCompare(b.cardId))).toEqual(
      [...binder.entries].sort((a, b) => a.cardId.localeCompare(b.cardId)),
    );
  });

  it('sem coleção: edição padrão, marcada como suposta; sem tags: Normal e NM', () => {
    const [row] = previewBinderImport('4 Spirit of Fire', lookup).rows;
    expect(row?.assumedEdition).toBe(true);
    expect(row?.request).toMatchObject({ quantity: 4, finish: 'normal', condition: 'NM' });
    expect(row?.edition?.id).toBe(byId.get('LMyKyVC2O9')?.defaultEditionId ?? 'missing');
  });

  it('nunca escolhe em silêncio: nome desconhecido, edição inexistente e linhas inválidas', () => {
    const preview = previewBinderImport(
      [
        'Minha pasta',
        '1 Spirit of Fyre',
        '1 Spirit of Fire [XYZ #999]',
        '0 Spirit of Fire',
        '1000 Spirit of Fire',
        '1 Spirit of Fire [DOA Alter #001] [Holo]',
        '1 Spirit of Fire [DOA Alter #001] [Mint]',
        'texto solto',
      ].join('\n'),
      lookup,
    );
    expect(preview.rows.map((r) => r.problem?.kind)).toEqual([
      'unknown-card',
      'unknown-edition',
      'invalid',
      'invalid',
      'invalid',
      'invalid',
      'invalid',
    ]);
    const unknown = preview.rows[0]?.problem;
    expect(unknown?.kind === 'unknown-card' && unknown.suggestions[0]?.name).toBe('Spirit of Fire');
    expect(
      preview.rows.slice(2).map((r) => r.problem?.kind === 'invalid' && r.problem.reason),
    ).toEqual(['quantity', 'quantity', 'tag', 'tag', 'format']);
    // Sem escolha do usuário, nada com problema entra.
    expect(binderImportEntries(preview, new Map())).toEqual([]);
    // Com a escolha (edição da carta certa), entra.
    const card = byId.get('LMyKyVC2O9');
    if (!card) throw new Error('fixture');
    expect(binderImportEntries(preview, new Map([[3, { card, editionId: 'gx83sfhvfi' }]]))).toEqual(
      [
        {
          cardId: 'LMyKyVC2O9',
          editionId: 'gx83sfhvfi',
          finish: 'normal',
          condition: 'NM',
          quantity: 1,
          nameSnapshot: 'Spirit of Fire',
          note: '',
        },
      ],
    );
  });
});

describe('CSV do binder', () => {
  it('BOM, cabeçalho fixo, \\r\\n, aspas RFC 4180 e proteção contra fórmula', () => {
    const csv = binderCsv(binder, getCard, { separator: ',', rarityLabel: (r) => `R${r}` });
    expect(
      csv.startsWith(
        '﻿quantity,name,set,set_code,number,rarity,finish,condition,note,card_id,edition_id\r\n',
      ),
    ).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"assinada; ""rara"""');
    expect(csv.split('\r\n')).toHaveLength(5);
  });

  it('csvCell: separador, aspas, quebras e início perigoso', () => {
    expect(csvCell('a;b', ';')).toBe('"a;b"');
    expect(csvCell('a;b', ',')).toBe('a;b');
    expect(csvCell('linha\nnova', ',')).toBe('"linha\nnova"');
    for (const start of ['=', '+', '-', '@', '\t', '\r']) {
      expect(csvCell(`${start}1`, ',').replace(/^"/, '').startsWith(`'${start}`)).toBe(true);
    }
    expect(csvCell('Café', ',')).toBe('Café');
  });

  it('parseCsv lê aspas, aspas duplicadas e quebra de linha dentro de aspas', () => {
    expect(parseCsv('﻿a;b\r\n"x;1";"di ""y"""\r\n"l1\nl2";z\r\n\r\n', ';')).toEqual([
      { line: 1, cells: ['a', 'b'] },
      { line: 2, cells: ['x;1', 'di "y"'] },
      { line: 3, cells: ['l1\nl2', 'z'] },
    ]);
  });

  it('separador detectado pelo cabeçalho; ida e volta com ; e com ,', () => {
    for (const separator of [',', ';'] as const) {
      const csv = binderCsv(binder, getCard, { separator });
      expect(detectBinderCsv(csv)).toBe(separator);
      const preview = previewBinderImport(csv, lookup);
      expect(preview.format).toBe('csv');
      expect(preview.rows.every((r) => r.problem === null)).toBe(true);
      const entries = binderImportEntries(preview, new Map());
      expect(entries.map((e) => e.note).sort()).toEqual([
        '',
        '=HYPERLINK("x")',
        'assinada; "rara"',
      ]);
      expect(entries.map((e) => e.finish).sort()).toEqual(['curio-foil', 'foil', 'normal']);
    }
  });

  it('sem ids: resolve por nome, set_code e número; raridade desempata', () => {
    const csv =
      'quantity,name,set_code,number,rarity,finish,condition\r\n' +
      '2,Dissuading Halt,P25,041,,foil,HP\r\n' +
      '1,Dissuading Halt,P25,,,normal,\r\n' +
      '1,Dissuading Halt,P25,,R6,normal,\r\n';
    const preview = previewBinderImport(csv, lookup, (r) => `R${r}`);
    expect(preview.rows[0]).toMatchObject({ edition: { id: 'tAWiDTqw9N' }, problem: null });
    expect(preview.rows[0]?.request).toMatchObject({
      finish: 'foil',
      condition: 'HP',
      quantity: 2,
    });
    // Duas edições P25 com a mesma raridade: ambígua, com as duas como opção.
    for (const row of preview.rows.slice(1)) {
      expect(row.problem?.kind).toBe('ambiguous-edition');
      expect(
        row.problem?.kind === 'ambiguous-edition' && row.problem.candidates.map((e) => e.id).sort(),
      ).toEqual(['G5AaW2kvvi', 'tAWiDTqw9N']);
    }
  });

  it('acabamento e condição desconhecidos no CSV: linha inválida', () => {
    const preview = previewBinderImport(
      'quantity;name;finish;condition\n1;Spirit of Fire;holo;NM\n1;Spirit of Fire;foil;mint\n1;;foil;NM\n',
      lookup,
    );
    expect(preview.rows.map((r) => r.problem?.kind === 'invalid' && r.problem.reason)).toEqual([
      'finish',
      'condition',
      'format',
    ]);
  });
});
