import { Suspense, useEffect, useId, useMemo, useState } from 'react';
import {
  WANT_NOTE_MAX_LENGTH,
  WANTLIST_NAME_MAX_LENGTH,
  addWant,
  changeWantQuantity,
  countWants,
  countWantsOf,
  getDefaultEdition,
  refreshWantNameSnapshots,
  removeWant,
  assertNameAllowed,
  renameWantlist,
  setWantEdition,
  setWantNote,
  setWantlistNotes,
  wantKeyString,
  wantLines,
  ZONES,
  WANT_SECTION_FORMAT,
  groupWantSections,
  type WantSectionDoubt,
  type CatalogCard,
  WANTLIST_NOTES_MAX_LENGTH,
  type WantLine,
  type Wantlist,
  type WantlistId,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { routeHref } from '../../routing';
import { CardImage } from '../../ui/CardImage';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import { HistoryButtons, useUndoShortcuts } from '../../ui/HistoryButtons';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { PHONE_QUERY, useMediaQuery } from '../../ui/useMediaQuery';
import { CatalogPane } from '../../ui/CatalogPane';
import { useCatalogCollapsed } from '../../ui/catalog-pane';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';
import { CatalogBrowser, type DeckAddOptions } from '../catalog-browser/CatalogBrowser';
import { editionImageUrl, rarityLabel } from '../catalog-browser/format';
import { SaveIndicator } from '../deck-editor/SaveIndicator';
import type { WantAddMode } from './AddToWantlist';
import { lazyNamed, useOpenedOnce } from '../../ui/lazy';
import { WantPricePanel, WantPriceTag } from '../prices/WantPricePanel';
import { useWantlistEditor, type WantlistEditor as Editor } from './useWantlistEditor';
import { EditModeToggle } from '../../ui/EditModeToggle';
import { initialEditMode, saveEditMode, type EditMode } from '../../ui/edit-mode';

/** Tela de uma wantlist: busca de cartas à esquerda, cartas procuradas à direita. */
const WantlistExportDialog = lazyNamed(
  () => import('./WantlistExportDialog'),
  'WantlistExportDialog',
);

export function WantlistEditor({ id }: { readonly id: WantlistId }) {
  const editor = useWantlistEditor(id);
  const { state } = editor;
  const { m } = useI18n();
  const t = m.wantlistEditor;
  useDocumentTitle(
    state.phase === 'ready'
      ? state.wantlist.name
      : state.phase === 'loading'
        ? t.opening
        : t.notFound,
  );

  if (state.phase === 'ready') return <EditorView wantlist={state.wantlist} editor={editor} />;

  const texts: Record<Exclude<typeof state.phase, 'ready'>, [string, string | null]> = {
    loading: [t.opening, null],
    'not-found': [t.notFound, t.notFoundDetail],
    deleted: [t.deleted, t.deletedDetail],
    unreadable: [t.unreadable, 'message' in state ? state.message : null],
    error: [t.openError, 'message' in state ? state.message : null],
  };
  const [title, detail] = texts[state.phase];
  return (
    <section className="panel" aria-busy={state.phase === 'loading'}>
      <h2>{title}</h2>
      {detail && <p className="muted">{detail}</p>}
      {state.phase === 'error' && (
        <button type="button" className="button" onClick={editor.reload}>
          {m.common.retry}
        </button>
      )}
      {(state.phase === 'error' || state.phase === 'unreadable') && <ReportProblemButton />}
      {state.phase !== 'loading' && (
        <a className="button button--secondary" href={routeHref({ name: 'wantlists' })}>
          {t.back}
        </a>
      )}
    </section>
  );
}

function EditorView({
  wantlist,
  editor,
}: {
  readonly wantlist: Wantlist;
  readonly editor: Editor;
}) {
  const { data, snapshot } = useCatalogContext();
  const { apply, saveStatus, undo, redo } = editor;
  const [pane, setPane] = useState<'search' | 'list'>('search');
  const [catalogCollapsed, setCatalogCollapsed] = useCatalogCollapsed();
  const [exporting, setExporting] = useState(false);
  const exportReady = useOpenedOnce(exporting);
  const [selected, setSelected] = useState<CatalogCard | null>(null);
  // F01: último modo usado (preferência única); wantlist vazia abre em Editar, como o deck novo.
  const [editMode, setEditMode] = useState<EditMode>(() =>
    initialEditMode(wantlist.entries.length === 0),
  );
  const viewing = editMode === 'view';
  const changeEditMode = (next: EditMode) => {
    setEditMode(next);
    saveEditMode(next);
    if (next === 'view') setPane('list');
  };
  const readOnly = saveStatus.state === 'read-only';
  const phone = useMediaQuery(PHONE_QUERY);
  const { m, locale } = useI18n();
  const t = m.wantlistEditor;

  useUndoShortcuts(undo, redo);

  // Com o catálogo disponível, atualiza nomes salvos de cartas renomeadas.
  useEffect(() => {
    if (data) {
      apply((w) => refreshWantNameSnapshots(w, (cardId) => data.byId.get(cardId)?.name), {
        record: false,
      });
    }
  }, [data, apply]);

  const lines = useMemo(
    () => wantLines(wantlist, (cardId) => data?.byId.get(cardId), locale),
    [wantlist, data, locale],
  );
  const total = countWants(wantlist);
  // F04: Material e Main pela regra do deckbuilder (ruleset Standard); calculado, nunca gravado.
  const ruleset = data ? (snapshot?.rulesets[WANT_SECTION_FORMAT] ?? null) : null;
  const sections = useMemo(() => groupWantSections(lines, ruleset), [lines, ruleset]);

  // "+" na busca: uma cópia, qualquer versão.
  const quickAdd: DeckAddOptions | undefined = readOnly
    ? undefined
    : {
        destination: () => ({ label: wantlist.name }),
        countFor: (card) => countWantsOf(wantlist, card.id),
        onAdd: (card) => apply((w) => addWant(w, { cardId: card.id, name: card.name })),
      };
  // No detalhe da carta: versão, quantidade e observação.
  const want: WantAddMode | undefined =
    readOnly || viewing
      ? undefined
      : {
          kind: 'fixed',
          name: wantlist.name,
          onAdd: (card, editionId, quantity, note) =>
            apply((w) =>
              addWant(w, { cardId: card.id, name: card.name, editionId }, quantity, note),
            ),
        };

  return (
    <div className="deck-editor">
      <div className="editor-header">
        <a className="button button--ghost button--compact" href={routeHref({ name: 'wantlists' })}>
          {t.myWantlists}
        </a>
        <NameInput
          key={wantlist.name}
          name={wantlist.name}
          disabled={readOnly}
          onCommit={(name) =>
            apply((w) => {
              assertNameAllowed(name, 'wantlist');
              return renameWantlist(w, name);
            })
          }
        />
        {!readOnly && (
          <HistoryButtons
            canUndo={editor.canUndo}
            canRedo={editor.canRedo}
            onUndo={undo}
            onRedo={redo}
          />
        )}
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setExporting(true)}
        >
          {m.editor.export}
        </button>
        <SaveIndicator
          status={saveStatus}
          onRetry={editor.retrySave}
          onReload={editor.reload}
          onOverwrite={editor.overwrite}
        />
      </div>

      {exportReady && (
        <Suspense fallback={null}>
          <WantlistExportDialog
            open={exporting}
            onClose={() => setExporting(false)}
            wantlist={wantlist}
          />
        </Suspense>
      )}

      {editor.operationError && (
        <p className="alert alert--error" role="alert">
          {editor.operationError}
        </p>
      )}

      <div className="editor-tabs" role="tablist" aria-label={m.editor.sections} hidden={viewing}>
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'search'}
          className="editor-tab"
          onClick={() => setPane('search')}
        >
          {m.editor.searchTab}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'list'}
          className="editor-tab"
          onClick={() => setPane('list')}
        >
          {t.listTab(total)}
        </button>
      </div>

      <div
        className="editor-layout"
        data-pane={pane === 'list' || viewing ? 'deck' : 'search'}
        data-mode={editMode}
        data-catalog={catalogCollapsed ? 'collapsed' : 'open'}
      >
        <CatalogPane
          label={m.editor.searchTab}
          collapsed={catalogCollapsed}
          onCollapsedChange={setCatalogCollapsed}
          hidden={viewing}
        >
          {!data && <p className="muted small">{t.noCatalog}</p>}
          <CatalogBrowser deck={quickAdd} want={want} compact />
        </CatalogPane>
        <section className="editor-deck" aria-label={t.region(wantlist.name)}>
          {lines.length > 0 && <WantPricePanel wantlist={wantlist} />}
          <div className="deck-toolbar">
            <EditModeToggle mode={editMode} onChange={changeEditMode} />
          </div>
          <h3 className="deck-zone__title">
            {t.wanted}
            <span className="deck-zone__count">{total}</span>
          </h3>
          {lines.length === 0 && viewing ? (
            <p className="muted small">{m.editMode.viewEmpty}</p>
          ) : lines.length === 0 ? (
            <div className="empty-deck">
              <p className="empty-deck__title">{t.emptyTitle}</p>
              <p className="muted small">{t.emptyHint(phone)}</p>
              {phone && (
                <button type="button" className="button" onClick={() => setPane('search')}>
                  {m.editor.searchTab}
                </button>
              )}
            </div>
          ) : (
            <>
              {!viewing && (
                <p className="muted small">
                  {t.versionHelp} {t.sectionsHelp}
                </p>
              )}
              {sections.map((group) => (
                <section
                  key={group.section}
                  className="want-section"
                  aria-labelledby={`want-section-${group.section}`}
                >
                  <h4 id={`want-section-${group.section}`} className="deck-zone__title">
                    {ZONES[group.section].label}
                    <span className="deck-zone__count">{group.count}</span>
                  </h4>
                  {group.lines.length === 0 ? (
                    <p className="muted small deck-zone__empty">{m.deckView.empty}</p>
                  ) : (
                    <ul className="want-entries">
                      {group.lines.map((line) => (
                        <WantRow
                          key={wantKeyString(line.entry)}
                          line={line}
                          doubt={line.doubt}
                          data={data}
                          editor={editor}
                          readOnly={readOnly}
                          viewing={viewing}
                          onOpen={setSelected}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </>
          )}
          {viewing ? (
            wantlist.notes.trim() !== '' && (
              <section className="deck-notes" aria-labelledby="want-notes-title">
                <h3 id="want-notes-title" className="field__label">
                  {t.notes}
                </h3>
                <p className="deck-notes__text">{wantlist.notes}</p>
              </section>
            )
          ) : (
            <label className="field deck-notes">
              <span className="field__label">{t.notes}</span>
              <textarea
                key={`${wantlist.id}:${wantlist.notes}`}
                defaultValue={wantlist.notes}
                rows={3}
                maxLength={WANTLIST_NOTES_MAX_LENGTH}
                placeholder={t.notesPlaceholder}
                disabled={readOnly}
                onBlur={(e) => {
                  const notes = e.target.value;
                  apply((w) => setWantlistNotes(w, notes));
                }}
              />
            </label>
          )}
        </section>
      </div>

      {data && (
        <CardDetailDialog
          card={selected}
          data={data}
          want={want}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function WantRow({
  line,
  doubt,
  data,
  editor,
  readOnly,
  viewing,
  onOpen,
}: {
  readonly line: WantLine;
  /** Seção incerta (F04): a entrada fica no Main com este aviso. */
  readonly doubt: WantSectionDoubt | null;
  readonly data: CatalogData | null;
  readonly editor: Editor;
  readonly readOnly: boolean;
  /** Modo Visualizar (F01): versão e observação como texto, sem controles. */
  readonly viewing: boolean;
  readonly onOpen: (card: CatalogCard) => void;
}) {
  const { entry, card, name } = line;
  const { apply } = editor;
  const { m } = useI18n();
  const t = m.wantlistEditor;
  const key = { cardId: entry.cardId, editionId: entry.editionId };
  const edition = card
    ? (card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card))
    : null;
  const imageUrl = data ? editionImageUrl(data.imageBaseUrl, edition) : null;
  const missingEdition =
    card !== null &&
    entry.editionId !== null &&
    !card.editions.some((e) => e.id === entry.editionId);

  return (
    <li className="want-entry">
      <div className="want-entry__image">
        {card ? (
          <button type="button" className="text-button" onClick={() => onOpen(card)}>
            <CardImage src={imageUrl} alt={t.details(name)} />
          </button>
        ) : (
          <CardImage src={imageUrl} alt={name} />
        )}
      </div>
      <div className="want-entry__body">
        <p className="want-entry__name">
          {card ? (
            <button type="button" className="text-button" onClick={() => onOpen(card)}>
              {name}
            </button>
          ) : (
            name
          )}
          {doubt === null && data && !card && (
            <span className="badge badge--warn" title={m.deckView.notInCatalogTitle}>
              {m.deckView.notInCatalog}
            </span>
          )}
          {doubt !== null && (
            <span className="want-entry__doubt" role="note">
              {t.sectionDoubt[doubt]}
            </span>
          )}
        </p>
        <p className="small want-entry__price-line">
          <WantPriceTag entry={entry} card={card} />
        </p>
        {viewing ? (
          <p className="muted small want-entry__meta">
            {line.versionLabel ?? t.anyVersion}
            {entry.note && ` · ${entry.note}`}
          </p>
        ) : (
          <>
            <label className="field">
              <span className="visually-hidden">{t.versionOf(name)}</span>
              <select
                className="want-entry__version"
                value={entry.editionId ?? ''}
                disabled={readOnly || !card}
                onChange={(e) => {
                  const editionId = e.target.value === '' ? null : e.target.value;
                  apply((w) => setWantEdition(w, key, editionId));
                }}
              >
                <option value="">{t.anyVersion}</option>
                {/* Versão que não está no catálogo atual: continua visível e selecionada. */}
                {entry.editionId && (!card || missingEdition) && (
                  <option value={entry.editionId}>{line.versionLabel}</option>
                )}
                {card?.editions.map((e) => (
                  <option key={e.id} value={e.id}>
                    {t.editionOption(
                      e.set.name,
                      e.set.prefix,
                      e.collectorNumber,
                      data ? rarityLabel(data.facets, e.rarity) : String(e.rarity),
                    )}
                  </option>
                ))}
              </select>
            </label>
            <NoteInput
              key={entry.note}
              note={entry.note}
              label={t.noteOf(name)}
              disabled={readOnly}
              onCommit={(note) => apply((w) => setWantNote(w, key, note))}
            />
          </>
        )}
      </div>
      {viewing ? (
        <div className="want-entry__controls">
          <span className="deck-entry__qty" aria-label={m.deckView.copies(entry.quantity)}>
            {entry.quantity}
          </span>
        </div>
      ) : (
        <div className="want-entry__controls">
          <button
            type="button"
            className="qty-button"
            aria-label={t.removeOne(name)}
            disabled={readOnly}
            onClick={() => apply((w) => changeWantQuantity(w, key, -1))}
          >
            −
          </button>
          <span className="deck-entry__qty" aria-label={m.deckView.copies(entry.quantity)}>
            {entry.quantity}
          </span>
          <button
            type="button"
            className="qty-button"
            aria-label={t.addOne(name)}
            disabled={readOnly}
            onClick={() => apply((w) => changeWantQuantity(w, key, 1))}
          >
            +
          </button>
          <button
            type="button"
            className="icon-button icon-button--small"
            aria-label={t.remove(name)}
            title={m.deckView.removeTitle}
            disabled={readOnly}
            onClick={() => apply((w) => removeWant(w, key))}
          >
            ×
          </button>
        </div>
      )}
    </li>
  );
}

function NoteInput(props: {
  readonly note: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly onCommit: (note: string) => void;
}) {
  const [value, setValue] = useState(props.note);
  const t = useI18n().m.wantlistEditor;
  return (
    <label className="field">
      <span className="visually-hidden">{props.label}</span>
      <input
        type="text"
        className="want-entry__note"
        value={value}
        maxLength={WANT_NOTE_MAX_LENGTH}
        placeholder={t.notePlaceholder}
        disabled={props.disabled}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => value !== props.note && props.onCommit(value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setValue(props.note);
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

function NameInput(props: {
  readonly name: string;
  readonly disabled: boolean;
  readonly onCommit: (name: string) => void;
}) {
  const [value, setValue] = useState(props.name);
  const t = useI18n().m.wantlistEditor;
  const problemId = useId();
  const problem = useNameProblem(value, 'wantlist', props.name);
  const commit = () => {
    if (value.trim() === '') setValue(props.name);
    // Nome recusado pelo filtro: fica no campo com o aviso, sem gravar.
    else if (value !== props.name && !problem) props.onCommit(value);
  };
  return (
    <label className="field field--grow">
      <span className="visually-hidden">{t.name}</span>
      <input
        type="text"
        className="deck-name-input"
        value={value}
        maxLength={WANTLIST_NAME_MAX_LENGTH}
        disabled={props.disabled}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problemId}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setValue(props.name);
            e.currentTarget.blur();
          }
        }}
      />
      <NameProblem id={problemId} message={problem} />
    </label>
  );
}
