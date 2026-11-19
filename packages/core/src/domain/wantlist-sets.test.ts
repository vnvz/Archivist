import { describe, expect, it } from 'bun:test';
import cardsFixture from '../../test/fixtures/wantlist-set-cards.json';
import {
  countWantLines,
  exportWantlistText,
  wantDisplayEntries,
  wantLines,
} from '../interchange/wantlist-text';
import { zoneStats } from '../stats/deck-stats';
import type { CardSet, CatalogCard } from './card';
import { addWant, createWantlist, type WantEntry, type Wantlist } from './wantlist';
import { editionInSet, wantDisplayEdition, wantMatchesSet, wantlistSets } from './wantlist-sets';

// Cartas reais do snapshot de 2026-11-18 (ver test/fixtures/README.md).
const cards = cardsFixture as unknown as CatalogCard[];
const byId = new Map(cards.map((c) => [c.id, c]));
const getCard = (id: string) => byId.get(id);
const card = (name: string) => {
  const found = cards.find((c) => c.name === name);
  if (!found) throw new Error(`carta ausente da fixture: ${name}`);
  return found;
};
const setOf = (id: string): CardSet => {
  for (const c of cards) for (const e of c.editions) if (e.set.id === id) return e.set;
  throw new Error(`coleção ausente da fixture: ${id}`);
};

// Coleções (set.id da API).
const DOA_ALTER = '0ytSM0g3IQ';
const DOA_1ST = 'qJQf0KvMlM';
const RDOA = '09586547ee';
const P24 = 'muw6lmtzwg';
const P25 = '14be18b93e';
const RDOPD = 'f2c0af1699';
const DTR = 'f539744941'; // nenhuma carta da fixture tem edição em DTR
const HVN = '67uvnnrprp'; // só Break Apart, que não está na wantlist dos testes de texto

const HORN = card('Horn of Beastcalling');
const HORN_DOA_ALTER = '9pcx7uycha';

const NOW = '2026-11-19T10:00:00.000Z';
const empty = () => createWantlist({ id: 'w1', name: 'Trocas', now: NOW });
const want = (c: CatalogCard, editionId: string | null = null, quantity = 1): WantEntry => ({
  cardId: c.id,
  editionId,
  quantity,
  nameSnapshot: c.name,
  note: '',
});

describe('wantMatchesSet', () => {
  it('qualquer versão: Horn of Beastcalling aparece em DOA Alter, DOA 1st e RDOA', () => {
    const any = want(HORN);
    expect(wantMatchesSet(any, HORN, DOA_ALTER)).toBe(true);
    expect(wantMatchesSet(any, HORN, DOA_1ST)).toBe(true);
    expect(wantMatchesSet(any, HORN, RDOA)).toBe(true);
    expect(wantMatchesSet(any, HORN, DTR)).toBe(false);
  });

  it('versão fixada (DOA Alter): só aparece na coleção dessa versão', () => {
    const pinned = want(HORN, HORN_DOA_ALTER);
    expect(wantMatchesSet(pinned, HORN, DOA_ALTER)).toBe(true);
    expect(wantMatchesSet(pinned, HORN, DOA_1ST)).toBe(false);
    expect(wantMatchesSet(pinned, HORN, RDOA)).toBe(false);
  });

  it('carta fora do catálogo ou versão que o catálogo não tem: nunca entra', () => {
    expect(wantMatchesSet(want(HORN), undefined, DOA_ALTER)).toBe(false);
    expect(wantMatchesSet(want(HORN, 'versao-removida'), HORN, DOA_ALTER)).toBe(false);
  });
});

describe('editionInSet', () => {
  it('usa a edição padrão quando ela é da coleção', () => {
    // Allen tem duas edições em DOA Alter (016, raridades 1 e 7); a padrão é a c18c9htu9a.
    expect(editionInSet(card('Allen, Beast Beckoner'), DOA_ALTER)?.id).toBe('c18c9htu9a');
  });

  it('senão, a de menor número de colecionador (numérico)', () => {
    // Dissuading Halt em P25: 041 e 018; padrão em ReC-IDY.
    expect(editionInSet(card('Dissuading Halt'), P25)?.collectorNumber).toBe('018');
    // Another Beginning (padrão nulo na API ⇒ primeira edição, ReC-BRV): P25 151 e 149.
    expect(editionInSet(card('Another Beginning'), P25)?.collectorNumber).toBe('149');
  });

  it('mesmo número: desempata pelo número completo e depois pelo id', () => {
    // Break Apart em RDOPD: 048B, 048A, 048C (pelo id sozinho seria 048B).
    expect(editionInSet(card('Break Apart'), RDOPD)?.collectorNumber).toBe('048A');
    // Academy Guide em P24: duas edições 120 ⇒ menor id (tTFFH1OnSO < x99w8eraxx).
    expect(editionInSet(card('Academy Guide'), P24)?.id).toBe('tTFFH1OnSO');
  });

  it('sem edição na coleção: null', () => {
    expect(editionInSet(HORN, DTR)).toBeNull();
  });
});

