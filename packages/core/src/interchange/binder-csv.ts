import type { Binder } from '../domain/binder';
import { binderLines, sortBinderLines, type BinderLine } from '../domain/binder-view';
import type { CardId, CatalogCard } from '../domain/card';

/**
 * CSV do binder (spec 12 §8): uma linha por entrada, colunas fixas em inglês (estáveis para
 * reimportar em qualquer idioma). UTF-8 **com BOM** (o Excel reconhece os acentos), aspas
 * RFC 4180, fim de linha `\r\n`, separador escolhido (`,` ou `;`; o padrão do pt-BR é `;`,
 * porque o Excel em português usa a vírgula como decimal). Proteção contra injeção de
 * fórmula: célula de texto que começa com `=`, `+`, `-`, `@`, tab ou `\r` ganha um apóstrofo.
 *
 * `card_id` e `edition_id` (ids oficiais) vão no fim: a reimportação usa os ids quando
 * existem no catálogo, então o CSV também serve de **backup** completo do conteúdo do
 * binder (nome e notas do binder não entram; o arquivo leva o nome do binder).
 */

export type CsvSeparator = ',' | ';';

export const BINDER_CSV_COLUMNS = [
  'quantity',
  'name',
  'set',
  'set_code',
  'number',
  'rarity',
  'finish',
  'condition',
  'note',
  'card_id',
  'edition_id',
] as const;
export type BinderCsvColumn = (typeof BINDER_CSV_COLUMNS)[number];

const BOM = '﻿';
const FORMULA_START = /^[=+\-@\t\r]/;

/** Célula de texto: neutraliza fórmula e aplica as aspas do RFC 4180 quando preciso. */
export function csvCell(value: string, separator: CsvSeparator): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return safe.includes(separator) || /["\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface BinderCsvOptions {
  readonly separator: CsvSeparator;
  /** Rótulo da raridade (`/option/search` → `rarity`); sem catálogo, o número. */
  readonly rarityLabel?: (rarity: number) => string;
}

function row(line: BinderLine, options: BinderCsvOptions): string[] {
  const { entry, edition } = line;
  return [
    String(entry.quantity),
    line.name,
    edition?.set.name ?? '',
    edition?.set.prefix ?? '',
    edition?.collectorNumber ?? '',
    edition ? (options.rarityLabel?.(edition.rarity) ?? String(edition.rarity)) : '',
    entry.finish,
    entry.condition,
    entry.note,
    entry.cardId,
    entry.editionId,
  ];
}

/** CSV completo do binder, ordenado por nome (e set/número, acabamento, condição). */
export function binderCsv(
  binder: Pick<Binder, 'entries'>,
  getCard: (cardId: CardId) => CatalogCard | undefined,
  options: BinderCsvOptions,
): string {
  const lines = sortBinderLines(binderLines(binder, getCard), 'name');
  const out = [BINDER_CSV_COLUMNS.join(options.separator)];
  for (const line of lines) {
    out.push(
      row(line, options)
        .map((cell) => csvCell(cell, options.separator))
        .join(options.separator),
    );
  }
  return BOM + out.join('\r\n') + '\r\n';
}

/**
 * Lê um CSV (RFC 4180: aspas, aspas duplicadas, quebras de linha dentro de aspas). Tira o
 * BOM. Linhas totalmente vazias são ignoradas. Devolve as linhas com o número da linha
 * física em que cada registro começa (para os erros da prévia).
 */
export function parseCsv(
  text: string,
  separator: CsvSeparator,
): { readonly line: number; readonly cells: readonly string[] }[] {
  const source = text.startsWith(BOM) ? text.slice(1) : text;
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const push = () => {
    cells.push(cell);
    cell = '';
  };
  const end = () => {
    push();
    if (cells.some((c) => c.trim() !== '')) records.push({ line: start, cells });
    cells = [];
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === separator) push();
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      end();
      line++;
      start = line;
    } else cell += ch;
  }
  if (cell !== '' || cells.length > 0) end();
  return records;
}

/** Desfaz a proteção contra fórmula da exportação (`'=x` → `=x`) na reimportação. */
export const unprotectCell = (value: string): string =>
  /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;

/** Cabeçalho de CSV de binder? Devolve o separador usado, ou `null`. */
export function detectBinderCsv(text: string): CsvSeparator | null {
  const first = (text.startsWith(BOM) ? text.slice(1) : text).split(/\r?\n/, 1)[0] ?? '';
  const header = first.trim().toLowerCase();
  if (!header.startsWith('quantity')) return null;
  const sep = header.charAt('quantity'.length);
  return sep === ',' || sep === ';' ? sep : null;
}
