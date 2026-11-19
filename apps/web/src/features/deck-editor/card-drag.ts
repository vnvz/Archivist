import type { DragEvent } from 'react';
import type { CatalogCard, ZoneId } from '@ga-deckbuilder/core';

/**
 * Arrastar e soltar cartas no editor (API nativa do navegador, sem
 * dependências). É um atalho para mouse: os botões "+" e o seletor "Mover…"
 * continuam sendo o caminho por teclado e toque.
 *
 * O navegador não deixa ler os dados do arraste durante `dragover` (só ao
 * soltar), então a carta arrastada fica num estado do editor (`CardDrag`) e o
 * `dataTransfer` só leva um tipo próprio, para ignorar arrastes de fora (ex.:
 * arquivos ou texto).
 */
export const CARD_DRAG_TYPE = 'application/x-ga-deckbuilder-card';

export interface CardDrag {
  readonly cardId: string;
  readonly name: string;
  /** `null` se a carta saiu do catálogo e não está no catálogo atual. */
  readonly card: CatalogCard | null;
  /** Zona de origem; `null` = arrastada do catálogo (adiciona uma cópia). */
  readonly from: ZoneId | null;
}

/** Arrastes do catálogo copiam (adicionam); entre zonas, movem. */
export function dragEffect(drag: CardDrag): 'copy' | 'move' {
  return drag.from === null ? 'copy' : 'move';
}

export function beginCardDrag(event: DragEvent, drag: CardDrag): void {
  const transfer = event.dataTransfer;
  // A imagem da carta é arrastável por padrão: o evento sobe até o item e
  // substitui o que o navegador colocaria (URL da imagem).
  transfer.clearData();
  transfer.setData(CARD_DRAG_TYPE, drag.cardId);
  transfer.effectAllowed = dragEffect(drag);
}

/** O arraste em andamento é uma carta deste app? */
export function isCardDrag(event: DragEvent): boolean {
  return event.dataTransfer.types.includes(CARD_DRAG_TYPE);
}
