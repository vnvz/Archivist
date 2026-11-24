import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  availableCurrencies,
  BASE_CURRENCY,
  convertUsd,
  loadVersioned,
  type PriceSnapshot,
} from '@ga-deckbuilder/core';
import { useI18n } from '../i18n/store';
import { priceCache, priceRemote } from '../services';
import { readCurrency, saveCurrency } from './currency-pref';
export { formatDay, parseTcgcsvDate } from './date';

/**
 * Preços do TCGplayer (Fase 17, docs/PRICES.md). Mesma política do catálogo
 * ("cache primeiro, depois verifica"), mas **uma tentativa** ao abrir o app e
 * nada bloqueante: sem servidor e sem cache, o estado fica "indisponível".
 */
export interface PricesState {
  readonly phase: 'loading' | 'ready' | 'unavailable';
  readonly snapshot: PriceSnapshot | null;
  /** Moeda escolhida (pode não ter taxa no snapshot; ver `useMoney`). */
  readonly currency: string;
  readonly setCurrency: (currency: string) => void;
  /** USD e as moedas com taxa no snapshot. */
  readonly currencies: readonly string[];
}

const PricesContext = createContext<PricesState | null>(null);

export function PricesProvider({ children }: { readonly children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<PriceSnapshot | null>(null);
  const [phase, setPhase] = useState<PricesState['phase']>('loading');
  const [currency, setCurrencyState] = useState(() => readCurrency());

  useEffect(() => {
    const controller = new AbortController();
    loadVersioned({
      cache: priceCache,
      remote: priceRemote,
      signal: controller.signal,
      onCached: (cached) => {
        if (!controller.signal.aborted) setSnapshot(cached);
      },
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setSnapshot(result.snapshot);
        setPhase('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setPhase('unavailable');
      });
    return () => controller.abort();
  }, []);

  const setCurrency = useCallback((next: string) => {
    setCurrencyState(next);
    saveCurrency(next);
  }, []);

  const value = useMemo<PricesState>(
    () => ({
      phase,
      snapshot,
      currency,
      setCurrency,
      currencies: availableCurrencies(snapshot?.fx ?? null),
    }),
    [phase, snapshot, currency, setCurrency],
  );
  return <PricesContext.Provider value={value}>{children}</PricesContext.Provider>;
}

export function usePrices(): PricesState {
  const value = useContext(PricesContext);
  if (!value) throw new Error('usePrices deve ser usado dentro de <PricesProvider>.');
  return value;
}

/**
 * Formata valores em USD na moeda escolhida. Sem taxa para ela, mostra em USD
 * e `missingRate` avisa a interface. `conversion` diz se os valores foram
 * convertidos e a data da cotação, para uma nota única na interface (em vez
 * de marcar cada valor).
 */
export function useMoney(): {
  readonly format: (usd: number) => string;
  readonly effectiveCurrency: string;
  readonly missingRate: boolean;
  readonly conversion: { readonly rateDate: string | null } | null;
} {
  const { snapshot, currency } = usePrices();
  const { locale } = useI18n();
  return useMemo(() => {
    const fx = snapshot?.fx ?? null;
    const missingRate = currency !== BASE_CURRENCY && convertUsd(1, currency, fx) === null;
    const effectiveCurrency = missingRate ? BASE_CURRENCY : currency;
    const formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: effectiveCurrency,
    });
    const rate = fx && effectiveCurrency !== BASE_CURRENCY ? fx.rates[effectiveCurrency] : null;
    return {
      effectiveCurrency,
      missingRate,
      conversion:
        effectiveCurrency === BASE_CURRENCY ? null : { rateDate: rate ? rate.date : null },
      format: (usd: number) => formatter.format(convertUsd(usd, effectiveCurrency, fx) ?? usd),
    };
  }, [snapshot, currency, locale]);
}
