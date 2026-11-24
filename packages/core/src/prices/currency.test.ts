import { describe, expect, it } from 'bun:test';
import { availableCurrencies, convertUsd, currencyForLocale } from './currency';
import type { FxRates } from './types';

/** Taxas reais do Frankfurter (`/v2/rates?base=USD`, 2026-11-23). */
const fx: FxRates = {
  base: 'USD',
  provider: 'frankfurter',
  rates: {
    BRL: { rate: 5.9979, date: '2026-11-23' },
    EUR: { rate: 0.91416, date: '2026-11-23' },
  },
};

describe('currencyForLocale', () => {
  it('usa a região do primeiro idioma com região', () => {
    expect(currencyForLocale(['pt-BR', 'en-US'])).toBe('BRL');
    expect(currencyForLocale(['en', 'pt-PT'])).toBe('EUR');
    expect(currencyForLocale(['es-MX'])).toBe('MXN');
    expect(currencyForLocale(['en-GB'])).toBe('GBP');
  });

  it('sem região, região desconhecida ou etiqueta inválida: USD', () => {
    expect(currencyForLocale([])).toBe('USD');
    expect(currencyForLocale(['pt', 'en'])).toBe('USD');
    expect(currencyForLocale(['en-AQ'])).toBe('USD');
    expect(currencyForLocale(['es-419'])).toBe('USD');
    expect(currencyForLocale(['###'])).toBe('USD');
  });
});

describe('convertUsd', () => {
  it('converte pela taxa; USD fica igual', () => {
    expect(convertUsd(10, 'BRL', fx)).toBeCloseTo(59.979, 6);
    expect(convertUsd(10, 'USD', null)).toBe(10);
  });

  it('sem taxa para a moeda (ou sem câmbio): null', () => {
    expect(convertUsd(10, 'JPY', fx)).toBeNull();
    expect(convertUsd(10, 'BRL', null)).toBeNull();
  });
});

describe('availableCurrencies', () => {
  it('USD mais as moedas com taxa, em ordem', () => {
    expect(availableCurrencies(fx)).toEqual(['BRL', 'EUR', 'USD']);
    expect(availableCurrencies(null)).toEqual(['USD']);
  });
});
