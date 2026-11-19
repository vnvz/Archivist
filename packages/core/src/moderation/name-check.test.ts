import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cardNamesFixture from '../../test/fixtures/card-names.json';
import { createDeck } from '../domain/deck';
import { renameDeck } from '../domain/deck-ops';
import { setFolder, setTags } from '../domain/deck-organize';
import { parseStoredDeck } from '../domain/deck-schema';
import { createWantlist } from '../domain/wantlist';
import { parseStoredWantlist } from '../domain/wantlist-repository';
import { assertNameAllowed, checkName, NameNotAllowedError } from './name-check';
import { STEMS, WORDS } from './terms';

const blocked = (text: string) => !checkName(text).ok;

describe('checkName: termos bloqueados', () => {
  it('inglês', () => {
    for (const name of ['Fuck this deck', 'Bitch', 'shit list', 'Asshole aggro', 'Cunt']) {
      expect(blocked(name), name).toBe(true);
    }
  });

  it('português', () => {
    for (const name of [
      'Porra',
      'Deck de merda',
      'Caralho',
      'Filho da puta',
      'Vai tomar no cu',
      'fdp',
    ]) {
      expect(blocked(name), name).toBe(true);
    }
  });

  it('ofensas a grupos', () => {
    for (const name of ['nigger', 'Faggot', 'Viado', 'retardado']) {
      expect(blocked(name), name).toBe(true);
    }
  });

  it('todos os termos da lista são bloqueados sozinhos (a lista não tem erros de digitação)', () => {
    for (const term of [...WORDS, ...STEMS]) expect(blocked(term), term).toBe(true);
  });
});

describe('checkName: evasão', () => {
  const cases: [string, string][] = [
    ['maiúsculas', 'FuCk'],
    ['acentos', 'Pórrá'],
    ['acento combinado', 'merdá'],
    ['leetspeak 0/1/3/4/5/@/$', 'sh1t'],
    ['leetspeak com @', 'c@r@lho'],
    ['leetspeak com $', 'a$$hole'],
    ['leetspeak 3 e 4', 'p0rr4'],
    ['1 lido como l', 'bu11shit'],
    ['pontos entre as letras', 'f.u.c.k'],
    ['espaços entre as letras', 'p u t a'],
    ['hífens e sublinhados', 'c-a-r-a-l-h-o'],
    ['letras repetidas', 'fuuuuuck'],
    ['letras repetidas (pt)', 'merdaaaa'],
    ['dentro de outra palavra (stem)', 'motherfucker'],
    ['stem partido por separador', 'fu.ck'],
    ['largura total (NFKC)', 'ｆｕｃｋ'],
    ['cirílico parecido', 'fuсk'], // "с" cirílico
    ['grego parecido', 'ρorra'], // "ρ" grego
    ['emoji em volta', '🔥 merda 🔥'],
  ];
  for (const [label, name] of cases) {
    it(label, () => expect(blocked(name), name).toBe(true));
  }
});

describe('checkName: falsos positivos (Scunthorpe)', () => {
  const legit = [
    'Scunthorpe',
    'Assassin',
    'Classic Assassin',
    'Cocktail Party',
    'Peacock',
    'Hancock',
    'Dickens',
    'Cumulus',
    'Shiitake',
    'Mishit',
    'Therapist',
    'Grape',
    'Drape',
    'Analysis',
    'Puttanesca',
    'Disputa',
    'Computador',
    'Reputação',
    'Merdano',
    'Coonhound',
    'Raccoon',
    'Spice',
    'Bitcoin',
    'Bastardo Sword', // português/italiano, só "bastard" isolado é bloqueado
    'Cuzco',
    'Cumbia',
    'Escrotal',
    'Corneta',
    'Picolé',
    'Pintor',
    'Piranha',
    'Veado',
    'Inferno',
    'Burro',
    'Gay pride',
    'Lésbica',
    'Bissexual',
    'Trans',
    'Deck 4 fun',
    'Top 8 list',
    '1st place',
    'Wow!',
    '$$$ budget',
    '@home',
    'Mono Fire',
    'Água e Fogo',
  ];
  for (const name of legit) {
    it(name, () => expect(checkName(name), name).toEqual({ ok: true }));
  }
});

