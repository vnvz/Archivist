import { describe, expect, it } from 'bun:test';
import validationCards from '../../test/fixtures/validation-cards.json';
import type { CatalogCard } from './card';
import {
  DEFAULT_TIERS,
  TIERS_MAX,
  UNRANKED,
  addTier,
  addTierItems,
  allTierItems,
  contrastRatio,
  countTierItems,
  createTierlist,
  duplicateTierlist,
  locateItem,
  moveTier,
  moveTierItem,
  normalizeTierColor,
  removeTier,
  removeTierItem,
  renameTierlist,
  resetTierPlacements,
  setTierItemEdition,
  tierTextColor,
  updateTier,
  type Tierlist,
} from './tierlist';

const cards = validationCards as unknown as CatalogCard[];
const champions = cards.filter((c) => c.types.includes('CHAMPION')).slice(0, 6);
const refs = champions.map((c) => ({ cardId: c.id, name: c.name }));
const [a, b, c, d] = refs.map((r) => r.cardId) as [string, string, string, string];

const base = (): Tierlist =>
  addTierItems(
    createTierlist({
      id: 'tl',
      name: 'Champions',
      subject: { kind: 'champions', filter: null },
      now: '2026-11-24T00:00:00Z',
    }),
    refs,
  ).tierlist;

/** Cada carta exatamente uma vez. */
function assertUnique(tierlist: Tierlist) {
  const ids = allTierItems(tierlist).map((i) => i.cardId);
  expect(new Set(ids).size).toBe(ids.length);
}

describe('tierlist: criação e itens', () => {
  it('cria com S, A, B, C, D vazios e itens em "Sem tier"', () => {
    const tl = base();
    expect(tl.tiers.map((t) => t.label)).toEqual(['S', 'A', 'B', 'C', 'D']);
    expect(tl.unranked.map((i) => i.cardId)).toEqual(refs.map((r) => r.cardId));
    expect(Object.keys(tl.placements)).toEqual(DEFAULT_TIERS.map((t) => t.id));
    expect(countTierItems(tl)).toBe(6);
  });

  it('acrescentar pelo filtro não duplica (nem o que já está num tier)', () => {
    let tl = moveTierItem(base(), a!, 't1');
    const result = addTierItems(tl, [refs[0]!, refs[1]!, { cardId: 'novacarta0', name: 'Nova' }]);
    tl = result.tierlist;
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(2);
    assertUnique(tl);
    expect(countTierItems(tl)).toBe(7);
  });

  it('remover e escolher edição', () => {
    let tl = removeTierItem(base(), b!);
    expect(locateItem(tl, b!)).toBeNull();
    tl = setTierItemEdition(tl, a!, champions[0]!.editions[0]!.id);
    expect(tl.unranked[0]!.editionId).toBe(champions[0]!.editions[0]!.id);
  });
});

describe('tierlist: mover e reordenar', () => {
  it('move para um tier na posição pedida; mover na mesma lista reordena', () => {
    let tl = base();
    tl = moveTierItem(tl, a!, 't1');
    tl = moveTierItem(tl, b!, 't1');
    tl = moveTierItem(tl, c!, 't1', 0);
    expect(tl.placements['t1']!.map((i) => i.cardId)).toEqual([c, a, b]);
    tl = moveTierItem(tl, b!, 't1', 1);
    expect(tl.placements['t1']!.map((i) => i.cardId)).toEqual([c, b, a]);
    expect(locateItem(tl, b!)).toEqual({ tier: 't1', index: 1 });
    assertUnique(tl);
  });

  it('entre tiers e de volta para "Sem tier"; posição fora do intervalo vai para o fim', () => {
    let tl = moveTierItem(base(), a!, 't2', 99);
    tl = moveTierItem(tl, a!, 't3');
    expect(tl.placements['t2']).toEqual([]);
    expect(locateItem(tl, a!)?.tier).toBe('t3');
    tl = moveTierItem(tl, a!, UNRANKED, 0);
    expect(tl.unranked[0]!.cardId).toBe(a);
    assertUnique(tl);
  });

  it('tier desconhecido é erro; carta ausente não muda nada', () => {
    const tl = base();
    expect(() => moveTierItem(tl, a!, 'nada')).toThrow();
    expect(moveTierItem(tl, 'naoexiste0', 't1')).toBe(tl);
  });

  it('redefinir: tudo volta para "Sem tier", na ordem de exibição', () => {
    let tl = moveTierItem(base(), d!, 't1');
    tl = moveTierItem(tl, c!, 't2');
    tl = resetTierPlacements(tl);
    expect(tl.unranked.slice(0, 2).map((i) => i.cardId)).toEqual([d, c]);
    expect(Object.values(tl.placements).every((items) => items.length === 0)).toBe(true);
    assertUnique(tl);
  });
});

