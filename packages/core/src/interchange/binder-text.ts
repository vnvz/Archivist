import {
  BINDER_CONDITIONS,
  BINDER_FINISHES,
  BINDER_NOTE_MAX_LENGTH,
  BINDER_QUANTITY_MAX,
  DEFAULT_BINDER_CONDITION,
  DEFAULT_BINDER_FINISH,
  type Binder,
  type BinderCondition,
  type BinderEntry,
  type BinderFinish,
} from '../domain/binder';
import { binderLines, sortBinderLines } from '../domain/binder-view';
import { getDefaultEdition, type CardEdition, type CardId, type CatalogCard } from '../domain/card';
import { detectBinderCsv, parseCsv, unprotectCell, type BinderCsvColumn } from './binder-csv';
import type { CardLookup } from './types';

/**
 * Texto simples do binder (spec 12 §8; docs/IMPORT-EXPORT.md §5.1). Formato **próprio do
 * Archivist** (não é o de nenhuma outra ferramenta), uma entrada por linha:
 *
 *     3 Spirit of Fire [DOA Alter #001] [Foil, NM] // assinada
 *
 * quantidade, nome, `[coleção #número]`, `[acabamento, condição]` e, opcional, `// observação`.
 * Acabamentos e condições sempre em inglês (`Normal`, `Foil`, `Curio Foil`; `NM`…`DMG`),
 * para o texto ser reimportado em qualquer idioma. A primeira linha é o nome do binder.
 */

/** Nome do acabamento no texto e no CSV (fixo, em inglês). */
export const BINDER_FINISH_TEXT: Readonly<Record<BinderFinish, string>> = {
  normal: 'Normal',
  foil: 'Foil',
  'curio-foil': 'Curio Foil',
};

const editionTag = (edition: CardEdition | null, editionId: string) =>
  edition ? `${edition.set.prefix} #${edition.collectorNumber}` : `? ${editionId}`;

export function exportBinderText(
  binder: Pick<Binder, 'name' | 'entries'>,
  getCard: (cardId: CardId) => CatalogCard | undefined,
): string {
  const lines = sortBinderLines(binderLines(binder, getCard), 'name');
  if (lines.length === 0) return '';
  const body = lines.map(
    ({ entry, edition, name }) =>
      `${entry.quantity} ${name} [${editionTag(edition, entry.editionId)}] ` +
      `[${BINDER_FINISH_TEXT[entry.finish]}, ${entry.condition}]` +
      (entry.note ? ` // ${entry.note}` : ''),
  );
  return `${binder.name}\n\n${body.join('\n')}\n`;
}

// ---------------------------------------------------------------------------
// Importação (texto do Archivist ou CSV), com prévia
// ---------------------------------------------------------------------------

const fold = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');

/** Aceita `Foil`, `foil`, `Curio Foil`, `curio-foil`, `curio_foil`. */
export function parseBinderFinish(value: string): BinderFinish | null {
  const folded = fold(value);
  return (
    BINDER_FINISHES.find((f) => fold(f) === folded || fold(BINDER_FINISH_TEXT[f]) === folded) ??
    null
  );
}

export function parseBinderCondition(value: string): BinderCondition | null {
  const upper = value.trim().toUpperCase();
  return BINDER_CONDITIONS.find((c) => c === upper) ?? null;
}

/** `tag`: no texto, um item de `[acabamento, condição]` que não é nem um nem outro. */
export type BinderImportInvalidReason = 'format' | 'quantity' | 'finish' | 'condition' | 'tag';

/** O que a linha pediu, antes de resolver no catálogo. */
export interface BinderImportRequest {
  readonly quantity: number;
  readonly name: string;
  /** Prefixo da coleção (`DOA Alter`); `null` = não informado. */
  readonly setCode: string | null;
  readonly number: string | null;
  /** Rótulo de raridade do CSV (desempata edições com mesmo set e número). */
  readonly rarity: string | null;
  readonly finish: BinderFinish;
  readonly condition: BinderCondition;
  readonly note: string;
  readonly cardId: string | null;
  readonly editionId: string | null;
}

export type BinderImportProblem =
  /** Linha que não segue o formato (ou quantidade inválida). */
  | { readonly kind: 'invalid'; readonly reason: BinderImportInvalidReason }
  /** Nome não encontrado; sugestões de nomes parecidos. */
  | { readonly kind: 'unknown-card'; readonly suggestions: readonly CatalogCard[] }
  /** Mais de uma carta com o nome. */
  | { readonly kind: 'ambiguous-card'; readonly candidates: readonly CatalogCard[] }
  /** Carta encontrada, mas a edição pedida não existe (ou é ambígua). */
  | {
      readonly kind: 'unknown-edition' | 'ambiguous-edition';
      readonly card: CatalogCard;
      readonly candidates: readonly CardEdition[];
    };

