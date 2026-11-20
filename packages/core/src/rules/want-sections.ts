import type { DeckRuleset } from '../catalog/types';
import type { CatalogCard, FormatId } from '../domain/card';
import { autoZoneForCard } from './zone-eligibility';

/**
 * Seções da wantlist (F04): Material Deck e Main Deck, como no deckbuilder.
 * A seção é calculada na hora (exibição e exportação), nunca gravada: a
 * wantlist salva não muda de forma e uma carta que entra no catálogo depois
 * passa a ser classificada sozinha (decisão de 2026-11-19).
 *
 * A regra é a do deckbuilder: `autoZoneForCard` com o ruleset oficial do
 * Standard (whitelist por tipos + `costType`; Main e Material são disjuntos,
 * docs/GAME-RULES.md §4). Quando não dá para classificar com certeza, a carta
 * fica no Main com um motivo (`doubt`) para a interface avisar: nada some.
 */

/** Formato cujo ruleset decide a seção (a wantlist não tem formato próprio). */
export const WANT_SECTION_FORMAT: FormatId = 'STANDARD';

export type WantSection = 'material' | 'main';

/** Ordem de exibição, como nas decklists do Omnidex: Material primeiro. */
export const WANT_SECTIONS: readonly WantSection[] = ['material', 'main'];

/**
 * Por que a seção é incerta:
 * - `not-in-catalog`: carta fora do catálogo atual;
 * - `no-ruleset`: regras do formato indisponíveis (catálogo não carregado);
 * - `no-zone`: nenhuma das duas aceita a carta (Token, Mastery…) ou a regra
 *   não pôde ser avaliada.
 */
export type WantSectionDoubt = 'not-in-catalog' | 'no-ruleset' | 'no-zone';

export interface WantSectionResult {
  readonly section: WantSection;
  /** `null` = classificação certa. */
  readonly doubt: WantSectionDoubt | null;
}

export function wantSectionOf(
  card: CatalogCard | null | undefined,
  ruleset: DeckRuleset | null | undefined,
): WantSectionResult {
  // Sem regras (catálogo não carregado), nenhuma carta é resolvida: o motivo é o ruleset.
  if (!ruleset) return { section: 'main', doubt: 'no-ruleset' };
  if (!card) return { section: 'main', doubt: 'not-in-catalog' };
  const zone = autoZoneForCard(card, WANT_SECTION_FORMAT, ruleset);
  if (zone === 'material' || zone === 'main') return { section: zone, doubt: null };
  return { section: 'main', doubt: 'no-zone' };
}

export interface WantSectionGroup<T> {
  readonly section: WantSection;
  readonly lines: readonly (T & { readonly doubt: WantSectionDoubt | null })[];
  /** Cópias pedidas na seção. */
  readonly count: number;
}

/**
 * Separa as linhas (na ordem recebida) em Material e Main. Toda linha cai em
 * exatamente uma seção; as duas seções vêm sempre, mesmo vazias.
 */
export function groupWantSections<
  T extends {
    readonly card: CatalogCard | null;
    readonly entry: { readonly quantity: number };
  },
>(lines: readonly T[], ruleset: DeckRuleset | null | undefined): readonly WantSectionGroup<T>[] {
  const bySection = new Map<WantSection, (T & { doubt: WantSectionDoubt | null })[]>(
    WANT_SECTIONS.map((section) => [section, []]),
  );
  for (const line of lines) {
    const { section, doubt } = wantSectionOf(line.card, ruleset);
    bySection.get(section)?.push({ ...line, doubt });
  }
  return WANT_SECTIONS.map((section) => {
    const sectionLines = bySection.get(section) ?? [];
    return {
      section,
      lines: sectionLines,
      count: sectionLines.reduce((sum, line) => sum + line.entry.quantity, 0),
    };
  });
}
