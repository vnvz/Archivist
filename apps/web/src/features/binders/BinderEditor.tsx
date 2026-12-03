import { Suspense, useEffect, useId, useMemo, useState } from 'react';
import {
  BINDER_CONDITIONS,
  BINDER_ENTRIES_MAX,
  BINDER_FINISHES,
  BINDER_NAME_MAX_LENGTH,
  BINDER_NOTE_MAX_LENGTH,
  BINDER_NOTES_MAX_LENGTH,
  BINDER_SORT_KEYS,
  EMPTY_BINDER_FILTER,
  addToBinder,
  assertNameAllowed,
  binderKeyOf,
  binderKeyString,
  binderLines,
  binderSets,
  changeBinderQuantity,
  countBinderCards,
  countBinderOf,
  countBinderUnique,
  filterBinderLines,
  getDefaultEdition,
  isBinderFilterActive,
  isFoilFinish,
  mergeBinderEntries,
  refreshBinderNameSnapshots,
  removeFromBinder,
  renameBinder,
  setBinderCondition,
  setBinderEdition,
  setBinderFinish,
  setBinderNote,
  setBinderNotes,
  sortBinderLines,
  type Binder,
  type BinderCondition,
  type BinderFilter,
  type BinderFinish,
  type BinderId,
  type BinderLine,
  type BinderSortKey,
  type CatalogCard,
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
import { ViewModeToggle, type DeckViewMode } from '../../ui/ViewModeToggle';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';
import { CatalogBrowser, type DeckAddOptions } from '../catalog-browser/CatalogBrowser';
import { editionImageUrl, rarityLabel } from '../catalog-browser/format';
import { SaveIndicator } from '../deck-editor/SaveIndicator';
import { lazyNamed, useOpenedOnce } from '../../ui/lazy';
import { EditModeToggle } from '../../ui/EditModeToggle';
import { initialEditMode, saveEditMode, type EditMode } from '../../ui/edit-mode';
import { BinderValueSummary, BinderPriceTag } from '../prices/BinderValue';
import type { BinderAddMode } from './AddToBinder';
import { useBinderEditor, type BinderEditor as Editor } from './useBinderEditor';

const BinderExportDialog = lazyNamed(() => import('./BinderExportDialog'), 'BinderExportDialog');

/** A partir de quantas entradas o contador "N / 4.000" aparece. */
const NEAR_FULL = Math.floor(BINDER_ENTRIES_MAX * 0.9);
const VIEW_KEY = 'ga-deckbuilder:binder-view';

function initialView(): DeckViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === 'images' ? 'images' : 'list';
  } catch {
    return 'list';
  }
}

/** Tela de um binder: busca de cartas à esquerda, coleção à direita. */
export function BinderEditor({ id }: { readonly id: BinderId }) {
  const editor = useBinderEditor(id);
  const { state } = editor;
  const { m } = useI18n();
  const t = m.binderEditor;
  useDocumentTitle(
    state.phase === 'ready'
      ? state.binder.name
      : state.phase === 'loading'
        ? t.opening
        : t.notFound,
  );

  if (state.phase === 'ready') return <EditorView binder={state.binder} editor={editor} />;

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
      {state.phase === 'unreadable' && <p className="muted small">{t.unreadableKept}</p>}
      {state.phase === 'error' && (
        <button type="button" className="button" onClick={editor.reload}>
          {m.common.retry}
        </button>
      )}
      {(state.phase === 'error' || state.phase === 'unreadable') && <ReportProblemButton />}
      {state.phase !== 'loading' && (
        <a className="button button--secondary" href={routeHref({ name: 'binders' })}>
          {t.back}
        </a>
      )}
    </section>
  );
}

