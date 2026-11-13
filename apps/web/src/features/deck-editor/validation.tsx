import { useMemo } from 'react';
import {
  validateDeck,
  type CardId,
  type Deck,
  type ValidationIssue,
  type ValidationReport,
  type ZoneId,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';

/** Validação do deck pelo ruleset oficial do snapshot do catálogo (recalculada a cada mudança). */
export function useDeckValidation(deck: Deck): ValidationReport {
  const { snapshot, data } = useCatalogContext();
  const ruleset = snapshot?.rulesets[deck.format] ?? null;
  return useMemo(
    () => validateDeck(deck, { ruleset, getCard: (id) => data?.byId.get(id) }),
    [deck, ruleset, data],
  );
}

/** Rótulos curtos exibidos junto da carta no deck. */
const CARD_BADGES: Partial<Record<ValidationIssue['code'], string>> = {
  LEGALITY_LIMIT: 'banida',
  QUANTITY_LIMIT: 'cópias acima do limite',
};

/** Selos de problema por carta e zona (a "zona incorreta" já vem da elegibilidade). */
export function cardIssueBadges(report: ValidationReport) {
  const badges = new Map<string, Set<string>>();
  for (const issue of report.issues) {
    const badge = CARD_BADGES[issue.code];
    if (!badge || issue.severity !== 'error') continue;
    for (const card of issue.cards) {
      const key = card.cardId;
      badges.set(key, (badges.get(key) ?? new Set()).add(badge));
    }
  }
  return (cardId: CardId, zone: ZoneId): readonly string[] =>
    zone === 'maybeboard' || zone === 'tokens' ? [] : [...(badges.get(cardId) ?? [])];
}

const STATUS_TEXT: Record<ValidationReport['status'], string> = {
  valid: 'Deck válido',
  invalid: 'Deck inválido',
  incomplete: 'Validação incompleta',
};

const SEVERITY_LABEL: Record<ValidationIssue['severity'], string> = {
  error: 'Erro',
  warning: 'Aviso',
  info: 'Informação',
};

export function ValidationPanel({
  report,
  formatLabel,
}: {
  readonly report: ValidationReport;
  readonly formatLabel: string;
}) {
  const { snapshot } = useCatalogContext();
  const errors = report.issues.filter((i) => i.severity === 'error').length;
  const warnings = report.issues.filter((i) => i.severity === 'warning').length;
  const counts = [
    errors > 0 ? `${errors} ${errors === 1 ? 'erro' : 'erros'}` : null,
    warnings > 0 ? `${warnings} ${warnings === 1 ? 'aviso' : 'avisos'}` : null,
  ].filter(Boolean);
  const order: ValidationIssue['severity'][] = ['error', 'warning', 'info'];
  const issues = [...report.issues].sort(
    (a, b) => order.indexOf(a.severity) - order.indexOf(b.severity),
  );
  const capturedAt = snapshot ? new Date(snapshot.generatedAt).toLocaleDateString('pt-BR') : null;

  return (
    <details className="validation" data-status={report.status} open={report.status !== 'valid'}>
      <summary className="validation__summary">
        <span className="validation__status" role="status">
          <span className="validation__icon" aria-hidden="true">
            {report.status === 'valid' ? '✓' : report.status === 'invalid' ? '✕' : '!'}
          </span>
          {STATUS_TEXT[report.status]} para {formatLabel}
        </span>
        {counts.length > 0 && <span className="muted small">{counts.join(' · ')}</span>}
      </summary>
      {issues.length > 0 && (
        <ul className="validation__issues">
          {issues.map((issue, index) => (
            <li key={index} data-severity={issue.severity}>
              <span className="visually-hidden">{SEVERITY_LABEL[issue.severity]}: </span>
              {issue.message}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small validation__source">
        {report.status === 'valid' &&
          'Todas as regras do ruleset oficial foram verificadas. Tokens e Maybeboard não contam. '}
        Regras: validador oficial do Omnidex
        {capturedAt ? ` (sincronizado em ${capturedAt})` : ''} e legalidade de cada carta na API
        oficial.
      </p>
    </details>
  );
}
