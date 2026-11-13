import type { CatalogCard, EditionId, FormatId } from '../domain/card';
import type { Deck } from '../domain/deck';
import type { ZoneId } from '../domain/zones';

/**
 * Contratos da camada de intercâmbio (importadores e exportadores).
 *
 * Cada formato externo (Omnidex, texto simples, JSON, imagem…) implementa estes
 * contratos sem conhecer a UI nem a persistência. O modelo `Deck` nunca é
 * alterado por um formato: exportadores leem, importadores produzem uma prévia.
 * Implementações: Fase 5 (ver docs/IMPORT-EXPORT.md).
 */

/** Resolve cartas do catálogo local. Fornecido pela camada de catálogo. */
export interface CardLookup {
  getById(id: string): CatalogCard | undefined;
  /** Todas as cartas com o nome exato (ignorando maiúsculas). Pode haver mais de uma. */
  findByName(name: string): readonly CatalogCard[];
  /** Cartas com nomes parecidos (sugestões para nomes não reconhecidos). */
  suggest(name: string, limit?: number): readonly CatalogCard[];
}

export interface ExportOptions {
  /** Zonas a incluir. Maybeboard e Tokens só entram se forem listados explicitamente. */
  readonly zones: readonly ZoneId[];
}

export interface ExportWarning {
  readonly code:
    'zone-not-supported' | 'card-not-in-catalog' | 'image-unavailable' | 'ambiguous-name';
  readonly message: string;
  readonly zone?: ZoneId;
}

export interface ExportResult<T> {
  readonly output: T;
  /** Limitações do formato que o usuário precisa conhecer antes de exportar. */
  readonly warnings: readonly ExportWarning[];
}

export interface DeckExporter<T> {
  readonly id: string;
  readonly label: string;
  /** Zonas que o formato de destino consegue representar. */
  readonly supportedZones: readonly ZoneId[];
  /** Zonas incluídas por padrão (Maybeboard e Tokens nunca estão aqui). */
  readonly defaultZones: readonly ZoneId[];
  export(
    deck: Deck,
    lookup: CardLookup,
    options: ExportOptions,
  ): ExportResult<T> | Promise<ExportResult<T>>;
}

export type ImportIssueSeverity = 'error' | 'warning' | 'info';

export interface ImportIssue {
  readonly severity: ImportIssueSeverity;
  readonly code: string;
  readonly message: string;
  /** Linha (1-based) da entrada original, quando aplicável. */
  readonly line?: number;
}

/** Linha importada ainda não resolvida para uma carta única. */
export interface ImportCandidate {
  readonly zone: ZoneId;
  readonly quantity: number;
  readonly rawName: string;
  readonly line: number;
  /** 0 = não reconhecida; 1 = resolvida; >1 = ambígua (o usuário escolhe). */
  readonly matches: readonly CatalogCard[];
  /** Para nomes não reconhecidos: cartas com nomes parecidos. */
  readonly suggestions: readonly CatalogCard[];
  /** Edição escolhida, quando o formato a representa (código do deck). */
  readonly editionId?: EditionId | null;
}

export interface ImportPreview {
  readonly formatId: string;
  readonly candidates: readonly ImportCandidate[];
  readonly issues: readonly ImportIssue[];
  /** Nome e formato do deck, quando o formato de origem os representa (código do deck). */
  readonly deckName?: string;
  readonly deckFormat?: FormatId;
}

export interface DeckImporter {
  readonly id: string;
  readonly label: string;
  /** Indica se o texto/arquivo parece estar neste formato (detecção automática). */
  detect(input: string): boolean;
  parse(input: string, lookup: CardLookup): ImportPreview;
}
