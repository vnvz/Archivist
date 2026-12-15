import type { Deck } from '@ga-deckbuilder/core';

/**
 * "Número de chamada" decorativo da ficha do deck, como nos fichários de biblioteca:
 * formato, primeira palavra do Champion e um número estável derivado do id do deck. Não
 * carrega informação nova (fica oculto do leitor de tela).
 */
export function callNumber(
  deck: Pick<Deck, 'id' | 'format'>,
  champion: string | undefined,
): string {
  let hash = 0;
  for (const char of deck.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const code = deck.format.slice(0, 3).toUpperCase();
  const name = (champion?.split(/[\s,]+/)[0] ?? '').toUpperCase().slice(0, 8);
  return [code, name, String(hash % 10000).padStart(4, '0')].filter(Boolean).join(' · ');
}
