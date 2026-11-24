import { getDefaultEdition, type CardId, type CatalogCard, type EditionId } from '../domain/card';
import { compareCardsInZone } from '../domain/card-order';
import type { Deck } from '../domain/deck';
import type { ZoneId } from '../domain/zones';

/**
 * Folhas de impressão de proxies (Print & Play, spec 06; docs/IMPORT-EXPORT.md
 * §Print & Play). Função pura: expande as cópias, filtra zonas, ordena como a
 * lista do deck e pagina de 9 em 9 (grade 3 × 3). O desenho em mm e a
 * impressão ficam com a interface (CSS de impressão + `window.print()`).
 */

/** Cartas por página: grade 3 × 3 de cartas Standard (63 × 88 mm). */
export const CARDS_PER_PAGE = 9;
export const PRINT_COLUMNS = 3;

/** Prefixo do set do Proxia's Vault no catálogo (`/option/search` → set `PRXY`, 2026-11-24). */
export const VAULT_SET_PREFIX = 'PRXY';

export interface PrintOptions {
  /** Zonas a imprimir, na ordem em que aparecem. */
  readonly zones: readonly ZoneId[];
  /** Todas as cópias ou uma de cada carta. */
  readonly copies: 'all' | 'one';
  /** Só cartas do Proxia's Vault. */
  readonly vaultOnly: boolean;
  /** Imprimir também o verso das cartas dupla-face, em páginas à parte. */
  readonly backFaces: boolean;
}

export interface PrintCard {
  /** Estável e único na impressão (React e testes). */
  readonly key: string;
  readonly cardId: CardId;
  readonly name: string;
  readonly zone: ZoneId;
  readonly editionId: EditionId | null;
  /** Caminho da imagem na API; `null` fora do catálogo (a interface mostra nome e quantidade). */
  readonly imagePath: string | null;
  /** A carta está no Proxia's Vault (tem uma edição `PRXY`): proxy permitido em torneio. */
  readonly vault: boolean;
  /** A edição impressa é dupla-face (proxy de carta comum não vale em torneio). */
  readonly doubleFaced: boolean;
  readonly face: 'front' | 'back';
  /** Cópias dessa carta na zona (para o espaço de uma imagem que falhar). */
  readonly quantity: number;
}

export interface PrintPage {
  readonly kind: 'front' | 'back';
  /**
   * Cartas na ordem das posições da grade (linha a linha). Nas páginas de
   * verso, cada linha vem espelhada, para alinhar com a frente na impressão
   * frente e verso (virando pela borda longa); posições vazias são `null`.
   */
  readonly slots: readonly (PrintCard | null)[];
}

export interface PrintSheets {
  readonly pages: readonly PrintPage[];
  /** Cartas da frente (sem contar versos). */
  readonly cardCount: number;
  readonly vaultCount: number;
  readonly doubleFacedCount: number;
  /** Cartas fora do catálogo (sem imagem). */
  readonly missingCount: number;
}

export function isVaultCard(card: CatalogCard): boolean {
  return card.editions.some((edition) => edition.set.prefix === VAULT_SET_PREFIX);
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

/** Verso espelhado por linha: a coluna 1 da frente cai atrás da coluna 3. */
function mirrorRows(slots: readonly (PrintCard | null)[]): (PrintCard | null)[] {
  const padded = [...slots, ...Array<null>(CARDS_PER_PAGE - slots.length).fill(null)];
  return chunk(padded, PRINT_COLUMNS).flatMap((row) => [...row].reverse());
}

export function printSheets(
  deck: Deck,
  getCard: (id: CardId) => CatalogCard | undefined,
  options: PrintOptions,
): PrintSheets {
  const fronts: PrintCard[] = [];
  for (const zone of options.zones) {
    const entries = deck.zones[zone]
      .map((entry) => ({ entry, card: getCard(entry.cardId) ?? null }))
      .map((item) => ({ ...item, name: item.card?.name ?? item.entry.nameSnapshot }))
      .sort(compareCardsInZone(zone));
    for (const { entry, card, name } of entries) {
      const vault = card ? isVaultCard(card) : false;
      if (options.vaultOnly && !vault) continue;
      const edition = card
        ? (card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card))
        : null;
      const copies = options.copies === 'one' ? 1 : entry.quantity;
      for (let i = 0; i < copies; i++) {
        fronts.push({
          key: `${zone}:${entry.cardId}:${i}`,
          cardId: entry.cardId,
          name,
          zone,
          editionId: edition?.id ?? null,
          imagePath: edition?.imagePath ?? null,
          vault,
          doubleFaced: edition?.configuration === 'flip',
          face: 'front',
          quantity: entry.quantity,
        });
      }
    }
  }

  const pages: PrintPage[] = [];
  for (const group of chunk(fronts, CARDS_PER_PAGE)) {
    pages.push({ kind: 'front', slots: group });
    if (!options.backFaces || !group.some((c) => c.doubleFaced)) continue;
    // Verso logo depois da frente: na impressão frente e verso, cai no mesmo papel.
    const backs = group.map((card): PrintCard | null => {
      if (!card.doubleFaced) return null;
      const other = getCard(card.cardId)?.editions.find((e) => e.id === card.editionId)
        ?.otherFaces[0];
      return {
        ...card,
        key: `${card.key}:back`,
        name: other?.name ?? card.name,
        imagePath: other?.imagePath ?? null,
        face: 'back',
      };
    });
    pages.push({ kind: 'back', slots: mirrorRows(backs) });
  }

  return {
    pages,
    cardCount: fronts.length,
    vaultCount: fronts.filter((c) => c.vault).length,
    doubleFacedCount: fronts.filter((c) => c.doubleFaced).length,
    missingCount: fronts.filter((c) => c.imagePath === null).length,
  };
}
