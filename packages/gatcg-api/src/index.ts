export { GatcgApi, type CardSearchParams, type GatcgApiOptions } from './client';
export { API_CONFIG } from './config';
export { ApiError, isApiError, type ApiErrorKind } from './errors';
export { HttpClient, type FetchFn, type HttpClientOptions } from './http';
export {
  ParseError,
  readArray,
  readNullableNumber,
  readNullableString,
  readNumber,
  readObject,
  readString,
  type JsonObject,
} from './parse';
export { parseCard, type CardSearchPage, type RejectedCard } from './mappers';
export type { ApiMetaDto } from './dto';
