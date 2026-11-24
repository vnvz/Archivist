import type { FxRate, FxRates } from '@ga-deckbuilder/core';
import {
  ApiError,
  HttpClient,
  ParseError,
  readArray,
  readNumber,
  readObject,
  readString,
  type FetchFn,
} from '@ga-deckbuilder/gatcg-api';

/**
 * Câmbio pelo Frankfurter (https://frankfurter.dev): sem chave, taxas diárias
 * de bancos centrais. Usamos `/v2/rates?base=USD` (conferido em 2026-11-23):
 * um array de `{ date, base, quote, rate }` com ~200 cotações, incluindo
 * moedas que a v1 não tem (ARS, CLP, COP) e criptomoedas, descartadas aqui.
 * A data pode variar por moeda, então cada taxa guarda a sua.
 */
export const FRANKFURTER_CONFIG = {
  baseUrl: 'https://api.frankfurter.dev',
  timeoutMs: 15_000,
  retries: 2,
  retryBaseDelayMs: 1_000,
} as const;

export interface FrankfurterClientOptions {
  readonly userAgent: string;
  readonly baseUrl?: string;
  readonly fetchFn?: FetchFn;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Moedas aceitas; padrão: `Intl.supportedValuesOf('currency')` (descarta cripto e metais). */
  readonly currencies?: readonly string[];
}

const PATH = '/v2/rates';

/** Códigos ISO 4217 que não são dinheiro de uso corrente (metais, SDR, testes). */
const NON_MONEY = new Set([
  'XAG',
  'XAU',
  'XPD',
  'XPT',
  'XDR',
  'XSU',
  'XUA',
  'XBA',
  'XBB',
  'XBC',
  'XBD',
  'XTS',
  'XXX',
]);

export class FrankfurterClient {
  private readonly http: HttpClient;
  private readonly currencies: ReadonlySet<string>;
  private readonly baseUrl: string;

  constructor(options: FrankfurterClientOptions) {
    this.baseUrl = options.baseUrl ?? FRANKFURTER_CONFIG.baseUrl;
    this.currencies = new Set(options.currencies ?? Intl.supportedValuesOf('currency'));
    this.http = new HttpClient({
      baseUrl: this.baseUrl,
      timeoutMs: FRANKFURTER_CONFIG.timeoutMs,
      retries: FRANKFURTER_CONFIG.retries,
      retryBaseDelayMs: FRANKFURTER_CONFIG.retryBaseDelayMs,
      headers: { 'User-Agent': options.userAgent },
      ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
      ...(options.sleep ? { sleep: options.sleep } : {}),
    });
  }

  /** Taxas a partir de 1 USD, só de moedas reconhecidas. */
  async getUsdRates(): Promise<FxRates> {
    const body = await this.http.requestJson(PATH, { query: { base: 'USD' } });
    const rates: Record<string, FxRate> = {};
    try {
      readArray(body, PATH).forEach((raw, i) => {
        const at = `${PATH}[${i}]`;
        const item = readObject(raw, at);
        const base = readString(item, 'base', at);
        const quote = readString(item, 'quote', at);
        const rate = readNumber(item, 'rate', at);
        const date = readString(item, 'date', at);
        if (base !== 'USD' || quote === 'USD' || NON_MONEY.has(quote)) return;
        if (!this.currencies.has(quote)) return;
        if (!(rate > 0)) return;
        rates[quote] = { rate, date };
      });
    } catch (error) {
      if (error instanceof ParseError) {
        throw new ApiError(
          'invalid-response',
          `Formato inesperado: ${error.message}`,
          new URL(PATH, this.baseUrl).toString(),
        );
      }
      throw error;
    }
    if (Object.keys(rates).length === 0) {
      throw new ApiError(
        'invalid-response',
        'Nenhuma cotação reconhecida',
        new URL(PATH, this.baseUrl).toString(),
      );
    }
    return { base: 'USD', provider: 'frankfurter', rates };
  }
}
