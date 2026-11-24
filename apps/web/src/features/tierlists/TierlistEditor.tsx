import { useEffect, useId, useState } from 'react';
import {
  TIERLIST_NAME_MAX_LENGTH,
  UNRANKED,
  addTierItems,
  assertNameAllowed,
  countTierItems,
  locateItem,
  moveTierItem,
  refreshTierNameSnapshots,
  removeTierItem,
  renameTierlist,
  resetTierPlacements,
  setTierItemEdition,
  type CatalogCard,
  type TierItem,
  type Tierlist,
  type TierlistId,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { navigate, routeHref } from '../../routing';
import { CatalogPane } from '../../ui/CatalogPane';
import { useCatalogCollapsed } from '../../ui/catalog-pane';
import { EditModeToggle } from '../../ui/EditModeToggle';
import { initialEditMode, saveEditMode, type EditMode } from '../../ui/edit-mode';
import { HistoryButtons, useUndoShortcuts } from '../../ui/HistoryButtons';
import { Modal } from '../../ui/Modal';
import { MoreMenu } from '../../ui/MoreMenu';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';
import { CatalogBrowser, type DeckAddOptions } from '../catalog-browser/CatalogBrowser';
import { SaveIndicator } from '../deck-editor/SaveIndicator';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { TierBoard } from './TierBoard';
import { TierEditDialog } from './TierEditDialog';
import { TierlistExportDialog } from './TierlistExportDialog';
import {
  deleteTierlist,
  duplicateExistingTierlist,
  describeTierlistError,
} from './tierlist-actions';
import { useTierlistEditor, type TierlistEditor as Editor } from './useTierlistEditor';

/** Editor de tierlist (`#/tierlists/:id`), com salvamento automático como o deck. */
export function TierlistEditor({ id }: { readonly id: TierlistId }) {
  const editor = useTierlistEditor(id);
  const { state } = editor;
  const { m } = useI18n();
  const t = m.tierlists;
  useDocumentTitle(
    state.phase === 'ready'
      ? state.tierlist.name
      : state.phase === 'loading'
        ? t.opening
        : t.notFound,
  );

  if (state.phase === 'ready') return <EditorView tierlist={state.tierlist} editor={editor} />;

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
        <a className="button button--secondary" href={routeHref({ name: 'tierlists' })}>
          {t.back}
        </a>
      )}
    </section>
  );
}

