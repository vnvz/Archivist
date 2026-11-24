import { describe, expect, it } from 'bun:test';
import printFixture from '../../test/fixtures/print-cards.json';
import validationCards from '../../test/fixtures/validation-cards.json';
import type { CatalogCard } from '../domain/card';
import {
  addTier,
  addTierItems,
  createTierlist,
  moveTierItem,
  setTierItemEdition,
  type Tierlist,
} from '../domain/tierlist';
import {
  buildTierlistFromCode,
  decodeTierlistCode,
  encodeTierlistCode,
  isTierlistCode,
  tierlistText,
} from './tierlist-code';

const cards = [
  ...(validationCards as unknown as CatalogCard[]),
  ...(printFixture as unknown as CatalogCard[]),
];
const byId = new Map(cards.map((c) => [c.id, c]));
const getCard = (id: string) => byId.get(id);
const champions = cards.filter((c) => c.types.includes('CHAMPION')).slice(0, 5);
const zander = cards.find((c) => c.name === 'Zander, Deft Executor')!;

function sample(name = 'Champions: Fire; Wind, & "outros" 100%'): Tierlist {
  let tl = createTierlist({
    id: 'tl',
    name,
    subject: { kind: 'champions', filter: null },
    now: '2026-11-24T00:00:00Z',
  });
  tl = addTierItems(
    tl,
    [...champions, zander].map((c) => ({ cardId: c.id, name: c.name })),
  ).tierlist;
  tl = moveTierItem(tl, champions[0]!.id, 't1');
  tl = moveTierItem(tl, champions[1]!.id, 't1');
  tl = moveTierItem(tl, zander.id, 't3');
  tl = setTierItemEdition(tl, zander.id, zander.editions[1]!.id);
  return addTier(tl, 'Top; 1:2,3', '#123abc');
}

describe('código GATL1', () => {
  it('ida e volta preserva nome, tiers (rótulo, cor, ordem), itens, edição e "Sem tier"', () => {
    const original = sample();
    const code = encodeTierlistCode(original);
    expect(isTierlistCode(code)).toBe(true);
    expect(code.startsWith('GATL1;')).toBe(true);
    const decoded = decodeTierlistCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const { tierlist, unknown } = buildTierlistFromCode(decoded.value, getCard, {
      id: 'copia',
      now: '2026-11-25T00:00:00Z',
    });
    expect(unknown).toBe(0);
    expect(tierlist.name).toBe(original.name);
    expect(tierlist.subject.kind).toBe('champions');
    expect(tierlist.tiers.map((t) => [t.label, t.color])).toEqual(
      original.tiers.map((t) => [t.label, t.color]),
    );
    const ids = (tl: Tierlist) =>
      tl.tiers.map((t) => (tl.placements[t.id] ?? []).map((i) => i.cardId));
    expect(ids(tierlist)).toEqual(ids(original));
    expect(tierlist.unranked.map((i) => i.cardId)).toEqual(original.unranked.map((i) => i.cardId));
    const zanderItem = tierlist.placements['t3']![0]!;
    expect(zanderItem).toEqual({
      cardId: zander.id,
      nameSnapshot: zander.name,
      editionId: zander.editions[1]!.id,
    });
  });

  it('caracteres especiais no nome e no rótulo não quebram o código', () => {
    const code = encodeTierlistCode(sample('a;b,c:d*e~f%g\'h"i'));
    const decoded = decodeTierlistCode(code);
    expect(decoded.ok && decoded.value.name).toBe('a;b,c:d*e~f%g\'h"i');
    expect(decoded.ok && decoded.value.tiers.at(-1)!.label).toBe('Top; 1:2,3');
  });

  it('código truncado ou inválido é recusado inteiro (nada adivinhado)', () => {
    const code = encodeTierlistCode(sample());
    expect(decodeTierlistCode(code.slice(0, code.length - 7)).ok).toBe(false);
    expect(decodeTierlistCode('GADB1;x;STANDARD').ok).toBe(false);
    expect(decodeTierlistCode('GATL1;Nome;x;Tff0000S:').ok).toBe(false);
    expect(decodeTierlistCode('GATL1;Nome;h').ok).toBe(false);
    expect(decodeTierlistCode('GATL1;Nome;h;Tzzzzz0S:').ok).toBe(false);
    expect(decodeTierlistCode('GATL1;%E0%A4%A;h;Tff0000S:').ok).toBe(false);
    expect(decodeTierlistCode('GATL1;Nome;h;Tff0000S:curto').ok).toBe(false);
  });

  it('carta fora do catálogo fica (uuid como nome); repetida, só a primeira; edição alheia vira padrão', () => {
    const code = `GATL1;X;c;Tff0000S:naoexiste1,${zander.id}*${champions[0]!.editions[0]!.id};Tffff00A:${zander.id}`;
    const decoded = decodeTierlistCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const { tierlist, unknown } = buildTierlistFromCode(decoded.value, getCard, {
      id: 'x',
      now: '2026-11-24T00:00:00Z',
    });
    expect(unknown).toBe(1);
    expect(tierlist.placements['t1']!.map((i) => [i.cardId, i.nameSnapshot, i.editionId])).toEqual([
      ['naoexiste1', 'naoexiste1', null],
      [zander.id, zander.name, null],
    ]);
    expect(tierlist.placements['t2']).toEqual([]);
  });
});

describe('texto da tierlist', () => {
  it('uma linha por tier; "Sem tier" só quando pedido', () => {
    const tl = sample('Teste');
    const text = tierlistText(tl, (i) => i.nameSnapshot, {
      includeUnranked: false,
      unrankedLabel: 'Sem tier',
    });
    const lines = text.split('\n');
    expect(lines[0]).toBe('Teste');
    expect(lines[2]).toBe(`S: ${champions[0]!.name}, ${champions[1]!.name}`);
    expect(lines[3]).toBe('A:');
    expect(text.includes('Sem tier')).toBe(false);
    expect(
      tierlistText(tl, (i) => i.nameSnapshot, { includeUnranked: true, unrankedLabel: 'Sem tier' }),
    ).toContain('Sem tier: ');
  });
});
