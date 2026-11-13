/**
 * Leitores mínimos para validar JSON desconhecido em tempo de execução, sem
 * dependências externas. Cada falha gera um `ParseError` com o caminho do campo,
 * o que torna mudanças de formato da API fáceis de diagnosticar.
 */
export class ParseError extends Error {
  override readonly name = 'ParseError';
  readonly path: string;

  constructor(path: string, expected: string, received: unknown) {
    super(`${path}: esperado ${expected}, recebido ${typeLabel(received)}`);
    this.path = path;
  }
}

function typeLabel(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

export type JsonObject = Readonly<Record<string, unknown>>;

export function readObject(value: unknown, path: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ParseError(path, 'objeto', value);
  }
  return value as JsonObject;
}

export function readArray(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new ParseError(path, 'array', value);
  return value;
}

export function readString(obj: JsonObject, key: string, path: string): string {
  const value = obj[key];
  if (typeof value !== 'string') throw new ParseError(`${path}.${key}`, 'string', value);
  return value;
}

/** Aceita string, `null` ou ausência (→ `null`). */
export function readNullableString(obj: JsonObject, key: string, path: string): string | null {
  const value = obj[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new ParseError(`${path}.${key}`, 'string | null', value);
  return value;
}

export function readNumber(obj: JsonObject, key: string, path: string): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ParseError(`${path}.${key}`, 'number', value);
  }
  return value;
}

/** Aceita número, `null` ou ausência (→ `null`). */
export function readNullableNumber(obj: JsonObject, key: string, path: string): number | null {
  const value = obj[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ParseError(`${path}.${key}`, 'number | null', value);
  }
  return value;
}

export function readBoolean(obj: JsonObject, key: string, path: string): boolean {
  const value = obj[key];
  if (typeof value !== 'boolean') throw new ParseError(`${path}.${key}`, 'boolean', value);
  return value;
}

/** Array de strings; ausência ou `null` → `[]`. */
export function readStringArray(obj: JsonObject, key: string, path: string): string[] {
  const value = obj[key];
  if (value === null || value === undefined) return [];
  const arr = readArray(value, `${path}.${key}`);
  return arr.map((item, i) => {
    if (typeof item !== 'string') throw new ParseError(`${path}.${key}[${i}]`, 'string', item);
    return item;
  });
}

export function readEnum<const T extends string>(
  obj: JsonObject,
  key: string,
  allowed: readonly T[],
  path: string,
): T {
  const value = obj[key];
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ParseError(`${path}.${key}`, allowed.join(' | '), value);
  }
  return value as T;
}