export interface BinderImportRow {
  /** Linha física no texto colado (a partir de 1). */
  readonly line: number;
  readonly source: string;
  readonly request: BinderImportRequest | null;
  /** Resolvida: carta e edição do catálogo. */
  readonly card: CatalogCard | null;
  readonly edition: CardEdition | null;
  /** A edição não foi informada e veio a padrão da carta (aviso na prévia, nunca silencioso). */
  readonly assumedEdition: boolean;
  readonly problem: BinderImportProblem | null;
}

export interface BinderImportPreview {
  readonly format: 'text' | 'csv' | 'empty';
  /** Nome sugerido para um binder novo (1ª linha do texto), se houver. */
  readonly title: string | null;
  readonly rows: readonly BinderImportRow[];
}

const LINE =
  /^(\d+)\s*x?\s+(.+?)(?:\s+\[([^\]]*?)\s*#\s*([^\]\s]+)\s*\])?(?:\s+\[([^\]]*)\])?(?:\s+\/\/\s*(.*))?$/i;

function parseQuantity(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) && n >= 1 && n <= BINDER_QUANTITY_MAX ? n : null;
}

type Parsed =
  | { readonly ok: true; readonly request: BinderImportRequest }
  | { readonly ok: false; readonly reason: BinderImportInvalidReason };

function parseTextLine(source: string): Parsed {
  const match = LINE.exec(source.trim());
  if (!match) return { ok: false, reason: 'format' };
  const [, qty = '', name = '', setCode, number, tags, note] = match;
  const quantity = parseQuantity(qty);
  if (quantity === null) return { ok: false, reason: 'quantity' };
  let finish: BinderFinish = DEFAULT_BINDER_FINISH;
  let condition: BinderCondition = DEFAULT_BINDER_CONDITION;
  for (const tag of (tags ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)) {
    const f = parseBinderFinish(tag);
    const c = parseBinderCondition(tag);
    if (f) finish = f;
    else if (c) condition = c;
    else return { ok: false, reason: 'tag' };
  }
  return {
    ok: true,
    request: {
      quantity,
      name: name.trim(),
      setCode: setCode?.trim() || null,
      number: number?.trim() || null,
      rarity: null,
      finish,
      condition,
      note: (note ?? '').trim().slice(0, BINDER_NOTE_MAX_LENGTH),
      cardId: null,
      editionId: null,
    },
  };
}

function parseCsvRecord(cells: readonly string[], index: Map<BinderCsvColumn, number>): Parsed {
  const get = (column: BinderCsvColumn) => {
    const i = index.get(column);
    return i === undefined ? '' : unprotectCell(cells[i] ?? '').trim();
  };
  const quantity = parseQuantity(get('quantity'));
  if (quantity === null) return { ok: false, reason: 'quantity' };
  const finishRaw = get('finish');
  const conditionRaw = get('condition');
  const finish = finishRaw === '' ? DEFAULT_BINDER_FINISH : parseBinderFinish(finishRaw);
  if (!finish) return { ok: false, reason: 'finish' };
  const condition =
    conditionRaw === '' ? DEFAULT_BINDER_CONDITION : parseBinderCondition(conditionRaw);
  if (!condition) return { ok: false, reason: 'condition' };
  const name = get('name');
  const cardId = get('card_id') || null;
  if (name === '' && !cardId) return { ok: false, reason: 'format' };
  return {
    ok: true,
    request: {
      quantity,
      name,
      setCode: get('set_code') || null,
      number: get('number') || null,
      rarity: get('rarity') || null,
      finish,
      condition,
      note: get('note').slice(0, BINDER_NOTE_MAX_LENGTH),
      cardId,
      editionId: get('edition_id') || null,
    },
  };
}

const sameNumber = (a: string, b: string) =>
  a.replace(/^0+(?=.)/, '').toUpperCase() === b.replace(/^0+(?=.)/, '').toUpperCase();

