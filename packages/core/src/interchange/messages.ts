import type { Locale } from '../i18n';

/** Textos de importação e exportação por idioma. Exemplos de formato ficam iguais nos dois. */
export interface InterchangeMessages {
  // Texto do Omnidex
  readonly omnidexLabel: string;
  unknownSection(title: string): string;
  malformedLineX(text: string): string;
  malformedLine(text: string): string;
  missingSection(text: string): string;
  invalidQuantity(text: string): string;
  cardNotFound(name: string): string;
  ambiguousName(count: number, name: string): string;
  readonly emptyText: string;
  // Código do deck
  readonly deckCodeLabel: string;
  unknownCodeVersion(prefix: string): string;
  readonly invalidCode: string;
  readonly invalidCodeNameFormat: string;
  readonly invalidCodeNoFormat: string;
  invalidCodeZone(letter: string): string;
  invalidCodeEntry(raw: string, zone: string): string;
  codeCardNotFound(cardId: string, zone: string): string;
  unknownCard(cardId: string): string;
  readonly emptyCode: string;
  // Exportação
  appZoneIgnored(zone: string): string;
  exportedBySavedName(names: readonly string[]): string;
  ambiguousExport(names: readonly string[]): string;
}

const SECTIONS = 'Material Deck, Main Deck, Sideboard, Pantheon, Tokens';

const en: InterchangeMessages = {
  omnidexLabel: 'Omnidex (text)',
  unknownSection: (title) =>
    `Unknown section: "${title}". Accepted sections: ${SECTIONS} and Maybeboard. ` +
    'Cards in this section will not be imported.',
  malformedLineX: (text) =>
    `Invalid line: "${text}". Use "4 Name", without the "x" (Omnidex does not accept "4x").`,
  malformedLine: (text) =>
    `Invalid line: "${text}". The expected format is "quantity name" (e.g. "4 Slime Eruption").`,
  missingSection: (text) =>
    `"${text}" appears before any section (e.g. "# Main Deck") and will not be imported.`,
  invalidQuantity: (text) =>
    `Invalid quantity in "${text}" (expected a whole number from 1 to 99).`,
  cardNotFound: (name) => `Card not found in the catalog: "${name}".`,
  ambiguousName: (count, name) =>
    `There are ${count} cards named "${name}"; choose which to import.`,
  emptyText: 'No cards found in the text.',
  deckCodeLabel: 'Deck code',
  unknownCodeVersion: (prefix) =>
    `Code from a version this app does not know (${prefix}). Update the app.`,
  invalidCode: 'Invalid deck code.',
  invalidCodeNameFormat: 'Invalid deck code: corrupted name or format.',
  invalidCodeNoFormat: 'Invalid deck code: missing format.',
  invalidCodeZone: (letter) => `Invalid deck code: unknown or repeated zone "${letter}".`,
  invalidCodeEntry: (raw, zone) => `Invalid deck code: entry "${raw}" in ${zone}.`,
  codeCardNotFound: (cardId, zone) => `Card ${cardId} (${zone}) is not in the current catalog.`,
  unknownCard: (cardId) => `Unknown card (${cardId})`,
  emptyCode: 'The code has no cards.',
  appZoneIgnored: (zone) =>
    `${zone} is a zone of this app: Omnidex ignores this section on import.`,
  exportedBySavedName: (names) =>
    `Not in the current catalog (exported by their saved name): ${names.join(', ')}.`,
  ambiguousExport: (names) =>
    `This format identifies cards by name, and more than one card is named ${names.map((n) => `"${n}"`).join(', ')}: on import, it may become a different card.`,
};

const ptBR: InterchangeMessages = {
  omnidexLabel: 'Omnidex (texto)',
  unknownSection: (title) =>
    `Seção desconhecida: "${title}". Seções aceitas: ${SECTIONS} e Maybeboard. ` +
    'As cartas desta seção não serão importadas.',
  malformedLineX: (text) =>
    `Linha inválida: "${text}". Use "4 Nome", sem o "x" (o Omnidex não aceita "4x").`,
  malformedLine: (text) =>
    `Linha inválida: "${text}". O formato esperado é "quantidade nome" (ex.: "4 Slime Eruption").`,
  missingSection: (text) =>
    `"${text}" aparece antes de qualquer seção (ex.: "# Main Deck") e não será importada.`,
  invalidQuantity: (text) =>
    `Quantidade inválida em "${text}" (esperado número inteiro de 1 a 99).`,
  cardNotFound: (name) => `Carta não encontrada no catálogo: "${name}".`,
  ambiguousName: (count, name) =>
    `Existem ${count} cartas chamadas "${name}"; escolha qual importar.`,
  emptyText: 'Nenhuma carta encontrada no texto.',
  deckCodeLabel: 'Código do deck',
  unknownCodeVersion: (prefix) =>
    `Código de uma versão que este app não conhece (${prefix}). Atualize o app.`,
  invalidCode: 'Código de deck inválido.',
  invalidCodeNameFormat: 'Código de deck inválido: nome ou formato corrompido.',
  invalidCodeNoFormat: 'Código de deck inválido: formato ausente.',
  invalidCodeZone: (letter) =>
    `Código de deck inválido: zona "${letter}" desconhecida ou repetida.`,
  invalidCodeEntry: (raw, zone) => `Código de deck inválido: entrada "${raw}" em ${zone}.`,
  codeCardNotFound: (cardId, zone) => `Carta ${cardId} (${zone}) não está no catálogo atual.`,
  unknownCard: (cardId) => `Carta desconhecida (${cardId})`,
  emptyCode: 'O código não contém cartas.',
  appZoneIgnored: (zone) =>
    `${zone} é uma zona deste app: o Omnidex ignora essa seção ao importar.`,
  exportedBySavedName: (names) =>
    `Fora do catálogo atual (exportadas pelo nome salvo): ${names.join(', ')}.`,
  ambiguousExport: (names) =>
    `O formato identifica cartas pelo nome, e há mais de uma carta chamada ${names.map((n) => `"${n}"`).join(', ')}: ao importar, a carta pode ser outra.`,
};

export const INTERCHANGE_MESSAGES: Record<Locale, InterchangeMessages> = { en, 'pt-BR': ptBR };
