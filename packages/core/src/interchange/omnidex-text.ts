import type { CardId, CatalogCard, FormatId } from '../domain/card';
import {
  PANTHEON_FORMAT,
  createDeck,
  zonesForFormat,
  type Deck,
  type DeckId,
} from '../domain/deck';
import { addCard, normalizeDeckName } from '../domain/deck-ops';
import { ZONES, type ZoneId } from '../domain/zones';
import type { DeckRuleset } from '../catalog/types';
import { normalizeCardName } from './card-lookup';
import type {
  CardLookup,
  DeckImporter,
  ImportCandidate,
  ImportIssue,
  ImportPreview,
} from './types';

/**
 * Importação de decklists no formato de texto do Omnidex.
 *
 * Especificação usada (docs/IMPORT-EXPORT.md §2, verificada no validador
 * oficial em 2026-11-13 e na importação do Omnidex pelo usuário):
 * - Seções com títulos prefixados por `#`: `# Material Deck`, `# Main Deck`,
 *   `# Sideboard` (e `# Pantheon` no formato Pantheon). Os nomes vêm de
 *   `metadata.decks.*.name` do ruleset oficial. Maiúsculas e o espaço após `#`
 *   são opcionais.
 * - Linhas `N Nome da carta`; nomes podem conter vírgulas e apóstrofos.
 *   `4x Nome` e linhas sem quantidade são inválidas (`MALFORMED_LINE`).
 * - Linhas de carta antes de qualquer seção são inválidas.
 * - A mesma carta em várias linhas tem as quantidades somadas.
 *
 * Extensões deste app (não oficiais): seções `# Maybeboard` e `# Tokens`. O
 * validador oficial ignora `# Maybeboard`; `# Tokens` não foi testado nele.
 */

export const OMNIDEX_TEXT_FORMAT_ID = 'omnidex-text';

const normalizeHeader = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Títulos de seção reconhecidos → zona. Usa os nomes oficiais de todos os
 * rulesets e os rótulos das zonas próprias do app (Maybeboard, Tokens).
 */
export function omnidexSections(
  rulesets: Readonly<Record<FormatId, DeckRuleset>>,
): ReadonlyMap<string, ZoneId> {
  const sections = new Map<string, ZoneId>();
  for (const ruleset of Object.values(rulesets)) {
    for (const [zone, meta] of Object.entries(ruleset.metadata.decks)) {
      if (zone in ZONES) sections.set(normalizeHeader(meta.name), zone as ZoneId);
    }
  }
  sections.set(normalizeHeader(ZONES.maybeboard.label), 'maybeboard');
  sections.set(normalizeHeader(ZONES.tokens.label), 'tokens');
  return sections;
}

const HEADER = /^#\s*(.*)$/;
const CARD_LINE = /^(\d+)\s+(\S.*)$/;

export function createOmnidexTextImporter(sections: ReadonlyMap<string, ZoneId>): DeckImporter {
  return {
    id: OMNIDEX_TEXT_FORMAT_ID,
    label: 'Omnidex (texto)',
    detect: (input) => {
      const lines = input.split(/\r?\n/).map((l) => l.trim());
      return (
        lines.some((l) => HEADER.test(l) && sections.has(normalizeHeader(l.slice(1)))) &&
        lines.some((l) => CARD_LINE.test(l))
      );
    },
    parse: (input, lookup) => parseOmnidexText(input, lookup, sections),
  };
}

