/**
 * Idiomas das mensagens geradas pelo domínio (validação, importação, exportação).
 * O app usa inglês por padrão; o português é a tradução mantida em paralelo.
 */
export type Locale = 'en' | 'pt-BR';

export const LOCALES: readonly Locale[] = ['en', 'pt-BR'];

export const DEFAULT_LOCALE: Locale = 'en';

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'pt-BR';
}

/** "1 card" / "2 cards" — número + singular/plural. */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
