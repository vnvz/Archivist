import { useMemo } from 'react';
import { deckPrice, LEGALITY_ZONES, ZONES, type Deck } from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { useMoney, usePrices } from '../../prices/PricesContext';
import { displayZones } from '../deck-editor/zone-targeting';
import { ConversionNote, CurrencySelect, usePriceDate } from './price-ui';

/**
 * Preço do deck no editor e no deck compartilhado (Fase 17). Total das zonas
 * oficiais com a edição exibida de cada entrada; Tokens e Maybeboard aparecem
 * à parte, fora do total. Recalculado a cada alteração. Não entra na imagem
 * exportada. O resumo vai na faixa do deck (`DeckSummary`), que abre os
 * detalhes (`PriceDetails`).
 */
export type DeckPriceResult = ReturnType<typeof deckPrice> | null;

/** Preço do deck, calculado uma vez para o resumo e os detalhes. */
export function useDeckPrice(deck: Deck): DeckPriceResult {
  const { data } = useCatalogContext();
  const { snapshot } = usePrices();
  return useMemo(
    () => (data && snapshot ? deckPrice(deck, (id) => data.byId.get(id), snapshot) : null),
    [deck, data, snapshot],
  );
}

/** Resumo de uma linha: total e cópias sem preço (ou o estado da carga). */
export function usePriceSummary(result: DeckPriceResult): string | null {
  const { phase, snapshot } = usePrices();
  const { format } = useMoney();
  const t = useI18n().m.prices;
  const totalCopies = result ? result.total.pricedCopies + result.total.missingCopies : 0;
  return result
    ? [
        totalCopies > 0 ? format(result.total.totalCents / 100) : null,
        result.total.missingCopies > 0 ? t.missingShort(result.total.missingCopies) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : phase === 'loading'
      ? t.loading
      : !snapshot
        ? t.unavailable
        : null;
}

export function PriceDetails({
  deck,
  result,
}: {
  readonly deck: Deck;
  readonly result: DeckPriceResult;
}) {
  const { data } = useCatalogContext();
  const { phase, snapshot } = usePrices();
  const { format } = useMoney();
  const { m } = useI18n();
  const t = m.prices;
  const updated = usePriceDate();
  const zones = displayZones(deck.format).filter((z) => deck.zones[z].length > 0);
  const totalCopies = result ? result.total.pricedCopies + result.total.missingCopies : 0;

  return (
    <div className="deck-price-details">
      {!snapshot ? (
        <p className="muted small" role="status">
          {phase === 'loading' ? t.loading : t.unavailable}
        </p>
      ) : !data || !result ? (
        <p className="muted small">{t.panelNeedsCatalog}</p>
      ) : zones.length === 0 ? (
        <p className="muted small">{t.panelEmpty}</p>
      ) : (
        <>
          <table className="price-table small">
            <thead>
              <tr>
                <th scope="col">{t.zone}</th>
                <th scope="col">{t.zoneTotal}</th>
                <th scope="col">{t.zoneCopies}</th>
              </tr>
            </thead>
            <tbody>
              {zones.map((zone) => {
                const z = result.zones[zone];
                const outside = !LEGALITY_ZONES.includes(zone);
                return (
                  <tr key={zone} data-outside={outside || undefined}>
                    <th scope="row">
                      {ZONES[zone].label}
                      {outside && <span className="muted"> · {t.outsideTotal}</span>}
                    </th>
                    <td>{format(z.totalCents / 100)}</td>
                    <td>{t.copiesPriced(z.pricedCopies, z.pricedCopies + z.missingCopies)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">
                  {t.total}
                  <span className="muted small price-table__note"> {t.totalNote}</span>
                </th>
                <td className="price-table__total">{format(result.total.totalCents / 100)}</td>
                <td>{t.copiesPriced(result.total.pricedCopies, totalCopies)}</td>
              </tr>
            </tfoot>
          </table>

          {result.total.foilFallbackCopies > 0 && (
            <p className="muted small">{t.foilFallback(result.total.foilFallbackCopies)}</p>
          )}
          {result.total.lowFallbackCopies > 0 && (
            <p className="muted small">{t.lowFallback(result.total.lowFallbackCopies)}</p>
          )}
          {result.total.missing.length > 0 && (
            <details className="small price-missing-list">
              <summary>{t.missing(result.total.missingCopies)}</summary>
              <ul>
                {result.total.missing.map((entry, i) => (
                  <li key={`${entry.cardId}:${i}`}>
                    {entry.quantity}× {entry.name}{' '}
                    <span className="muted">— {t.missingReason[entry.reason]}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <ConversionNote />
          <p className="price-note">{t.basis}</p>
          <div className="price-card__foot">
            <span className="price-card__date">{updated && t.updated(updated)}</span>
            <CurrencySelect />
          </div>
        </>
      )}
    </div>
  );
}