/** Resolve carta e edição de um pedido no catálogo, sem nunca escolher em silêncio. */
function resolve(
  request: BinderImportRequest,
  lookup: CardLookup,
  rarityLabel: (rarity: number) => string,
): Pick<BinderImportRow, 'card' | 'edition' | 'assumedEdition' | 'problem'> {
  // 1. Ids oficiais (CSV exportado pelo Archivist).
  const byId = request.cardId ? lookup.getById(request.cardId) : undefined;
  let card: CatalogCard | null = byId ?? null;
  if (!card) {
    const found = lookup.findByName(request.name);
    if (found.length === 0) {
      return {
        card: null,
        edition: null,
        assumedEdition: false,
        problem: { kind: 'unknown-card', suggestions: lookup.suggest(request.name, 5) },
      };
    }
    if (found.length > 1) {
      return {
        card: null,
        edition: null,
        assumedEdition: false,
        problem: { kind: 'ambiguous-card', candidates: found },
      };
    }
    card = found[0] ?? null;
  }
  if (!card) throw new Error('unreachable');
  const exact = request.editionId
    ? card.editions.find((e) => e.id === request.editionId)
    : undefined;
  if (exact) return { card, edition: exact, assumedEdition: false, problem: null };
  // 2. Coleção e número (e a raridade, se o CSV trouxer, para desempatar).
  if (request.setCode !== null || request.number !== null) {
    const set = request.setCode?.toLowerCase() ?? null;
    let candidates = card.editions.filter(
      (e) =>
        (set === null || e.set.prefix.toLowerCase() === set) &&
        (request.number === null || sameNumber(e.collectorNumber, request.number)),
    );
    if (candidates.length > 1 && request.rarity) {
      const wanted = request.rarity.toLowerCase();
      const byRarity = candidates.filter((e) => rarityLabel(e.rarity).toLowerCase() === wanted);
      if (byRarity.length > 0) candidates = byRarity;
    }
    if (candidates.length === 1 && candidates[0]) {
      return { card, edition: candidates[0], assumedEdition: false, problem: null };
    }
    return {
      card,
      edition: null,
      assumedEdition: false,
      problem: {
        kind: candidates.length === 0 ? 'unknown-edition' : 'ambiguous-edition',
        card,
        candidates: candidates.length === 0 ? card.editions : candidates,
      },
    };
  }
  // 3. Sem edição informada: a padrão da carta, marcada na prévia.
  const fallback = getDefaultEdition(card);
  if (!fallback) {
    return {
      card,
      edition: null,
      assumedEdition: false,
      problem: { kind: 'unknown-edition', card, candidates: card.editions },
    };
  }
  return { card, edition: fallback, assumedEdition: true, problem: null };
}

/** Prévia da importação: cada linha com o que foi entendido e o que precisa de decisão. */
export function previewBinderImport(
  text: string,
  lookup: CardLookup,
  rarityLabel: (rarity: number) => string = String,
): BinderImportPreview {
  const separator = detectBinderCsv(text);
  const rows: BinderImportRow[] = [];
  const add = (line: number, source: string, parsed: Parsed) => {
    if (!parsed.ok) {
      rows.push({
        line,
        source,
        request: null,
        card: null,
        edition: null,
        assumedEdition: false,
        problem: { kind: 'invalid', reason: parsed.reason },
      });
      return;
    }
    rows.push({
      line,
      source,
      request: parsed.request,
      ...resolve(parsed.request, lookup, rarityLabel),
    });
  };

  if (separator) {
    const [header, ...records] = parseCsv(text, separator);
    const index = new Map<BinderCsvColumn, number>();
    header?.cells.forEach((cell, i) => {
      const column = cell.trim().toLowerCase() as BinderCsvColumn;
      if (!index.has(column)) index.set(column, i);
    });
    for (const record of records) {
      add(record.line, record.cells.join(separator), parseCsvRecord(record.cells, index));
    }
    return { format: records.length > 0 ? 'csv' : 'empty', title: null, rows };
  }

  let title: string | null = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const source = raw.trim();
    if (source === '' || source.startsWith('#')) return;
    // Primeira linha sem quantidade: o nome do binder (como na exportação).
    if (rows.length === 0 && title === null && !/^\d/.test(source)) {
      title = source;
      return;
    }
    add(i + 1, source, parseTextLine(source));
  });
  return { format: rows.length > 0 ? 'text' : 'empty', title, rows };
}

/**
 * Entradas a gravar a partir da prévia e das escolhas do usuário: `choices` dá, por linha,
 * a edição escolhida (`editionId` de `card`) para as linhas com problema; linhas sem escolha
 * e com problema ficam de fora (o usuário viu a lista na prévia). Repetidas são somadas ao
 * gravar (`mergeBinderEntries`).
 */
export function binderImportEntries(
  preview: BinderImportPreview,
  choices: ReadonlyMap<number, { readonly card: CatalogCard; readonly editionId: string }>,
): BinderEntry[] {
  const entries: BinderEntry[] = [];
  for (const row of preview.rows) {
    if (!row.request) continue;
    const choice = choices.get(row.line);
    const card = choice?.card ?? (row.problem ? null : row.card);
    const editionId = choice?.editionId ?? (row.problem ? null : row.edition?.id);
    if (!card || !editionId) continue;
    entries.push({
      cardId: card.id,
      editionId,
      finish: row.request.finish,
      condition: row.request.condition,
      quantity: row.request.quantity,
      nameSnapshot: card.name,
      note: row.request.note,
    });
  }
  return entries;
}
