import { Suspense, useMemo, useState } from 'react';
import {
  DeckOperationError,
  encodeDeckCode,
  buildImportedDeck,
  checkName,
  createCardLookup,
  parseDeckCode,
  type Deck,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { navigate, routeHref } from '../../routing';
import { newDeckId, nowIso } from '../../services';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { DeckView } from '../deck-editor/DeckView';
import { useListOrganization } from '../../ui/list-organization';
import { ListOrganizationControl } from '../../ui/ListOrganizationControl';
import { cardIssueBadges, useDeckValidation } from '../deck-editor/validation';
import { DeckSummary } from '../deck-editor/DeckSummary';
import { useZoneTargeting } from '../deck-editor/zone-targeting';
import { describeDeckError, saveNewDeck } from '../decks/deck-actions';
import { useFormatOptions } from '../decks/formats';
import { lazyNamed, useOpenedOnce } from '../../ui/lazy';
import { CopyButton } from '../export/copy-button';
import { shareUrl } from './share-link';

/** Sem escolhas manuais: no código, cada carta já vem pelo id oficial. */
const NO_CHOICES = new Map<number, null>();
const PREVIEW_ID = 'shared-deck-preview';
const noApply = () => false;

export type Shared =
  | { readonly kind: 'ok'; readonly deck: Deck; readonly skipped: number }
  | { readonly kind: 'invalid' };

/**
 * Deck de um código de compartilhamento, montado com o catálogo (`null`
 * enquanto o catálogo carrega). Usado pela tela do deck compartilhado e pela
 * impressão de proxies de um deck compartilhado.
 */
const ExportDialog = lazyNamed(() => import('../export/ExportDialog'), 'ExportDialog');

export function useSharedDeck(code: string): Shared | null {
  const { data } = useCatalogContext();
  const { m, locale } = useI18n();
  const t = m.share;
  return useMemo<Shared | null>(() => {
    if (!data) return null;
    if (!code) return { kind: 'invalid' };
    const preview = parseDeckCode(code, createCardLookup([...data.byId.values()]), locale);
    if (preview.issues.some((issue) => issue.severity === 'error') || !preview.deckFormat) {
      return { kind: 'invalid' };
    }
    try {
      const { deck, skipped } = buildImportedDeck({
        preview,
        choices: NO_CHOICES,
        id: PREVIEW_ID,
        // O link pode ter sido montado à mão, sem passar pelo app: um nome recusado pelo
        // filtro (core/moderation) não é exibido; vale "Deck compartilhado" (também na cópia).
        name: preview.deckName && checkName(preview.deckName).ok ? preview.deckName : t.label,
        format: preview.deckFormat,
        now: nowIso(),
      });
      return { kind: 'ok', deck, skipped: skipped.length };
    } catch (error) {
      if (error instanceof DeckOperationError) return { kind: 'invalid' };
      throw error;
    }
  }, [code, data, locale, t.label]);
}

/**
 * Deck aberto por um link de compartilhamento (`#/share/<código>`): mostra o
 * deck como no editor, só para leitura (validação, estatísticas, cartas), e
 * oferece salvar uma cópia nos decks de quem abriu. Nada é gravado sem o clique.
 */
export function SharedDeck({ code }: { readonly code: string }) {
  const { m } = useI18n();
  const t = m.share;
  const shared = useSharedDeck(code);

  useDocumentTitle(shared?.kind === 'ok' ? shared.deck.name : t.label);

  if (!shared) {
    return (
      <p className="muted" role="status">
        {t.loading}
      </p>
    );
  }
  if (shared.kind === 'invalid') {
    return (
      <div className="panel shared-deck__invalid" role="alert">
        <h2>{t.invalidTitle}</h2>
        <p className="muted">{t.invalidText}</p>
        <a className="button" href={routeHref({ name: 'import' })}>
          {t.goImport}
        </a>
        <ReportProblemButton />
      </div>
    );
  }
  return <SharedDeckView deck={shared.deck} skipped={shared.skipped} />;
}

function SharedDeckView({ deck, skipped }: { readonly deck: Deck; readonly skipped: number }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.share;
  const { labelOf } = useFormatOptions();
  const validation = useDeckValidation(deck);
  const targeting = useZoneTargeting(deck);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportReady = useOpenedOnce(exporting);
  const [organization, setOrganization] = useListOrganization();

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const now = nowIso();
      const saved = await saveNewDeck({ ...deck, id: newDeckId(), createdAt: now, updatedAt: now });
      navigate({ name: 'deck', id: saved.id });
    } catch (failure) {
      setError(describeDeckError(failure));
      setSaving(false);
    }
  };

  return (
    <div className="shared-deck">
      <header className="page-header shared-deck__header">
        <div>
          <p className="shared-deck__label">{t.label}</p>
          <h2>{deck.name}</h2>
          <p className="muted small">{t.format(labelOf(deck.format))}</p>
        </div>
        <div className="shared-deck__actions">
          <button type="button" className="button" disabled={saving} onClick={() => void save()}>
            {saving ? t.saving : t.save}
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setExporting(true)}
          >
            {m.editor.export}
          </button>
          <CopyButton text={shareUrl(deck)} label={t.copyLink} secondary />
        </div>
      </header>
      {/* Quem recebe o link pode levar a lista ao Omnidex ou gerar a imagem sem salvar o deck. */}
      {exportReady && (
        <Suspense fallback={null}>
          <ExportDialog
            open={exporting}
            onClose={() => setExporting(false)}
            deck={deck}
            formatLabel={labelOf(deck.format)}
            validation={validation}
            printHref={routeHref({
              name: 'print',
              source: { kind: 'share', code: encodeDeckCode(deck) },
            })}
          />
        </Suspense>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {skipped > 0 && (
        <p className="alert alert--warning small" role="status">
          {t.skipped(skipped)}
        </p>
      )}
      <p className="muted small">{t.notesNote}</p>
      <section className="editor-deck shared-deck__body" aria-label={deck.name}>
        <DeckSummary deck={deck} report={validation} formatLabel={labelOf(deck.format)} />
        <div className="deck-toolbar">
          <ListOrganizationControl value={organization} onChange={setOrganization} />
        </div>
        <DeckView
          organization={organization}
          deck={deck}
          data={data}
          mode="images"
          targeting={targeting}
          issueBadges={cardIssueBadges(validation, {
            banned: m.deckView.badgeBanned,
            overLimit: m.deckView.badgeOverLimit,
          })}
          deckAdd={undefined}
          apply={noApply}
          readOnly
        />
      </section>
    </div>
  );
}
