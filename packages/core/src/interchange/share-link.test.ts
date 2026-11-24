import { describe, expect, it } from 'bun:test';
import rulesetsFixture from '../../../gatcg-api/test/fixtures/decklist-rulesets.json';
import catalogFixture from '../../test/fixtures/import-catalog.json';
import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard } from '../domain/card';
import { createCardLookup } from './card-lookup';
import { buildImportedDeck, omnidexSections, parseOmnidexText } from './omnidex-text';
import { embedSnippets, escapeHtml, featuredChampion, shareSummary } from './share-link';

const cards = catalogFixture as unknown as CatalogCard[];
const byId = new Map(cards.map((c) => [c.id, c]));
const getCard = (id: string) => byId.get(id);
const silvie = await Bun.file(
  new URL('../../test/fixtures/omnidex/silvie-slime.standard.txt', import.meta.url),
).text();
const { deck } = buildImportedDeck({
  preview: parseOmnidexText(
    silvie,
    createCardLookup(cards),
    omnidexSections(rulesetsFixture as unknown as Record<string, DeckRuleset>),
  ),
  choices: new Map(),
  id: 'x',
  name: 'Silvie <Slime> & "amigos"',
  format: 'STANDARD',
  now: '2026-11-24T00:00:00.000Z',
});

describe('shareSummary (deck real da fixture Silvie)', () => {
  it('Champion de maior nível, formato e contagens', () => {
    expect(featuredChampion(deck, getCard)?.level).toBe(3);
    const { title, description } = shareSummary(deck, getCard, 'Standard');
    expect(title).toBe('Silvie <Slime> & "amigos"');
    expect(description).toMatch(/^Silvie, [^·]+ · Standard · Main 60 · Material 12$/);
  });

  it('sem catálogo: só formato e contagens; nome longo cortado com "…"', () => {
    const long = { ...deck, name: 'x'.repeat(200) };
    const { title, description } = shareSummary(long, () => undefined, 'Standard');
    expect(title).toHaveLength(120);
    expect(title.endsWith('…')).toBe(true);
    expect(description).toBe('Standard · Main 60 · Material 12');
  });
});

describe('escape e código para embutir', () => {
  it('escapeHtml cobre <, >, &, aspas e apóstrofo', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('HTML, Markdown e BBCode com título e URLs hostis', () => {
    const snippets = embedSnippets({
      title: 'Deck [top] <b>"x"</b>',
      imageUrl: 'https://img.example/a b(1).jpg',
      url: 'https://site.example/s/abcDEF1234',
    });
    expect(snippets.html).toBe(
      '<a href="https://site.example/s/abcDEF1234"><img src="https://img.example/a b(1).jpg" alt="Deck [top] &lt;b&gt;&quot;x&quot;&lt;/b&gt;" width="600" height="315"></a>',
    );
    expect(snippets.markdown).toBe(
      '[![Deck \\[top\\] <b>"x"</b>](https://img.example/a%20b%281%29.jpg)](https://site.example/s/abcDEF1234)',
    );
    expect(snippets.bbcode).toBe(
      '[url=https://site.example/s/abcDEF1234][img]https://img.example/a%20b(1).jpg[/img][/url]\n[url=https://site.example/s/abcDEF1234]Deck top <b>"x"</b>[/url]',
    );
  });
});
