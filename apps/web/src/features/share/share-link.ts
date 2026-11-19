import { encodeDeckCode, type Deck } from '@ga-deckbuilder/core';

/**
 * Link de compartilhamento: `…/#/share/<código do deck>`. O deck inteiro vai
 * no próprio link (código `GADB1`, `docs/IMPORT-EXPORT.md`): nada é guardado
 * em servidor, funciona sem conta e o link nunca "expira". Notas do deck não
 * entram (como no código).
 *
 * O código é codificado para URL uma vez; `;` e `,` (separadores do código)
 * ficam legíveis, já que são válidos no fragmento e deixam o link mais curto.
 */
export function shareFragment(code: string): string {
  return encodeURIComponent(code).replace(/%3B/g, ';').replace(/%2C/g, ',');
}

export function shareUrl(deck: Deck, base = `${location.origin}${location.pathname}`): string {
  return `${base}#/share/${shareFragment(encodeDeckCode(deck))}`;
}