export function parseOmnidexText(
  input: string,
  lookup: CardLookup,
  sections: ReadonlyMap<string, ZoneId>,
): ImportPreview {
  const candidates: ImportCandidate[] = [];
  const issues: ImportIssue[] = [];
  // `undefined`: nenhuma seção ainda; `null`: seção desconhecida.
  let zone: ZoneId | null | undefined;

  input.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const text = raw.trim();
    if (text === '') return;

    const header = HEADER.exec(text);
    if (header) {
      const title = header[1] ?? '';
      zone = sections.get(normalizeHeader(title)) ?? null;
      if (zone === null) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_SECTION',
          line,
          message:
            `Seção desconhecida: "${title.trim()}". Seções aceitas: ` +
            `Material Deck, Main Deck, Sideboard, Pantheon, Tokens e Maybeboard. ` +
            'As cartas desta seção não serão importadas.',
        });
      }
      return;
    }

    const card = CARD_LINE.exec(text);
    if (!card) {
      issues.push({
        severity: 'error',
        code: 'MALFORMED_LINE',
        line,
        message: /^\d+x\s/i.test(text)
          ? `Linha inválida: "${text}". Use "4 Nome", sem o "x" (o Omnidex não aceita "4x").`
          : `Linha inválida: "${text}". O formato esperado é "quantidade nome" (ex.: "4 Slime Eruption").`,
      });
      return;
    }

    if (zone === undefined) {
      issues.push({
        severity: 'error',
        code: 'MISSING_SECTION',
        line,
        message: `"${text}" aparece antes de qualquer seção (ex.: "# Main Deck") e não será importada.`,
      });
      return;
    }
    if (zone === null) return; // já informado no título da seção

    const quantity = Number(card[1]);
    const rawName = (card[2] ?? '').trim();
    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      issues.push({
        severity: 'error',
        code: 'INVALID_QUANTITY',
        line,
        message: `Quantidade inválida em "${text}" (esperado número inteiro maior que zero).`,
      });
      return;
    }

    const matches = lookup.findByName(rawName);
    const suggestions = matches.length === 0 ? lookup.suggest(rawName) : [];
    candidates.push({ zone, quantity, rawName, line, matches, suggestions });
    if (matches.length === 0) {
      issues.push({
        severity: 'warning',
        code: 'CARD_NOT_FOUND',
        line,
        message: `Carta não encontrada no catálogo: "${rawName}".`,
      });
    } else if (matches.length > 1) {
      issues.push({
        severity: 'warning',
        code: 'AMBIGUOUS_NAME',
        line,
        message: `Existem ${matches.length} cartas chamadas "${matches[0]?.name}"; escolha qual importar.`,
      });
    }
  });

  if (candidates.length === 0 && !issues.some((i) => i.severity === 'error')) {
    issues.push({
      severity: 'error',
      code: 'EMPTY',
      message: 'Nenhuma carta encontrada no texto.',
    });
  }
  return { formatId: OMNIDEX_TEXT_FORMAT_ID, candidates, issues };
}

/**
 * Carta escolhida para cada linha que precisa de decisão (ambígua ou não
 * reconhecida), por número de linha. `null` ou ausente = não importar a linha.
 */
export type ImportChoices = ReadonlyMap<number, CardId | null>;

/** Carta que será importada para a linha, ou `null` se a linha será ignorada. */
export function resolveCandidate(
  candidate: ImportCandidate,
  choices: ImportChoices,
): CatalogCard | null {
  if (candidate.matches.length === 1) return candidate.matches[0] ?? null;
  const chosen = choices.get(candidate.line);
  if (!chosen) return null;
  return (
    [...candidate.matches, ...candidate.suggestions].find((card) => card.id === chosen) ?? null
  );
}

/** Formato sugerido: o do código do deck; senão Pantheon se a lista tiver a seção Pantheon. */
export function suggestedImportFormat(preview: ImportPreview, fallback: FormatId): FormatId {
  if (preview.deckFormat) return preview.deckFormat;
  return preview.candidates.some((c) => c.zone === 'pantheon') ? PANTHEON_FORMAT : fallback;
}

/** Zonas da lista que não existem no formato escolhido (ex.: Pantheon em Standard). */
export function zonesMissingInFormat(preview: ImportPreview, format: FormatId): readonly ZoneId[] {
  const allowed = zonesForFormat(format);
  return [...new Set(preview.candidates.map((c) => c.zone))].filter((z) => !allowed.includes(z));
}

export interface BuildImportInput {
  readonly preview: ImportPreview;
  readonly choices: ImportChoices;
  readonly id: DeckId;
  readonly name: string;
  readonly format: FormatId;
  readonly now: string;
}

export interface BuildImportResult {
  readonly deck: Deck;
  /** Linhas não importadas (não reconhecidas ou ambíguas sem escolha). */
  readonly skipped: readonly ImportCandidate[];
}

/**
 * Cria o deck a partir da prévia e das escolhas do usuário. As quantidades de
 * linhas repetidas são somadas; as zonas da lista são preservadas. Lança
 * `DeckOperationError` se alguma zona não existir no formato (verifique antes
 * com `zonesMissingInFormat`).
 */
export function buildImportedDeck({
  preview,
  choices,
  id,
  name,
  format,
  now,
}: BuildImportInput): BuildImportResult {
  let deck = createDeck({ id, name: normalizeDeckName(name), format, now });
  const skipped: ImportCandidate[] = [];
  for (const candidate of preview.candidates) {
    const card = resolveCandidate(candidate, choices);
    if (!card) {
      skipped.push(candidate);
      continue;
    }
    const editionId = card.editions.some((e) => e.id === candidate.editionId)
      ? (candidate.editionId ?? null)
      : null;
    deck = addCard(
      deck,
      candidate.zone,
      { cardId: card.id, name: card.name, editionId },
      candidate.quantity,
    );
  }
  return { deck, skipped };
}

/** Nome normalizado de uma linha (útil para agrupar linhas repetidas na prévia). */
export const importLineKey = (candidate: ImportCandidate) =>
  `${candidate.zone}:${normalizeCardName(candidate.rawName)}`;
