import { useMemo } from 'react';
import {
  BINDER_FINISHES,
  binderEntryPrice,
  binderValue,
  type Binder,
  type BinderEntry,
  type BinderValue,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { useMoney, usePrices } from '../../prices/PricesContext';
import { InfoTip } from '../../ui/InfoTip';
import { ConversionNote, CurrencySelect, usePriceDate } from './price-ui';

/**
 * Valor de referência do binder (spec 12 §7.1): sempre à vista no cabeçalho do editor e
 * no cartão da lista; o detalhe (por acabamento, cópias sem preço, base e data) fica num
 * balão. Preço da edição e do acabamento de cada entrada; a condição não altera o preço.
 */
function useBinderValue(binder: Pick<Binder, 'entries'>): BinderValue | null {
  const { data } = useCatalogContext();
  const { snapshot } = usePrices();
  return useMemo(
    () => (data && snapshot ? binderValue(binder, (id) => data.byId.get(id), snapshot) : null),
    [binder, data, snapshot],
  );
}

function ValueDetails({ value }: { readonly value: BinderValue }) {
  const { format } = useMoney();
  const { m } = useI18n();
  const t = m.binderValue;
  const updated = usePriceDate();
  return (
    <span className="binder-value__tip">
      <span>{t.basis}</span>
      {BINDER_FINISHES.filter((f) => value.byFinish[f] !== undefined).map((f) => (
        <span key={f}>
          {m.binderFinish[f]}: {format((value.byFinish[f] ?? 0) / 100)}
        </span>
      ))}
      {value.unpricedCopies > 0 && <span>{t.unpriced(value.unpricedCopies)}</span>}
      {value.lowFallbackCopies > 0 && <span>{t.lowFallback(value.lowFallbackCopies)}</span>}
      {updated && <span>{m.prices.updated(updated)}</span>}
    </span>
  );
}

/** Cabeçalho do editor: total, cópias sem preço e o balão com o detalhe. */
export function BinderValueSummary({ binder }: { readonly binder: Binder }) {
  const { phase, snapshot } = usePrices();
  const { data } = useCatalogContext();
  const { format } = useMoney();
  const { m } = useI18n();
  const t = m.binderValue;
  const value = useBinderValue(binder);

  if (binder.entries.length === 0) return null;
  if (!snapshot || !data || !value) {
    return (
      <p className="binder-value muted small" role="status">
        {phase === 'loading' || !data ? t.loading : t.unavailable}
      </p>
    );
  }
  return (
    <div className="binder-value">
      <span className="binder-value__label small muted">{t.label}</span>
      <InfoTip
        className="binder-value__info"
        align="left"
        ariaLabel={t.detailsLabel(
          value.pricedCopies > 0 ? format(value.totalCents / 100) : t.noValue,
        )}
        label={
          <span className="binder-value__total">
            {value.pricedCopies > 0 ? format(value.totalCents / 100) : t.noValue}
          </span>
        }
        tip={<ValueDetails value={value} />}
      />
      {value.unpricedCopies > 0 && (
        <span className="small muted">{t.unpriced(value.unpricedCopies)}</span>
      )}
      {value.missing.length > 0 && (
        <details className="small price-missing-list binder-value__missing">
          <summary>{t.missingList}</summary>
          <ul>
            {value.missing.map((entry, i) => (
              <li key={`${entry.cardId}:${i}`}>
                {entry.quantity}× {entry.name} ({m.binderFinish[entry.finish]}){' '}
                <span className="muted">— {t.reason[entry.reason]}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <span className="binder-value__currency">
        <CurrencySelect />
      </span>
      <ConversionNote />
    </div>
  );
}

/** Cartão da lista de binders: só o total (e quantas cópias ficaram sem preço). */
export function BinderValueTag({ binder }: { readonly binder: Binder }) {
  const { format } = useMoney();
  const t = useI18n().m.binderValue;
  const value = useBinderValue(binder);
  if (!value || value.pricedCopies === 0) return null;
  return (
    <span className="small binder-value-tag">
      {t.tag(format(value.totalCents / 100))}
      {value.unpricedCopies > 0 && (
        <span className="muted"> · {t.unpriced(value.unpricedCopies)}</span>
      )}
    </span>
  );
}

/** Preço unitário de uma entrada ("US$ 1,34 cada"), no acabamento dela. */
export function BinderPriceTag({ entry }: { readonly entry: BinderEntry }) {
  const { data } = useCatalogContext();
  const { snapshot } = usePrices();
  const { format } = useMoney();
  const { m } = useI18n();
  if (!snapshot || !data) return null;
  const status = binderEntryPrice(entry, data.byId.get(entry.cardId), snapshot);
  if (status.kind === 'missing') {
    return <span className="want-entry__price muted">{m.binderValue.reason[status.reason]}</span>;
  }
  return (
    <span className="want-entry__price">
      {m.prices.each(format(status.unit.cents / 100))}
      {status.unit.basis === 'low' && <span className="muted"> {m.binderValue.lowMark}</span>}
    </span>
  );
}