describe('wantDisplayEdition', () => {
  it('qualquer versão com filtro: edição da coleção; sem filtro: a padrão', () => {
    expect(wantDisplayEdition(want(HORN), HORN, RDOA)?.set.id).toBe(RDOA);
    expect(wantDisplayEdition(want(HORN), HORN, null)?.id).toBe(HORN_DOA_ALTER);
  });

  it('versão fixada: sempre ela (com filtro de outra coleção, nada)', () => {
    expect(wantDisplayEdition(want(HORN, HORN_DOA_ALTER), HORN, DOA_ALTER)?.id).toBe(
      HORN_DOA_ALTER,
    );
    expect(wantDisplayEdition(want(HORN, HORN_DOA_ALTER), HORN, RDOA)).toBeNull();
  });
});

describe('wantlistSets', () => {
  const list = (...entries: WantEntry[]): Wantlist => ({ ...empty(), entries });

  it('só coleções que atendem alguma carta, da mais recente à mais antiga', () => {
    const sets = wantlistSets(list(want(HORN, HORN_DOA_ALTER), want(card('Break Apart'))), getCard);
    // Horn fixada: só DOA Alter. Break Apart em qualquer versão: HVN, RDOPD e P26.
    // P26 vem com releaseDate 1970-01-01 na API: fica no fim (data não é corrigida).
    expect(sets.map((s) => s.prefix)).toEqual(['RDOPD', 'HVN', 'DOA Alter', 'P26']);
  });

  it('ignora cartas fora do catálogo e versões que o catálogo não tem', () => {
    const missing: WantEntry = { ...want(HORN), cardId: 'fora-do-catalogo' };
    expect(wantlistSets(list(missing, want(HORN, 'versao-removida')), getCard)).toEqual([]);
  });

  it('wantlist vazia: nenhuma coleção', () => {
    expect(wantlistSets(empty(), getCard)).toEqual([]);
  });
});

describe('linhas, texto, contagem e raridade com filtro', () => {
  const wantlist = [
    (w: Wantlist) => addWant(w, { cardId: HORN.id, name: HORN.name }, 2),
    (w: Wantlist) =>
      addWant(w, { cardId: HORN.id, name: HORN.name, editionId: HORN_DOA_ALTER }, 1, 'Foil'),
    (w: Wantlist) => addWant(w, { cardId: card('Academy Guide').id, name: 'Academy Guide' }, 3),
    (w: Wantlist) => ({ ...w, entries: [...w.entries, { ...want(HORN), cardId: 'fora' }] }),
  ].reduce((w, step) => step(w), empty());

  it('sem filtro: tudo, como antes', () => {
    const lines = wantLines(wantlist, getCard, 'pt-BR');
    expect(lines).toHaveLength(4);
    expect(countWantLines(lines)).toBe(7);
  });

  it('RDOA: só Horn em qualquer versão, com a arte de RDOA', () => {
    const lines = wantLines(wantlist, getCard, 'pt-BR', setOf(RDOA));
    expect(lines.map((l) => [l.name, l.entry.editionId, l.displayEdition?.id])).toEqual([
      ['Horn of Beastcalling', null, 'W8TEGvmIO3'],
    ]);
    expect(countWantLines(lines)).toBe(2);
  });

  it('DOA Alter: Horn em qualquer versão e a fixada', () => {
    const lines = wantLines(wantlist, getCard, 'pt-BR', setOf(DOA_ALTER));
    expect(lines.map((l) => l.versionLabel)).toEqual([null, 'DOA Alter #068']);
    expect(countWantLines(lines)).toBe(3);
  });

  it('raridade usa a edição exibida (a mesma da arte)', () => {
    const rarities = (set: CardSet | null) =>
      zoneStats(wantDisplayEntries(wantLines(wantlist, getCard, 'pt-BR', set)), getCard).rarities;
    // Sem filtro: Horn pela padrão (DOA Alter, 3), Academy Guide pela padrão (ALC, 4);
    // a carta fora do catálogo não tem raridade.
    expect(rarities(null)).toEqual([
      { value: '3', count: 3 },
      { value: '4', count: 3 },
    ]);
    // RDOA: Horn pela edição de RDOA (raridade 4).
    expect(rarities(setOf(RDOA))).toEqual([{ value: '4', count: 2 }]);
    // P24: Academy Guide pela 120 de menor id (tTFFH1OnSO, raridade 9).
    expect(rarities(setOf(P24))).toEqual([{ value: '9', count: 3 }]);
  });

  it('texto: cabeçalho com o prefixo; linhas no formato de sempre', () => {
    expect(exportWantlistText(wantlist, getCard, 'pt-BR', setOf(DOA_ALTER))).toBe(
      'Trocas · DOA Alter\n\n2 Horn of Beastcalling\n1 Horn of Beastcalling [DOA Alter #068] (Foil)\n',
    );
    expect(exportWantlistText(wantlist, getCard, 'pt-BR', setOf(HVN))).toBe('');
    expect(exportWantlistText(wantlist, getCard, 'pt-BR').startsWith('Trocas\n\n')).toBe(true);
  });
});
