import { useId, useMemo } from 'react';
import { useI18n } from '../../i18n/store';
import { formatDay, parseTcgcsvDate, useMoney, usePrices } from '../../prices/PricesContext';

/** Seletor compacto de moeda (USD e as moedas com cotação), com o nome no idioma atual. */
export function CurrencySelect() {
  const { currency, setCurrency, currencies } = usePrices();
  const { m, locale } = useI18n();
  const id = useId();
  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames(locale, { type: 'currency' });
    } catch {
      return null;
    }
  }, [locale]);
  // A moeda escolhida aparece mesmo sem cotação (a nota explica).
  const options = currencies.includes(currency) ? currencies : [currency, ...currencies];
  return (
    <label className="price-currency" htmlFor={id}>
      <span className="visually-hidden">{m.prices.currency}</span>
      <select
        id={id}
        className="currency-select"
        value={currency}
        onChange={(event) => setCurrency(event.target.value)}
      >
        {options.map((code) => (
          <option key={code} value={code}>
            {code}
            {names ? ` · ${names.of(code) ?? ''}` : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Nota única sobre a moeda: valores convertidos (com a data da cotação) ou
 * moeda escolhida sem cotação. Nada quando os valores estão em dólar.
 */
export function ConversionNote() {
  const { currency } = usePrices();
  const { missingRate, conversion } = useMoney();
  const { m, locale } = useI18n();
  if (missingRate) return <p className="price-note">{m.prices.noRate(currency)}</p>;
  if (!conversion) return null;
  return (
    <p className="price-note">
      {m.prices.converted(conversion.rateDate ? formatDay(conversion.rateDate, locale) : null)}
    </p>
  );
}

/**
 * Data dos preços (a do TCGplayer; senão, a da montagem do snapshot). `short`:
 * só dia e mês (cabeçalho do cartão, que precisa caber numa linha no celular).
 */
export function usePriceDate({ short = false } = {}): string | null {
  const { snapshot } = usePrices();
  const { date, locale } = useI18n();
  if (!snapshot) return null;
  const when =
    (snapshot.source.tcgcsvUpdatedAt && parseTcgcsvDate(snapshot.source.tcgcsvUpdatedAt)) ||
    new Date(snapshot.generatedAt);
  if (!short) return date(when);
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }).format(when);
}
