import { useId, type ReactNode } from 'react';
import {
  editionPriceStatus,
  tcgplayerProductUrl,
  type CardEdition,
  type PriceRow,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { useMoney, usePrices } from '../../prices/PricesContext';
import { ExternalIcon, InfoIcon } from '../../ui/icons';
import { InfoTip } from '../../ui/InfoTip';
import { ConversionNote, CurrencySelect, usePriceDate } from './price-ui';

/**
 * Preço da edição exibida no detalhe da carta (Fase 17), num cartão próprio:
 * cabeçalho com a data, um bloco por acabamento (Normal e Foil, no estilo dos
 * blocos de atributos da carta) e um rodapé com o link e a moeda. Reage à
 * troca de edição. Ver docs/PRICES.md §6.
 */
export function PriceBlock({ edition }: { readonly edition: CardEdition | null }) {
  const { phase, snapshot } = usePrices();
  const { m } = useI18n();
  const t = m.prices;
  const titleId = useId();
  const updated = usePriceDate({ short: true });

  let body: ReactNode;
  let productId: number | null = null;
  if (!snapshot) {
    body = (
      <p className="price-card__state" role="status">
        {phase === 'loading' ? t.loading : t.unavailable}
      </p>
    );
  } else if (edition) {
    const status = editionPriceStatus(snapshot, edition.id);
    if (status.kind === 'not-found' || status.kind === 'not-checked') {
      body = (
        <p className="price-card__state">
          <InfoTip
            className="price-missing"
            align="left"
            label={
              <>
                {t.notFound}
                <span className="price-missing__icon">
                  <InfoIcon />
                </span>
              </>
            }
            tip={status.kind === 'not-found' ? t.notFoundTip : t.notCheckedTip}
          />
        </p>
      );
    } else {
      productId = status.price.productId;
      const { normal, foil } = status.price;
      body =
        status.kind === 'no-price' ? (
          <p className="price-card__state">{t.noListings}</p>
        ) : (
          <>
            <dl className="price-tiles">
              {normal && <PriceTile label={t.normal} row={normal} />}
              {foil && <PriceTile label={t.foil} row={foil} />}
            </dl>
            {status.price.note === 'shared-printing' && (
              <p className="price-note">{t.sharedPrinting}</p>
            )}
            <ConversionNote />
          </>
        );
    }
  }

  return (
    <section className="price-card" aria-labelledby={titleId}>
      <header className="price-card__head">
        <h3 id={titleId} className="field__label">
          {t.title}
        </h3>
        {snapshot && updated && <span className="price-card__date">{t.updated(updated)}</span>}
      </header>
      {body}
      {snapshot && (
        <footer className="price-card__foot">
          {productId !== null ? (
            <a
              className="price-card__link"
              href={tcgplayerProductUrl(productId)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.viewOnTcgplayer}
              <span className="price-card__link-icon">
                <ExternalIcon />
              </span>
              <span className="visually-hidden"> {t.newTab}</span>
            </a>
          ) : (
            <span />
          )}
          <CurrencySelect />
        </footer>
      )}
    </section>
  );
}

/** Um acabamento: preço de mercado em destaque e o menor anúncio abaixo. */
function PriceTile({ label, row }: { readonly label: string; readonly row: PriceRow }) {
  const { format } = useMoney();
  const t = useI18n().m.prices;
  const main = row.market ?? row.low;
  return (
    <div className="price-tile">
      <dt>{label}</dt>
      <dd className="price-tile__value">{main !== null ? format(main) : '—'}</dd>
      {row.market === null && row.low !== null ? (
        <dd className="price-tile__sub">{t.lowOnly}</dd>
      ) : row.low !== null && row.low !== row.market ? (
        <dd className="price-tile__sub">{t.from(format(row.low))}</dd>
      ) : null}
    </div>
  );
}
