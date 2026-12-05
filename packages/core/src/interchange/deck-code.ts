import type { FormatId } from '../domain/card';
import type { Deck } from '../domain/deck';
import { DECK_QUANTITY_MAX } from '../domain/deck-ops';
import { ZONE_IDS, ZONES, type ZoneId } from '../domain/zones';
import type { CardLookup, ImportCandidate, ImportIssue, ImportPreview } from './types';
import { DEFAULT_LOCALE, type Locale } from '../i18n';
import { INTERCHANGE_MESSAGES } from './messages';

/**
 * Código do deck: texto compacto, copiável, com o deck inteiro (todas as
 * zonas, quantidades, edições escolhidas, nome e formato). Formato próprio
 * deste app (não é do Omnidex), para compartilhar e restaurar decks.
 *
 *   GADB1;{nome};{formato};{zona};{zona}…
 *   zona    = letra da zona + entradas separadas por ","
 *   entrada = uuid oficial da carta (10 caracteres) + quantidade
 *             [+ "*" + uuid da edição]
 *
 * Nome e formato usam `encodeURIComponent`. Ex.:
 *   GADB1;Silvie;STANDARD;Mabcdefghij1;Dklmnopqrst4*uvwxyzABCD
 *
 * Versionado pelo prefixo: versões futuras usam outro número e esta continua
 * legível. Notas do deck não entram (deixariam o código longo).
 */

export const DECK_CODE_PREFIX = 'GADB1';
export const DECK_CODE_FORMAT_ID = 'deck-code';

const ZONE_LETTERS: Readonly<Record<ZoneId, string>> = {
  material: 'M',
  main: 'D',
  sideboard: 'S',
  pantheon: 'P',
  song: 'N',
  tokens: 'T',
  maybeboard: 'Y',
};
const LETTER_ZONES = new Map(Object.entries(ZONE_LETTERS).map(([zone, l]) => [l, zone as ZoneId]));

const ID = '[0-9A-Za-z]{10}';
const ENTRY = new RegExp(`^(${ID})([1-9]\\d{0,3})(?:\\*(${ID}))?$`);

export function encodeDeckCode(deck: Deck): string {
  const zones = ZONE_IDS.filter((zone) => deck.zones[zone].length > 0).map(
    (zone) =>
      ZONE_LETTERS[zone] +
      deck.zones[zone]
        .map((e) => `${e.cardId}${e.quantity}${e.editionId ? `*${e.editionId}` : ''}`)
        .join(','),
  );
  return [
    DECK_CODE_PREFIX,
    encodeURIComponent(deck.name),
    encodeURIComponent(deck.format),
    ...zones,
  ].join(';');
}

/** Backup de vários decks: um código por linha. */
export function encodeDeckBackup(decks: readonly Deck[]): string {
  return decks.map(encodeDeckCode).join(String.fromCharCode(10)) + String.fromCharCode(10);
}

/** Códigos de deck de um texto (um por linha); linhas que não são código são ignoradas. */
export function splitDeckCodes(input: string): string[] {
  return input
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter((line) => /^GADB\d+;/.test(line));
}

/** O texto parece um código de deck (para escolher o importador). */
export function isDeckCode(input: string): boolean {
  return /^GADB\d+;/.test(input.trim());
}

function invalid(message: string): ImportPreview {
  return {
    formatId: DECK_CODE_FORMAT_ID,
    candidates: [],
    issues: [{ severity: 'error', code: 'INVALID_CODE', message }],
  };
}

/**
 * Lê um código de deck e monta a prévia de importação. Cartas que não estão no
 * catálogo viram linhas não resolvidas (o usuário vê e decide), nunca somem.
 * "Linha" = posição da carta no código (1, 2, 3…).
 */
export function parseDeckCode(
  input: string,
  lookup: CardLookup,
  locale: Locale = DEFAULT_LOCALE,
): ImportPreview {
  const t = INTERCHANGE_MESSAGES[locale];
  const parts = input.trim().replace(/\s+/g, '').split(';');
  const [prefix, rawName, rawFormat, ...zoneParts] = parts;
  if (prefix !== DECK_CODE_PREFIX) {
    return invalid(prefix?.startsWith('GADB') ? t.unknownCodeVersion(prefix) : t.invalidCode);
  }
  let name: string;
  let format: FormatId;
  try {
    name = decodeURIComponent(rawName ?? '');
    format = decodeURIComponent(rawFormat ?? '');
  } catch {
    return invalid(t.invalidCodeNameFormat);
  }
  if (!format) return invalid(t.invalidCodeNoFormat);

  const candidates: ImportCandidate[] = [];
  const issues: ImportIssue[] = [];
  const seen = new Set<ZoneId>();
  let position = 0;
  for (const part of zoneParts) {
    const zone = LETTER_ZONES.get(part.charAt(0));
    if (!zone || seen.has(zone)) {
      return invalid(t.invalidCodeZone(part.charAt(0)));
    }
    seen.add(zone);
    for (const raw of part.slice(1).split(',')) {
      const match = ENTRY.exec(raw);
      if (!match) return invalid(t.invalidCodeEntry(raw, ZONES[zone].label));
      const [, cardId = '', quantity = '0', editionId] = match;
      // Teto de sanidade (spec 10): o mesmo que o app e o banco aceitam por carta e zona.
      if (Number(quantity) > DECK_QUANTITY_MAX)
        return invalid(t.invalidCodeEntry(raw, ZONES[zone].label));
      position += 1;
      const card = lookup.getById(cardId);
      if (!card) {
        issues.push({
          severity: 'warning',
          code: 'CARD_NOT_FOUND',
          line: position,
          message: t.codeCardNotFound(cardId, ZONES[zone].label),
        });
      }
      candidates.push({
        zone,
        quantity: Number(quantity),
        rawName: card?.name ?? t.unknownCard(cardId),
        line: position,
        matches: card ? [card] : [],
        suggestions: [],
        editionId: editionId ?? null,
      });
    }
  }
  if (candidates.length === 0) {
    issues.push({ severity: 'error', code: 'EMPTY', message: t.emptyCode });
  }
  return { formatId: DECK_CODE_FORMAT_ID, candidates, issues, deckName: name, deckFormat: format };
}