function EditorView({ binder, editor }: { readonly binder: Binder; readonly editor: Editor }) {
  const { data } = useCatalogContext();
  const { apply, saveStatus, undo, redo } = editor;
  const [pane, setPane] = useState<'search' | 'list'>('search');
  const [catalogCollapsed, setCatalogCollapsed] = useCatalogCollapsed();
  const [exporting, setExporting] = useState(false);
  const exportReady = useOpenedOnce(exporting);
  const [selected, setSelected] = useState<CatalogCard | null>(null);
  const [filter, setFilter] = useState<BinderFilter>(EMPTY_BINDER_FILTER);
  const [sort, setSort] = useState<BinderSortKey>('name');
  const [view, setView] = useState<DeckViewMode>(initialView);
  const [editMode, setEditMode] = useState<EditMode>(() =>
    initialEditMode(binder.entries.length === 0),
  );
  const viewing = editMode === 'view';
  const changeEditMode = (next: EditMode) => {
    setEditMode(next);
    saveEditMode(next);
    if (next === 'view') setPane('list');
  };
  const changeView = (next: DeckViewMode) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Sem armazenamento: só não lembra a escolha.
    }
  };
  const readOnly = saveStatus.state === 'read-only';
  const phone = useMediaQuery(PHONE_QUERY);
  const { m, number } = useI18n();
  const t = m.binderEditor;
  const ids = { text: useId(), set: useId(), finish: useId(), condition: useId(), sort: useId() };

  useUndoShortcuts(undo, redo);

  // Com o catálogo disponível, atualiza nomes salvos de cartas renomeadas.
  useEffect(() => {
    if (data) {
      apply((b) => refreshBinderNameSnapshots(b, (cardId) => data.byId.get(cardId)?.name), {
        record: false,
      });
    }
  }, [data, apply]);

  const lines = useMemo(
    () => binderLines(binder, (cardId) => data?.byId.get(cardId)),
    [binder, data],
  );
  const sets = useMemo(() => binderSets(lines), [lines]);
  const shown = useMemo(
    () => sortBinderLines(filterBinderLines(lines, filter), sort),
    [lines, filter, sort],
  );
  const filtering = isBinderFilterActive(filter);
  const total = countBinderCards(binder);
  const unique = countBinderUnique(binder);
  const entries = binder.entries.length;

  // "+" na busca: uma cópia, edição padrão, Normal, NM.
  const quickAdd: DeckAddOptions | undefined = readOnly
    ? undefined
    : {
        destination: () => ({ label: binder.name }),
        countFor: (card) => countBinderOf(binder, card.id),
        onAdd: (card) => {
          const edition = getDefaultEdition(card);
          if (!edition) return false;
          return apply((b) =>
            addToBinder(b, { cardId: card.id, editionId: edition.id, name: card.name }),
          );
        },
      };
  // No detalhe da carta: edição, acabamento, condição, quantidade e observação.
  const binderMode: BinderAddMode | undefined =
    readOnly || viewing
      ? undefined
      : {
          kind: 'fixed',
          name: binder.name,
          onAdd: (card, quantity, note) => apply((b) => addToBinder(b, card, quantity, note)),
        };

  return (
    <div className="deck-editor binder-editor">
      <div className="editor-header">
        <a className="button button--ghost button--compact" href={routeHref({ name: 'binders' })}>
          {t.myBinders}
        </a>
        <NameInput
          key={binder.name}
          name={binder.name}
          disabled={readOnly}
          onCommit={(name) =>
            apply((b) => {
              assertNameAllowed(name, 'binder');
              return renameBinder(b, name);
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
          {t.exportImport}
        </button>
        <SaveIndicator
          status={saveStatus}
          onRetry={editor.retrySave}
          onReload={editor.reload}
          onOverwrite={editor.overwrite}
        />
      </div>

      <div className="binder-summary">
        <p className="binder-summary__counts" aria-live="polite">
          <span>{t.copies(total)}</span>
          <span>{t.unique(unique)}</span>
          {entries >= NEAR_FULL && (
            <span className={entries >= BINDER_ENTRIES_MAX ? 'binder-summary__full' : undefined}>
              {t.entriesOf(number(entries), number(BINDER_ENTRIES_MAX))}
            </span>
          )}
        </p>
        <BinderValueSummary binder={binder} />
      </div>
      {entries >= BINDER_ENTRIES_MAX && (
        <p className="alert alert--warning small" role="status">
          {t.fullHint(number(BINDER_ENTRIES_MAX))}
        </p>
      )}

      {exportReady && (
        <Suspense fallback={null}>
          <BinderExportDialog
            open={exporting}
            onClose={() => setExporting(false)}
            binder={binder}
            readOnly={readOnly}
            onImport={(entries) => apply((b) => mergeBinderEntries(b, entries))}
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
          <CatalogBrowser deck={quickAdd} binder={binderMode} compact />
        </CatalogPane>
        <section className="editor-deck" aria-label={t.region(binder.name)}>
          <div className="deck-toolbar">
            <EditModeToggle mode={editMode} onChange={changeEditMode} />
            <ViewModeToggle mode={view} onChange={changeView} />
          </div>

          {lines.length > 0 && (
            <div className="binder-filters" role="search" aria-label={t.filterLabel}>
              <div className="field binder-filters__text">
                <label className="field__label" htmlFor={ids.text}>
                  {t.filterText}
                </label>
                <input
                  id={ids.text}
                  type="search"
                  value={filter.text}
                  placeholder={t.filterTextPlaceholder}
                  onChange={(e) => setFilter({ ...filter, text: e.target.value })}
                />
              </div>
              <div className="field">
                <label className="field__label" htmlFor={ids.set}>
                  {t.filterSet}
                </label>
                <select
                  id={ids.set}
                  value={filter.set ?? ''}
                  onChange={(e) => setFilter({ ...filter, set: e.target.value || null })}
                >
                  <option value="">{t.all}</option>
                  {sets.map((set) => (
                    <option key={set} value={set}>
                      {set}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field__label" htmlFor={ids.finish}>
                  {t.finish}
                </label>
                <select
                  id={ids.finish}
                  value={filter.finish ?? ''}
                  onChange={(e) =>
                    setFilter({
                      ...filter,
                      finish: (e.target.value || null) as BinderFinish | null,
                    })
                  }
                >
                  <option value="">{t.all}</option>
                  {BINDER_FINISHES.map((f) => (
                    <option key={f} value={f}>
                      {m.binderFinish[f]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field__label" htmlFor={ids.condition}>
                  {t.condition}
                </label>
                <select
                  id={ids.condition}
                  value={filter.condition ?? ''}
                  onChange={(e) =>
                    setFilter({
                      ...filter,
                      condition: (e.target.value || null) as BinderCondition | null,
                    })
                  }
                >
                  <option value="">{t.all}</option>
                  {BINDER_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {m.binderCondition[c]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field__label" htmlFor={ids.sort}>
                  {t.sort}
                </label>
                <select
                  id={ids.sort}
                  value={sort}
                  onChange={(e) => setSort(e.target.value as BinderSortKey)}
                >
                  {BINDER_SORT_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {t.sortBy[key]}
                    </option>
                  ))}
                </select>
              </div>
              {filtering && (
                <button
                  type="button"
                  className="button button--ghost button--compact"
                  onClick={() => setFilter(EMPTY_BINDER_FILTER)}
                >
                  {t.clearFilters}
                </button>
              )}
            </div>
          )}

          <h3 className="deck-zone__title">
            {t.owned}
            <span className="deck-zone__count">{total}</span>
          </h3>
          {filtering && (
            <p className="muted small" role="status">
              {t.showing(shown.length, lines.length)}
            </p>
          )}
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
          ) : shown.length === 0 ? (
            <p className="muted small">{t.noMatches}</p>
          ) : view === 'images' ? (
            <ul className="binder-grid">
              {shown.map((line) => (
                <BinderTile
                  key={binderKeyString(line.entry)}
                  line={line}
                  data={data}
                  editor={editor}
                  readOnly={readOnly || viewing}
                  onOpen={setSelected}
                />
              ))}
            </ul>
          ) : (
            <ul className="want-entries binder-entries">
              {shown.map((line) => (
                <BinderRow
                  key={binderKeyString(line.entry)}
                  line={line}
                  data={data}
                  editor={editor}
                  readOnly={readOnly}
                  viewing={viewing}
                  onOpen={setSelected}
                />
              ))}
            </ul>
          )}
          {viewing ? (
            binder.notes.trim() !== '' && (
              <section className="deck-notes" aria-labelledby="binder-notes-title">
                <h3 id="binder-notes-title" className="field__label">
                  {t.notes}
                </h3>
                <p className="deck-notes__text">{binder.notes}</p>
              </section>
            )
          ) : (
            <label className="field deck-notes">
              <span className="field__label">{t.notes}</span>
              <textarea
                key={`${binder.id}:${binder.notes}`}
                defaultValue={binder.notes}
                rows={3}
                maxLength={BINDER_NOTES_MAX_LENGTH}
                placeholder={t.notesPlaceholder}
                disabled={readOnly}
                onBlur={(e) => {
                  const notes = e.target.value;
                  apply((b) => setBinderNotes(b, notes));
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
          binder={binderMode}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

/** Imagem da edição escolhida, com o brilho do acabamento (só visual). */
function EntryImage({
  line,
  data,
  onOpen,
}: {
  readonly line: BinderLine;
  readonly data: CatalogData | null;
  readonly onOpen: (card: CatalogCard) => void;
}) {
  const t = useI18n().m.binderEditor;
  const { card, edition, name, entry } = line;
  const imageUrl = data
    ? editionImageUrl(data.imageBaseUrl, edition ?? (card ? getDefaultEdition(card) : null))
    : null;
  const tier =
    entry.finish === 'curio-foil' ? 'collector' : entry.finish === 'foil' ? 'super' : 'base';
  const image = (
    <span className="foil" data-foil={tier} data-finish={entry.finish}>
      <CardImage src={imageUrl} alt={card ? t.details(name) : name} />
    </span>
  );
  return card ? (
    <button type="button" className="text-button" onClick={() => onOpen(card)}>
      {image}
    </button>
  ) : (
    image
  );
}

function FinishBadges({ line }: { readonly line: BinderLine }) {
  const { m } = useI18n();
  const { entry } = line;
  return (
    <span className="binder-badges">
      {isFoilFinish(entry.finish) && (
        <span className="badge binder-badge--finish" data-finish={entry.finish}>
          {m.binderFinish[entry.finish]}
        </span>
      )}
      <span className="badge" title={m.binderCondition[entry.condition]}>
        {entry.condition}
      </span>
    </span>
  );
}

function QuantityControls({
  line,
  editor,
  readOnly,
}: {
  readonly line: BinderLine;
  readonly editor: Editor;
  readonly readOnly: boolean;
}) {
  const { m } = useI18n();
  const t = m.binderEditor;
  const { entry, name } = line;
  const key = binderKeyOf(entry);
  return (
    <div className="want-entry__controls">
      <button
        type="button"
        className="qty-button"
        aria-label={t.removeOne(name)}
        disabled={readOnly}
        onClick={() => editor.apply((b) => changeBinderQuantity(b, key, -1))}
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
        onClick={() => editor.apply((b) => changeBinderQuantity(b, key, 1))}
      >
        +
      </button>
      <button
        type="button"
        className="icon-button icon-button--small"
        aria-label={t.remove(name)}
        title={m.deckView.removeTitle}
        disabled={readOnly}
        onClick={() => editor.apply((b) => removeFromBinder(b, key))}
      >
        ×
      </button>
    </div>
  );
}

function BinderTile(props: {
  readonly line: BinderLine;
  readonly data: CatalogData | null;
  readonly editor: Editor;
  readonly readOnly: boolean;
  readonly onOpen: (card: CatalogCard) => void;
}) {
  const { line } = props;
  const { m } = useI18n();
  return (
    <li className="binder-tile">
      <EntryImage line={line} data={props.data} onOpen={props.onOpen} />
      <p className="binder-tile__name small">{line.name}</p>
      <p className="binder-tile__meta small">
        <span className="muted">{editionLabel(line)}</span> <FinishBadges line={line} />
      </p>
      {props.readOnly ? (
        <span className="deck-entry__qty" aria-label={m.deckView.copies(line.entry.quantity)}>
          {line.entry.quantity}
        </span>
      ) : (
        <QuantityControls line={line} editor={props.editor} readOnly={props.readOnly} />
      )}
    </li>
  );
}

const editionLabel = (line: BinderLine) =>
  line.edition ? `${line.edition.set.prefix} #${line.edition.collectorNumber}` : '?';

function BinderRow({
  line,
  data,
  editor,
  readOnly,
  viewing,
  onOpen,
}: {
  readonly line: BinderLine;
  readonly data: CatalogData | null;
  readonly editor: Editor;
  readonly readOnly: boolean;
  readonly viewing: boolean;
  readonly onOpen: (card: CatalogCard) => void;
}) {
  const { entry, card, name } = line;
  const { apply } = editor;
  const { m } = useI18n();
  const t = m.binderEditor;
  const key = binderKeyOf(entry);

  return (
    <li className="want-entry binder-entry">
      <div className="want-entry__image">
        <EntryImage line={line} data={data} onOpen={onOpen} />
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
          {data && !card && (
            <span className="badge badge--warn" title={m.deckView.notInCatalogTitle}>
              {m.deckView.notInCatalog}
            </span>
          )}
        </p>
        <p className="small want-entry__price-line">
          <BinderPriceTag entry={entry} />
        </p>
        {viewing ? (
          <p className="muted small want-entry__meta">
            {editionLabel(line)} <FinishBadges line={line} />
            {entry.note && ` · ${entry.note}`}
          </p>
        ) : (
          <>
            <label className="field">
              <span className="visually-hidden">{t.editionOf(name)}</span>
              <select
                className="want-entry__version"
                value={entry.editionId}
                disabled={readOnly || !card}
                onChange={(e) => apply((b) => setBinderEdition(b, key, e.target.value))}
              >
                {/* Edição que não está no catálogo atual: continua visível e selecionada. */}
                {!line.edition && <option value={entry.editionId}>{t.unknownEdition}</option>}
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
            <div className="binder-entry__selects">
              <label className="field">
                <span className="visually-hidden">{t.finishOf(name)}</span>
                <select
                  value={entry.finish}
                  disabled={readOnly}
                  onChange={(e) =>
                    apply((b) => setBinderFinish(b, key, e.target.value as BinderFinish))
                  }
                >
                  {BINDER_FINISHES.map((f) => (
                    <option key={f} value={f}>
                      {m.binderFinish[f]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="visually-hidden">{t.conditionOf(name)}</span>
                <select
                  value={entry.condition}
                  disabled={readOnly}
                  onChange={(e) =>
                    apply((b) => setBinderCondition(b, key, e.target.value as BinderCondition))
                  }
                >
                  {BINDER_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {m.binderCondition[c]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <NoteInput
              key={entry.note}
              note={entry.note}
              label={t.noteOf(name)}
              disabled={readOnly}
              onCommit={(note) => apply((b) => setBinderNote(b, key, note))}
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
        <QuantityControls line={line} editor={editor} readOnly={readOnly} />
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
  const t = useI18n().m.binderEditor;
  return (
    <label className="field">
      <span className="visually-hidden">{props.label}</span>
      <input
        type="text"
        className="want-entry__note"
        value={value}
        maxLength={BINDER_NOTE_MAX_LENGTH}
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
  const t = useI18n().m.binderEditor;
  const problemId = useId();
  const problem = useNameProblem(value, 'binder', props.name);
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
        maxLength={BINDER_NAME_MAX_LENGTH}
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
