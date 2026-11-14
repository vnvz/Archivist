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
import { useI18n } from '../../i18n/store';

/** Validação do deck pelo ruleset oficial do snapshot do catálogo (recalculada a cada mudança). */
export function useDeckValidation(deck: Deck): ValidationReport {
  const { snapshot, data } = useCatalogContext();
  const { locale } = useI18n();
  const ruleset = snapshot?.rulesets[deck.format] ?? null;
  return useMemo(
    () => validateDeck(deck, { ruleset, getCard: (id) => data?.byId.get(id), locale }),
    [deck, ruleset, data, locale],
  );
}

/** Selos de problema por carta e zona (a "zona incorreta" já vem da elegibilidade). */
export function cardIssueBadges(
  report: ValidationReport,
  labels: { readonly banned: string; readonly overLimit: string },
) {
  // Rótulos curtos exibidos junto da carta no deck.
  const cardBadges: Partial<Record<ValidationIssue['code'], string>> = {
    LEGALITY_LIMIT: labels.banned,
    QUANTITY_LIMIT: labels.overLimit,
  };
  const badges = new Map<string, Set<string>>();
  for (const issue of report.issues) {
    const badge = cardBadges[issue.code];
    if (!badge || issue.severity !== 'error') continue;
    for (const card of issue.cards) {
      const key = card.cardId;
      badges.set(key, (badges.get(key) ?? new Set()).add(badge));
    }
  }
  return (cardId: CardId, zone: ZoneId): readonly string[] =>
    zone === 'maybeboard' || zone === 'tokens' ? [] : [...(badges.get(cardId) ?? [])];
}

export function ValidationPanel({
  report,
  formatLabel,
}: {
  readonly report: ValidationReport;
  readonly formatLabel: string;
}) {
  const { snapshot } = useCatalogContext();
  const { m, date } = useI18n();
  const t = m.validation;
  const errors = report.issues.filter((i) => i.severity === 'error').length;
  const warnings = report.issues.filter((i) => i.severity === 'warning').length;
  const counts = [
    errors > 0 ? t.errors(errors) : null,
    warnings > 0 ? t.warnings(warnings) : null,
  ].filter(Boolean);
  const order: ValidationIssue['severity'][] = ['error', 'warning', 'info'];
  const issues = [...report.issues].sort(
    (a, b) => order.indexOf(a.severity) - order.indexOf(b.severity),
  );
  const capturedAt = snapshot ? date(snapshot.generatedAt) : null;

  return (
    <details className="validation" data-status={report.status} open={report.status !== 'valid'}>
      <summary className="validation__summary">
        <span className="validation__status" role="status">
          <span className="validation__icon" aria-hidden="true">
            {report.status === 'valid' ? '✓' : report.status === 'invalid' ? '✕' : '!'}
          </span>
          {t.status[report.status](formatLabel)}
        </span>
        {counts.length > 0 && <span className="muted small">{counts.join(' · ')}</span>}
      </summary>
      {issues.length > 0 && (
        <ul className="validation__issues">
          {issues.map((issue, index) => (
            <li key={index} data-severity={issue.severity}>
              <span className="visually-hidden">{t.severity[issue.severity]}: </span>
              {issue.message}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small validation__source">
        {report.status === 'valid' && t.allChecked}
        {t.source(capturedAt)}
      </p>
    </details>
  );
}