function EditorView({
  tierlist,
  editor,
}: {
  readonly tierlist: Tierlist;
  readonly editor: Editor;
}) {
  const { data } = useCatalogContext();
  const { apply, saveStatus, undo, redo } = editor;
  const { m } = useI18n();
  const t = m.tierlists;
  const readOnly = saveStatus.state === 'read-only';
  const [pane, setPane] = useState<'search' | 'board'>('board');
  const [catalogCollapsed, setCatalogCollapsed] = useCatalogCollapsed();
  const [editMode, setEditMode] = useState<EditMode>(() =>
    initialEditMode(countTierItems(tierlist) === 0),
  );
  const viewing = editMode === 'view';
  const editable = !readOnly && !viewing;
  const [dialog, setDialog] = useState<'none' | 'tiers' | 'export' | 'reset' | 'delete'>('none');
  const [selected, setSelected] = useState<{ card: CatalogCard; item: TierItem } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const close = () => setDialog('none');

  useUndoShortcuts(undo, redo);

  // Com o catálogo, atualiza nomes salvos de cartas renomeadas (fora do desfazer).
  useEffect(() => {
    if (data)
      apply((tl) => refreshTierNameSnapshots(tl, (cardId) => data.byId.get(cardId)?.name), {
        record: false,
      });
  }, [data, apply]);

  const changeEditMode = (next: EditMode) => {
    setEditMode(next);
    saveEditMode(next);
    if (next === 'view') setPane('board');
  };

  // "+" na busca do catálogo: a carta entra em "Sem tier" (uma vez só).
  const quickAdd: DeckAddOptions | undefined = editable
    ? {
        destination: () => ({ label: t.unranked }),
        countFor: (card) => (locateItem(tierlist, card.id) ? 1 : 0),
        onAdd: (card) =>
          apply((tl) => addTierItems(tl, [{ cardId: card.id, name: card.name }]).tierlist),
      }
    : undefined;

  const selectedWhere = selected ? locateItem(tierlist, selected.item.cardId) : null;
  const whereLabel = (where: string) =>
    where === UNRANKED ? t.unranked : (tierlist.tiers.find((x) => x.id === where)?.label ?? '');

  return (
    <div className="deck-editor tierlist-editor">
      <div className="editor-header">
        <a className="button button--ghost button--compact" href={routeHref({ name: 'tierlists' })}>
          {t.back}
        </a>
        <NameInput
          key={tierlist.name}
          name={tierlist.name}
          disabled={readOnly}
          onCommit={(name) =>
            apply((tl) => {
              assertNameAllowed(name, 'tierlist');
              return renameTierlist(tl, name);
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
        {!readOnly && (
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setDialog('tiers')}
          >
            {t.editTiers}
          </button>
        )}
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setDialog('export')}
        >
          {m.editor.export}
        </button>
        <MoreMenu label={t.moreLabel} text={m.editor.more}>
          <button
            type="button"
            className="more-menu__item"
            onClick={() =>
              void duplicateExistingTierlist(tierlist)
                .then((copy) => navigate({ name: 'tierlist', id: copy.id }))
                .catch((error: unknown) => setActionError(describeTierlistError(error)))
            }
          >
            {m.deckList.duplicate}
          </button>
          {!readOnly && (
            <button type="button" className="more-menu__item" onClick={() => setDialog('reset')}>
              {t.reset}
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              className="more-menu__item more-menu__item--danger"
              onClick={() => setDialog('delete')}
            >
              {m.common.delete}
            </button>
          )}
        </MoreMenu>
        <SaveIndicator
          status={saveStatus}
          onRetry={editor.retrySave}
          onReload={editor.reload}
          onOverwrite={editor.overwrite}
        />
      </div>

      {(editor.operationError || actionError) && (
        <p className="alert alert--error" role="alert">
          {editor.operationError ?? actionError}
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
          {t.addCards}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'board'}
          className="editor-tab"
          onClick={() => setPane('board')}
        >
          {t.boardTab(countTierItems(tierlist))}
        </button>
      </div>

      <div
        className="editor-layout"
        data-pane={pane === 'board' || viewing ? 'deck' : 'search'}
        data-mode={editMode}
        data-catalog={catalogCollapsed ? 'collapsed' : 'open'}
      >
        <CatalogPane
          label={t.addCards}
          collapsed={catalogCollapsed}
          onCollapsedChange={setCatalogCollapsed}
          hidden={viewing}
        >
          {!data && <p className="muted small">{t.noCatalog}</p>}
          <CatalogBrowser deck={quickAdd} compact />
        </CatalogPane>
        <section className="editor-deck" aria-label={t.region(tierlist.name)}>
          <div className="deck-toolbar">
            <EditModeToggle mode={editMode} onChange={changeEditMode} />
          </div>
          {editable && <p className="muted small">{t.keyboardHint}</p>}
          {countTierItems(tierlist) === 0 && <p className="muted small">{t.emptyBoard}</p>}
          <TierBoard
            tierlist={tierlist}
            data={data}
            editable={editable}
            onMove={(cardId, to, index) => apply((tl) => moveTierItem(tl, cardId, to, index))}
            onRemove={(cardId) => apply((tl) => removeTierItem(tl, cardId))}
            onOpen={(card, item) => setSelected({ card, item })}
          />
        </section>
      </div>

      <TierEditDialog
        open={dialog === 'tiers'}
        onClose={close}
        tierlist={tierlist}
        apply={(operation) => apply(operation)}
      />
      <TierlistExportDialog open={dialog === 'export'} onClose={close} tierlist={tierlist} />
      <Modal open={dialog === 'reset'} title={t.reset} onClose={close}>
        <p>{t.resetConfirm}</p>
        <div className="form-actions">
          <button type="button" className="button button--secondary" onClick={close}>
            {m.common.cancel}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              apply(resetTierPlacements);
              close();
            }}
          >
            {t.reset}
          </button>
        </div>
      </Modal>
      <Modal open={dialog === 'delete'} title={t.deleteTitle} onClose={close}>
        <p>{m.deckList.deleteConfirm(tierlist.name)}</p>
        <div className="form-actions">
          <button type="button" className="button button--secondary" onClick={close}>
            {m.common.cancel}
          </button>
          <button
            type="button"
            className="button button--danger"
            onClick={() => {
              close();
              void deleteTierlist(tierlist.id)
                .then(() => navigate({ name: 'tierlists' }))
                .catch((error: unknown) => setActionError(describeTierlistError(error)));
            }}
          >
            {m.common.delete}
          </button>
        </div>
      </Modal>
      {data && (
        <CardDetailDialog
          card={selected?.card ?? null}
          data={data}
          onClose={() => setSelected(null)}
          entry={
            selected && selectedWhere
              ? {
                  zoneLabel: whereLabel(selectedWhere.tier),
                  editionId: selected.item.editionId,
                  readOnly: !editable,
                  onChoose: (editionId) =>
                    apply((tl) => setTierItemEdition(tl, selected.item.cardId, editionId)),
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

function NameInput(props: {
  readonly name: string;
  readonly disabled: boolean;
  readonly onCommit: (name: string) => void;
}) {
  const [value, setValue] = useState(props.name);
  const t = useI18n().m.tierlists;
  const problemId = useId();
  const problem = useNameProblem(value, 'tierlist', props.name);
  const commit = () => {
    if (value.trim() === '') setValue(props.name);
    else if (value !== props.name && !problem) props.onCommit(value);
  };
  return (
    <label className="field field--grow">
      <span className="visually-hidden">{t.name}</span>
      <input
        type="text"
        className="deck-name-input"
        value={value}
        maxLength={TIERLIST_NAME_MAX_LENGTH}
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