/**
 * Nomes de todas as cartas, sets e Champions. Usa o snapshot local do servidor
 * quando existe (sempre a versão mais recente) e, no CI, a fixture extraída
 * dele (`test/fixtures/card-names.json`, origem e data no README).
 */
function catalogNames(): { names: string[]; champions: string[]; source: string } {
  const snapshotPath = fileURLToPath(
    new URL('../../../../apps/server/data/catalog-snapshot.json', import.meta.url),
  );
  if (existsSync(snapshotPath)) {
    const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as {
      version: string;
      cards: { name: string; types?: string[] }[];
    };
    const champions = snapshot.cards
      .filter((card) => card.types?.includes('CHAMPION'))
      .map((card) => card.name);
    return {
      names: [...snapshot.cards.map((card) => card.name), ...cardNamesFixture.setNames],
      champions,
      source: `snapshot ${snapshot.version}`,
    };
  }
  return {
    names: [...cardNamesFixture.cardNames, ...cardNamesFixture.setNames],
    champions: cardNamesFixture.championNames,
    source: `fixture ${cardNamesFixture.snapshotVersion}`,
  };
}

describe('checkName: catálogo', () => {
  const { names, champions, source } = catalogNames();

  it(`nenhum nome de carta ou set é bloqueado (${source})`, () => {
    expect(names.length).toBeGreaterThan(2000);
    const rejected = [...new Set(names)].filter(blocked);
    expect(rejected).toEqual([]);
  });

  it('nomes de deck comuns baseados nos Champions não são bloqueados', () => {
    const archetypes = ['Aggro', 'Control', 'Midrange', 'Combo', 'Tempo', 'Burn', 'Ramp', 'Budget'];
    const rejected: string[] = [];
    for (const champion of new Set(champions)) {
      const short = champion.split(',')[0]!.trim();
      for (const name of [champion, short, ...archetypes.map((a) => `${short} ${a}`)]) {
        if (blocked(name)) rejected.push(name);
      }
    }
    expect(rejected).toEqual([]);
  });

  it('a fixture continua batendo com o filtro (também roda no CI, sem snapshot)', () => {
    const rejected = cardNamesFixture.cardNames.filter(blocked);
    expect(rejected).toEqual([]);
  });
});

describe('assertNameAllowed', () => {
  it('lança erro com o campo, sem expor o termo', () => {
    try {
      assertNameAllowed('porra', 'wantlist');
      throw new Error('deveria ter lançado');
    } catch (error) {
      expect(error).toBeInstanceOf(NameNotAllowedError);
      expect((error as NameNotAllowedError).field).toBe('wantlist');
      expect((error as Error).message).not.toContain('porra');
    }
    expect(() => assertNameAllowed('Silvie Slime', 'deck')).not.toThrow();
  });
});

describe('dados já salvos', () => {
  it('decks, wantlists, pastas e tags antigos com nomes que hoje seriam bloqueados continuam carregando', () => {
    const now = '2026-11-01T00:00:00.000Z';
    const deck = setTags(
      setFolder(
        createDeck({ id: 'antigo', name: 'Porra Aggro', format: 'STANDARD', now }),
        'merda',
      ),
      ['shit'],
    );
    const parsed = parseStoredDeck(structuredClone(deck));
    expect(parsed).toEqual({ ok: true, deck, migrated: false });

    const wantlist = createWantlist({ id: 'w', name: 'Caralho', now });
    const parsedWants = parseStoredWantlist(structuredClone(wantlist));
    expect(parsedWants.ok && parsedWants.wantlist.name).toBe('Caralho');
  });

  it('as operações do domínio não bloqueiam (o filtro roda só ao editar, na interface)', () => {
    const deck = createDeck({ id: 'd', name: 'Porra', format: 'STANDARD', now: 'x' });
    expect(renameDeck(deck, 'Porra Aggro').name).toBe('Porra Aggro');
  });
});
