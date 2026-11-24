/** Datas dos preços (Fase 17). */

/** "2026-11-23" (sem hora) formatada sem deslocar o dia pelo fuso. */
export function formatDay(day: string, locale: string): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone: 'UTC' }).format(date);
}

/** `last-updated.txt` vem como `2026-11-23T20:05:58+0000` (sem ":" no fuso). */
export function parseTcgcsvDate(value: string): Date | null {
  const date = new Date(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(date.getTime()) ? null : date;
}
