import {
  CATALOG_SNAPSHOT_SCHEMA_VERSION,
  type CatalogCard,
  type CatalogSnapshot,
} from '@ga-deckbuilder/core';
import { parseCard } from '@ga-deckbuilder/gatcg-api';
import cardsFixture from '../../../packages/gatcg-api/test/fixtures/cards.sample.json';
import rulesetsFixture from '../../../packages/gatcg-api/test/fixtures/decklist-rulesets.json';

/** Cartas reais (fixtures da API oficial, ver packages/gatcg-api/test/fixtures/README.md). */
export const realCards: CatalogCard[] = cardsFixture.map((card) => parseCard(card));

/** Rulesets reais do validador oficial. */
export const realRulesets = {
  STANDARD: rulesetsFixture.STANDARD,
  DRAFT: rulesetsFixture.DRAFT,
  PANTHEON: rulesetsFixture.PANTHEON,
};

export function makeSnapshot(overrides: Partial<CatalogSnapshot> = {}): CatalogSnapshot {
  return {
    schemaVersion: CATALOG_SNAPSHOT_SCHEMA_VERSION,
    version: 'v1',
    generatedAt: '2026-11-13T00:00:00.000Z',
    source: { baseUrl: 'https://api.gatcg.com', apiCommit: null },
    cards: realCards,
    options: { gameFormat: [{ text: 'Standard', value: 'STANDARD' }] },
    rulesets: { STANDARD: realRulesets.STANDARD },
    rejectedCards: [],
    ...overrides,
  };
}

export const silentLogger = { info() {}, warn() {}, error() {} };

/**
 * Dados reais de preços para os testes do servidor: cartas e respostas do
 * TCGCSV de `packages/core/test/fixtures/price-cards.json` e
 * `packages/prices-api/test/fixtures/` (ver os READMEs de lá).
 */
export { priceCards, tcgPrices, tcgProducts } from '../../../packages/core/test/price-fixtures';
