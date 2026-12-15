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
  return shelfMark(deck.format.slice(0, 3).toUpperCase(), deck.id, champion);
}

/**
 * O mesmo número de chamada nas fichas de wantlist, Binder e tierlist: o código da coleção
 * (`m.deckList.callCodes`), a primeira palavra do nome e o número estável derivado do id.
 */
export function listCallNumber(code: string, id: string, name: string): string {
  return shelfMark(code, id, name);
}

function shelfMark(code: string, id: string, word: string | undefined): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const first = (word?.split(/[\s,]+/)[0] ?? '').toUpperCase().slice(0, 8);
  return [code, first, String(hash % 10000).padStart(4, '0')].filter(Boolean).join(' · ');
}

/**
 * "Nome do Champion · Classe" nos cartões de deck. Espaços sem quebra em volta do ponto: a
 * classe nunca começa uma linha sozinha ("· Tamer") nem o ponto termina uma.
 */
export function championLine(champion: {
  readonly name: string;
  readonly classes?: string | null;
}): string {
  return champion.classes ? `${champion.name}\u00a0·\u00a0${champion.classes}` : champion.name;
}
