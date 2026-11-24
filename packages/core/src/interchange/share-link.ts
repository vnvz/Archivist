import type { CardId, CatalogCard } from '../domain/card';
import { countZone, type Deck } from '../domain/deck';

/**
 * Links curtos com prévia (spec 03; docs/IMPORT-EXPORT.md §3.2): título e
 * resumo que os apps de mensagem mostram, e os trechos para embutir a imagem
 * com o link em fóruns, blogs e Notion. Funções puras.
 */

export const SHARE_TITLE_MAX = 120;
export const SHARE_DESCRIPTION_MAX = 300;
/** Id curto gerado pelo banco: 10 caracteres base62. */
export const SHARE_ID_PATTERN = /^[0-9A-Za-z]{10}$/;

function clip(text: string, max: number): string {
  const value = text.trim().replace(/\s+/g, ' ');
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

/**
 * Champion de destaque: o de maior nível no Material Deck (empate: o primeiro
 * do deck). `null` sem Champion conhecido.
 */
export function featuredChampion(
  deck: Deck,
  getCard: (id: CardId) => CatalogCard | undefined,
): CatalogCard | null {
  let best: CatalogCard | null = null;
  for (const entry of deck.zones.material) {
    const card = getCard(entry.cardId);
    if (!card?.types.includes('CHAMPION')) continue;
    if (!best || (card.level ?? -1) > (best.level ?? -1)) best = card;
  }
  return best;
}

/** Título e resumo da prévia: "Champion · Formato · Main N · Material N". */
export function shareSummary(
  deck: Deck,
  getCard: (id: CardId) => CatalogCard | undefined,
  formatLabel: string,
): { readonly title: string; readonly description: string } {
  const champion = featuredChampion(deck, getCard);
  const parts = [
    champion?.name ?? null,
    formatLabel,
    `Main ${countZone(deck, 'main')}`,
    `Material ${countZone(deck, 'material')}`,
  ].filter((part): part is string => part !== null && part !== '');
  return {
    title: clip(deck.name, SHARE_TITLE_MAX),
    description: clip(parts.join(' · '), SHARE_DESCRIPTION_MAX),
  };
}

/** Escapa texto para HTML (conteúdo e atributos entre aspas). */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Texto entre colchetes no Markdown: escapa o que fecharia o texto do link. */
function markdownText(text: string): string {
  return text.replace(/[\\[\]]/g, (c) => `\\${c}`);
}

/** URL dentro de parênteses no Markdown (espaços e parênteses codificados). */
function markdownUrl(url: string): string {
  // `encodeURIComponent` não codifica parênteses, e um ")" fecharia o link.
  const codes: Record<string, string> = { '(': '%28', ')': '%29' };
  return url.replace(/[()\s]/g, (c) => codes[c] ?? encodeURIComponent(c));
}

/** BBCode não tem escape padrão: tira colchetes do texto, codifica-os na URL. */
function bbText(text: string): string {
  return text.replace(/[[\]]/g, '');
}
function bbUrl(url: string): string {
  return url.replace(/[[\]\s]/g, (c) => encodeURIComponent(c));
}

export interface EmbedInput {
  readonly title: string;
  readonly imageUrl: string;
  readonly url: string;
}

/** Trechos prontos com a imagem da prévia apontando para o link curto. */
export function embedSnippets({ title, imageUrl, url }: EmbedInput): {
  readonly html: string;
  readonly markdown: string;
  readonly bbcode: string;
} {
  return {
    html: `<a href="${escapeHtml(url)}"><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(title)}" width="600" height="315"></a>`,
    markdown: `[![${markdownText(title)}](${markdownUrl(imageUrl)})](${markdownUrl(url)})`,
    bbcode: `[url=${bbUrl(url)}][img]${bbUrl(imageUrl)}[/img][/url]\n[url=${bbUrl(url)}]${bbText(title)}[/url]`,
  };
}