describe('tierlist: tiers', () => {
  it('acrescentar, renomear, recolorir e reordenar', () => {
    let tl = addTier(base(), 'F', '#808080');
    expect(tl.tiers.at(-1)).toEqual({ id: 't6', label: 'F', color: '#808080' });
    tl = updateTier(tl, 't6', { label: '  Fraco ', color: '#ABC' });
    expect(tl.tiers.at(-1)).toMatchObject({ label: 'Fraco', color: '#aabbcc' });
    tl = moveTier(tl, 't6', 0);
    expect(tl.tiers[0]!.id).toBe('t6');
  });

  it('excluir tier: itens vão para o fim de "Sem tier"', () => {
    let tl = moveTierItem(base(), a!, 't1');
    tl = moveTierItem(tl, b!, 't1');
    tl = removeTier(tl, 't1');
    expect(tl.tiers.some((t) => t.id === 't1')).toBe(false);
    expect('t1' in tl.placements).toBe(false);
    expect(tl.unranked.slice(-2).map((i) => i.cardId)).toEqual([a, b]);
    assertUnique(tl);
  });

  it('limites: no máximo 10 tiers, ao menos 1; rótulo de até 12 caracteres', () => {
    let tl = base();
    while (tl.tiers.length < TIERS_MAX) tl = addTier(tl, 'X', '#000');
    expect(() => addTier(tl, 'Y', '#000')).toThrow();
    for (const tier of tl.tiers.slice(1)) tl = removeTier(tl, tier.id);
    expect(() => removeTier(tl, tl.tiers[0]!.id)).toThrow();
    expect(() => updateTier(tl, tl.tiers[0]!.id, { label: 'x'.repeat(13) })).toThrow();
    expect(() => updateTier(tl, tl.tiers[0]!.id, { label: '   ' })).toThrow();
  });

  it('id novo nunca repete um existente', () => {
    let tl = removeTier(base(), 't2');
    tl = addTier(tl, 'N', '#123456');
    tl = addTier(tl, 'M', '#123456');
    expect(new Set(tl.tiers.map((t) => t.id)).size).toBe(tl.tiers.length);
  });
});

describe('tierlist: cores', () => {
  it('normaliza #RGB e maiúsculas; rejeita o resto', () => {
    expect(normalizeTierColor('#FfF')).toBe('#ffffff');
    expect(normalizeTierColor(' #12AB9f ')).toBe('#12ab9f');
    expect(() => normalizeTierColor('red')).toThrow();
    expect(() => normalizeTierColor('#12345')).toThrow();
  });

  it('texto preto ou branco com contraste de ao menos 4,5:1 em qualquer cor', () => {
    expect(tierTextColor('#ff7f7f')).toBe('#000000');
    expect(tierTextColor('#1a1a5e')).toBe('#ffffff');
    for (let v = 0; v <= 255; v += 5) {
      const hex = v.toString(16).padStart(2, '0');
      for (const color of [`#${hex}${hex}${hex}`, `#${hex}0000`, `#00${hex}00`, `#0000${hex}`]) {
        expect(contrastRatio(color, tierTextColor(color))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('tierlist: nome e cópia', () => {
  it('renomear valida; duplicar zera a revisão e copia tudo', () => {
    expect(() => renameTierlist(base(), '  ')).toThrow();
    const tl = moveTierItem(base(), a!, 't1');
    const copy = duplicateTierlist(
      { ...tl, revision: 7 },
      { id: 'copy', name: 'Cópia', now: '2026-11-25T00:00:00Z' },
    );
    expect(copy).toMatchObject({ id: 'copy', name: 'Cópia', revision: 0 });
    expect(copy.placements['t1']).toEqual(tl.placements['t1']);
  });
});
