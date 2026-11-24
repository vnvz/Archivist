import type { TcgGroup, TcgPrice, TcgProduct } from '@ga-deckbuilder/core';
import {
  ApiError,
  HttpClient,
  ParseError,
  readArray,
  readNullableNumber,
  readNumber,
  readObject,
  readString,
  type FetchFn,
  type JsonObject,
} from '@ga-deckbuilder/gatcg-api';

/**
 * Cliente do TCGCSV (https://tcgcsv.com), espelho diário e gratuito dos dados
 * da API do TCGplayer. Regras de uso (tcgcsv.com/docs, conferidas em
 * 2026-11-21): User-Agent próprio, 100 ms entre requisições, uma busca por
 * dia, nunca a partir do navegador. Ver docs/PRICES.md.
 */
export const TCGCSV_CONFIG = {
  baseUrl: 'https://tcgcsv.com',
  /** Grand Archive no TCGplayer. */
  categoryId: 74,
  /** Espera mínima entre requisições pedida pelo TCGCSV. */
  spacingMs: 100,
  timeoutMs: 30_000,
  retries: 2,
  retryBaseDelayMs: 1_000,
} as const;

export interface TcgcsvClientOptions {
  /** `NomeDoApp/x.y.z` (o TCGCSV pode bloquear User-Agents genéricos). */
  readonly userAgent: string;
  readonly baseUrl?: string;
  readonly fetchFn?: FetchFn;
  /** Injetável para testes (espera entre requisições e backoff). */
  readonly sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class TcgcsvClient {
  private readonly http: HttpClient;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly baseUrl: string;
  private requested = false;

  constructor(options: TcgcsvClientOptions) {
    this.baseUrl = options.baseUrl ?? TCGCSV_CONFIG.baseUrl;
    this.sleep = options.sleep ?? defaultSleep;
    this.http = new HttpClient({
      baseUrl: this.baseUrl,
      timeoutMs: TCGCSV_CONFIG.timeoutMs,
      retries: TCGCSV_CONFIG.retries,
      retryBaseDelayMs: TCGCSV_CONFIG.retryBaseDelayMs,
      headers: { 'User-Agent': options.userAgent },
      sleep: this.sleep,
      ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
    });
  }

  /** Data/hora do último build do TCGCSV (`last-updated.txt`, ex.: `2026-11-23T20:05:58+0000`). */
  async getLastUpdated(): Promise<string> {
    await this.pace();
    const text = (await this.http.requestText('/last-updated.txt')).trim();
    if (!text || Number.isNaN(Date.parse(text.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')))) {
      throw this.invalid('/last-updated.txt', `data inesperada: "${text.slice(0, 40)}"`);
    }
    return text;
  }

  async getGroups(): Promise<TcgGroup[]> {
    const path = `/tcgplayer/${TCGCSV_CONFIG.categoryId}/groups`;
    return this.getResults(path, (item, at) => ({
      groupId: readNumber(item, 'groupId', at),
      name: readString(item, 'name', at),
    }));
  }

  async getProducts(groupId: number): Promise<TcgProduct[]> {
    const path = `/tcgplayer/${TCGCSV_CONFIG.categoryId}/${groupId}/products`;
    return this.getResults(path, (item, at) => {
      const extended = item['extendedData'];
      const fields = new Map<string, string>();
      if (extended !== undefined && extended !== null) {
        readArray(extended, `${at}.extendedData`).forEach((raw, i) => {
          const field = readObject(raw, `${at}.extendedData[${i}]`);
          const name = readString(field, 'name', `${at}.extendedData[${i}]`);
          const value = field['value'];
          if (typeof value === 'string') fields.set(name, value);
        });
      }
      return {
        productId: readNumber(item, 'productId', at),
        groupId: readNumber(item, 'groupId', at),
        name: readString(item, 'name', at),
        number: fields.get('Number') ?? null,
        rarity: fields.get('Rarity') ?? null,
      };
    });
  }

  async getPrices(groupId: number): Promise<TcgPrice[]> {
    const path = `/tcgplayer/${TCGCSV_CONFIG.categoryId}/${groupId}/prices`;
    return this.getResults(path, (item, at) => ({
      productId: readNumber(item, 'productId', at),
      subTypeName: readString(item, 'subTypeName', at),
      marketPrice: readNullableNumber(item, 'marketPrice', at),
      lowPrice: readNullableNumber(item, 'lowPrice', at),
    }));
  }

  /** Respeita os 100 ms entre requisições pedidos pelo TCGCSV. */
  private async pace(): Promise<void> {
    if (this.requested) await this.sleep(TCGCSV_CONFIG.spacingMs);
    this.requested = true;
  }

  /** Envelope `{ success, errors, results }` (em `/prices` não há `totalItems`). */
  private async getResults<T>(
    path: string,
    read: (item: JsonObject, at: string) => T,
  ): Promise<T[]> {
    await this.pace();
    const body = await this.http.requestJson(path);
    try {
      const envelope = readObject(body, path);
      if (envelope['success'] !== true) {
        const errors = JSON.stringify(envelope['errors'] ?? null).slice(0, 200);
        throw this.invalid(path, `success != true (errors: ${errors})`);
      }
      return readArray(envelope['results'], `${path}.results`).map((raw, i) => {
        const at = `${path}.results[${i}]`;
        return read(readObject(raw, at), at);
      });
    } catch (error) {
      if (error instanceof ParseError) throw this.invalid(path, error.message);
      throw error;
    }
  }

  private invalid(path: string, message: string): ApiError {
    return new ApiError(
      'invalid-response',
      `Formato inesperado: ${message}`,
      new URL(path, this.baseUrl).toString(),
    );
  }
}
