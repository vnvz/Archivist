import { Suspense, useEffect, useId, useRef, useState } from 'react';
import { Bump } from '../../ui/Bump';
import {
  DECK_NAME_MAX_LENGTH,
  PANTHEON_FORMAT,
  ZONES,
  addCard,
  canChangeFormat,
  countZone,
  refreshNameSnapshots,
  assertNameAllowed,
  renameDeck,
  setFormat,
  type CatalogCard,
  type Deck,
  type DeckId,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { navigate, routeHref } from '../../routing';
import { CatalogBrowser, type DeckAddOptions } from '../catalog-browser/CatalogBrowser';
import { useFormatOptions } from '../decks/formats';
import { deleteDeck, describeDeckError, duplicateExistingDeck } from '../decks/deck-actions';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import { useRunningHead } from '../../ui/running-head';
import { DeckView, type DeckViewMode } from './DeckView';
import { SaveIndicator } from './SaveIndicator';
import { useDeckEditor, type DeckEditor as Editor } from './useDeckEditor';
import { cardIssueBadges, useDeckValidation } from './validation';
import { DeckSummary } from './DeckSummary';
import { lazyNamed, useOpenedOnce } from '../../ui/lazy';
import { EditNoticeToast } from './EditNoticeToast';
import { MoreMenu } from '../../ui/MoreMenu';
import { HistoryButtons, useUndoShortcuts } from '../../ui/HistoryButtons';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { FINE_POINTER_QUERY, PHONE_QUERY, useMediaQuery } from '../../ui/useMediaQuery';
import { CatalogPane } from '../../ui/CatalogPane';
import { useCatalogCollapsed } from '../../ui/catalog-pane';
import { ADD_TARGETS, useZoneTargeting, type AddTarget } from './zone-targeting';
import type { WantAddMode } from '../wantlists/AddToWantlist';
import type { BinderAddMode } from '../binders/AddToBinder';
import { SendToWantlistDialog } from '../wantlists/SendToWantlistDialog';
import { beginCardDrag, type CardDrag } from './card-drag';
import { EditModeToggle } from '../../ui/EditModeToggle';
import { initialEditMode, saveEditMode, type EditMode } from '../../ui/edit-mode';
import { useListOrganization } from '../../ui/list-organization';
import { ListOrganizationControl } from '../../ui/ListOrganizationControl';
import { ViewModeToggle } from '../../ui/ViewModeToggle';
import { InfoTip } from '../../ui/InfoTip';
import { InfoIcon } from '../../ui/icons';
import { requestDeletion } from '../../ui/pending-deletion';

const VIEW_MODE_KEY = 'ga-deckbuilder:deck-view-mode';

/** No editor de deck, o detalhe da carta também adiciona a uma wantlist salva. */
const WANT_PICK: WantAddMode = { kind: 'pick' };
const BINDER_PICK: BinderAddMode = { kind: 'pick' };

/** Preferência de visualização (conveniência por navegador; falha silenciosa). */
function readViewMode(): DeckViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'images';
  } catch {
    return 'images';
  }
}

function saveViewMode(mode: DeckViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode);
  } catch {
    // Armazenamento indisponível (ex.: navegação privada): só não lembra a escolha.
  }
}

/** Tela de edição: catálogo à esquerda, deck (imagens por zona) à direita. */
// Diálogos pesados e pouco usados: o código baixa na primeira vez que abrem.
const ExportDialog = lazyNamed(() => import('../export/ExportDialog'), 'ExportDialog');
const VersionsDialog = lazyNamed(() => import('./VersionsDialog'), 'VersionsDialog');

export function DeckEditor({ id }: { readonly id: DeckId }) {
  const editor = useDeckEditor(id);
  const { state } = editor;
  const { m } = useI18n();
  const t = m.editor;
  useDocumentTitle(
    state.phase === 'ready' ? state.deck.name : state.phase === 'loading' ? t.opening : t.notFound,
  );

  if (state.phase === 'ready') return <Editor deck={state.deck} editor={editor} />;

  const back = (
    <a className="button button--secondary" href={routeHref({ name: 'decks' })}>
      {t.backToDecks}
    </a>
  );
  const messages: Record<Exclude<typeof state.phase, 'ready'>, [string, string | null]> = {
    loading: [t.opening, null],
    'not-found': [t.notFound, t.notFoundDetail],
    deleted: [t.deleted, t.deletedDetail],
    unreadable: [t.unreadable, 'message' in state ? state.message : null],
    error: [t.openError, 'message' in state ? state.message : null],
  };
  const [title, detail] = messages[state.phase];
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
      {state.phase !== 'loading' && back}
    </section>
  );
}

function Editor({ deck, editor }: { readonly deck: Deck; readonly editor: Editor }) {
  const { data } = useCatalogContext();
  const { options, labelOf } = useFormatOptions();
  const { apply, saveStatus, undo, redo } = editor;
  const [target, setTarget] = useState<AddTarget>('deck');
  const [mode, setMode] = useState<DeckViewMode>(readViewMode);
  const [organization, setOrganization] = useListOrganization();
  // F01: deck novo (vazio) abre em Editar; os demais, no último modo usado.
  const [editMode, setEditMode] = useState<EditMode>(() =>
    initialEditMode(Object.values(deck.zones).every((entries) => entries.length === 0)),
  );
  const viewing = editMode === 'view';
  const [pane, setPane] = useState<'search' | 'deck'>('search');
  const [catalogCollapsed, setCatalogCollapsed] = useCatalogCollapsed();
  const [exporting, setExporting] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const exportReady = useOpenedOnce(exporting);
  const versionsReady = useOpenedOnce(versionsOpen);
  const [sendingWants, setSendingWants] = useState(false);
  const [drag, setDrag] = useState<CardDrag | null>(null);
  const [busy, setBusy] = useState(false);
  const [deckError, setDeckError] = useState<string | null>(null);
  const targeting = useZoneTargeting(deck);
  const validation = useDeckValidation(deck);
  const readOnly = saveStatus.state === 'read-only';
  const { m } = useI18n();
  const t = m.editor;

  // Com o catálogo disponível, atualiza nomes salvos de cartas renomeadas.
  useEffect(() => {
    if (data)
      apply((d) => refreshNameSnapshots(d, (cardId) => data.byId.get(cardId)?.name), {
        record: false,
      });
  }, [data, apply]);

  useUndoShortcuts(undo, redo);

  /** Uma cópia no destino (zona decidida pelo ruleset), com o aviso "adicionada" e Desfazer. */
  const addTo = (card: CatalogCard, option: AddTarget) => {
    const { zone } = targeting.resolve(card, option);
    if (zone)
      apply((d) => addCard(d, zone, { cardId: card.id, name: card.name }), {
        notice: t.added(card.name, ZONES[zone].label),
      });
  };

  const deckAdd: DeckAddOptions | undefined = readOnly
    ? undefined
    : {
        destination: (card) => {
          const r = targeting.resolve(card, target);
          return r.zone ? { label: r.label } : { label: null, reason: r.reason };
        },
        countFor: (card) => {
          const { zone } = targeting.resolve(card, target);
          return zone ? (deck.zones[zone].find((e) => e.cardId === card.id)?.quantity ?? 0) : 0;
        },
        onAdd: (card) => addTo(card, target),
        // "Adicionar em…": os destinos que não são o do botão principal.
        alternatives: {
          options: (card) =>
            ADD_TARGETS.filter((option) => option !== target).map((option) => {
              const r = targeting.resolve(card, option);
              return {
                key: option,
                label: r.zone ? r.label : option === 'deck' ? t.targetDeck : ZONES[option].label,
                reason: r.zone ? null : r.reason,
              };
            }),
          onAddTo: (card, key) => {
            const option = ADD_TARGETS.find((o) => o === key);
            if (option) addTo(card, option);
          },
        },
        drag: {
          start: (event, card) => {
            const next: CardDrag = { cardId: card.id, name: card.name, card, from: null };
            beginCardDrag(event, next);
            setDrag(next);
          },
          end: () => setDrag(null),
        },
      };
  /** Duplicar/excluir gravam antes o que estiver pendente (a cópia sai com tudo). */
  const runDeckAction = async (action: () => Promise<void>) => {
    setBusy(true);
    setDeckError(null);
    try {
      await action();
    } catch (error) {
      setDeckError(describeDeckError(error));
      setBusy(false);
    }
  };
  const duplicate = () =>
    runDeckAction(async () => {
      await editor.saveNow();
      const copy = await duplicateExistingDeck(deck);
      navigate({ name: 'deck', id: copy.id });
    });
  // Excluir: salva o que falta (o "Desfazer" devolve a versão mais recente), deixa a
  // exclusão pendente com aviso e volta para a lista (ui/pending-deletion.ts).
  const remove = () =>
    runDeckAction(async () => {
      await editor.saveNow();
      const { id, name } = deck;
      requestDeletion({
        id,
        text: m.deckList.deletedNotice(name),
        failedText: m.common.deleteFailed(name),
        commit: () => deleteDeck(id),
      });
      navigate({ name: 'decks' });
    });

  const changeMode = (next: DeckViewMode) => {
    setMode(next);
    saveViewMode(next);
  };
  const changeEditMode = (next: EditMode) => {
    setEditMode(next);
    saveEditMode(next);
    if (next === 'view') setPane('deck');
  };

  const total = countZone(deck, 'main') + countZone(deck, 'material');
  // Ao rolar, o nome do deck e o formato sobem para o centro da cápsula do cabeçalho.
  const titleRow = useRef<HTMLDivElement>(null);
  useRunningHead(titleRow, `${deck.name} · ${labelOf(deck.format)}`);
  const isEmpty = Object.values(deck.zones).every((entries) => entries.length === 0);
  // No celular as opções de formato mostram só o nome (o rótulo "Formato" fica para o leitor de tela).
  const phone = useMediaQuery(PHONE_QUERY);
  // Com mouse/trackpad, o balão de ajuda também explica o arrastar.
  const finePointer = useMediaQuery(FINE_POINTER_QUERY);
  // Exportar é a ação principal (botão em destaque no desktop); as demais ficam no "Mais".
  const exportButton = (
    <button
      type="button"
      className={phone ? 'more-menu__item' : 'button editor-header__export'}
      onClick={() => setExporting(true)}
    >
      {t.export}
    </button>
  );
  const deckActions = (
    <>
      {!readOnly && (
        <a
          className="more-menu__item"
          href={routeHref({ name: 'import', into: deck.id })}
          title={t.importTitle}
        >
          {t.import}
        </a>
      )}
      <button type="button" className="more-menu__item" onClick={() => setVersionsOpen(true)}>
        {t.versions(deck.versions.length)}
      </button>
      <button
        type="button"
        className="more-menu__item"
        title={t.toWantlistTitle}
        disabled={isEmpty}
        onClick={() => setSendingWants(true)}
      >
        {t.toWantlist}
      </button>
    </>
  );
  // Ações sobre o deck inteiro (menos usadas), separadas por um filete no menu.
  const manageActions = (
    <>
      <hr className="more-menu__divider" />
      <a
        className="more-menu__item"
        href={routeHref({ name: 'print', source: { kind: 'deck', id: deck.id } })}
      >
        {m.print.action}
      </a>
      <button
        type="button"
        className="more-menu__item"
        disabled={busy}
        onClick={() => void duplicate()}
      >
        {m.deckList.duplicate}
      </button>
      {!readOnly && (
        <button
          type="button"
          className="more-menu__item more-menu__item--danger"
          disabled={busy}
          onClick={() => void remove()}
        >
          {m.deckList.delete}
        </button>
      )}
    </>
  );
  const formatOptions = options.filter((o) => canChangeFormat(deck.format, o.value));
  if (!formatOptions.some((o) => o.value === deck.format)) {
    formatOptions.unshift({ value: deck.format, label: labelOf(deck.format) });
  }

  return (
    <div className="deck-editor">
      <div className="editor-header" ref={titleRow}>
        <a
          className="button button--ghost button--compact editor-header__back"
          href={routeHref({ name: 'decks' })}
        >
          <span aria-hidden="true">←</span>{' '}
          <span className="editor-header__back-text">{t.myDecks}</span>
        </a>
        <DeckNameInput
          key={deck.name}
          name={deck.name}
          disabled={readOnly}
          onCommit={(name) =>
            apply((d) => {
              assertNameAllowed(name, 'deck');
              return renameDeck(d, name);
            })
          }
        />
        <label className="field">
          <span className="visually-hidden">{t.format}</span>
          <select
            value={deck.format}
            disabled={readOnly || formatOptions.length < 2}
            onChange={(e) => {
              const format = e.target.value;
              apply((d) => setFormat(d, format));
            }}
          >
            {formatOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {phone ? o.label : t.formatOption(o.label)}
              </option>
            ))}
          </select>
        </label>
        {!readOnly && (
          <HistoryButtons
            canUndo={editor.canUndo}
            canRedo={editor.canRedo}
            onUndo={undo}
            onRedo={redo}
          />
        )}
        <div className="editor-header__actions">
          {!phone && exportButton}
          <MoreMenu label={t.moreLabel} text={t.more}>
            {phone && exportButton}
            {deckActions}
            {manageActions}
          </MoreMenu>
        </div>
        <SaveIndicator
          status={saveStatus}
          onRetry={editor.retrySave}
          onReload={editor.reload}
          onOverwrite={editor.overwrite}
        />
      </div>

      {/* Fora das abas: no celular a aba do deck pode estar oculta (display: none). */}
      {versionsReady && (
        <Suspense fallback={null}>
          <VersionsDialog
            open={versionsOpen}
            onClose={() => setVersionsOpen(false)}
            deck={deck}
            apply={apply}
            readOnly={readOnly}
            labelOf={labelOf}
          />
        </Suspense>
      )}
      {exportReady && (
        <Suspense fallback={null}>
          <ExportDialog
            open={exporting}
            onClose={() => setExporting(false)}
            deck={deck}
            formatLabel={labelOf(deck.format)}
            validation={validation}
            printHref={routeHref({ name: 'print', source: { kind: 'deck', id: deck.id } })}
            linkable
          />
        </Suspense>
      )}

      <SendToWantlistDialog
        open={sendingWants}
        onClose={() => setSendingWants(false)}
        deck={deck}
      />

      {deckError && (
        <p className="alert alert--error" role="alert">
          {deckError}
        </p>
      )}

      <EditNoticeToast
        notice={editor.notice}
        canUndo={editor.canUndo}
        onUndo={undo}
        onDismiss={editor.dismissNotice}
      />

      {editor.operationError && (
        <p className="alert alert--error" role="alert">
          {editor.operationError}
        </p>
      )}

      <div className="editor-tabs" role="tablist" aria-label={t.sections} hidden={viewing}>
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'search'}
          className="editor-tab"
          onClick={() => setPane('search')}
        >
          {t.searchTab}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'deck'}
          className="editor-tab"
          onClick={() => setPane('deck')}
        >
          {/* Na aba de busca do celular, o pulo do total mostra que a carta entrou no deck. */}
          <Bump value={total} className="editor-tab__count">
            {t.deckTab(total)}
          </Bump>
        </button>
      </div>

      <div
        className="editor-layout"
        data-pane={viewing ? 'deck' : pane}
        data-mode={editMode}
        data-catalog={catalogCollapsed ? 'collapsed' : 'open'}
      >
        <CatalogPane
          label={t.searchTab}
          collapsed={catalogCollapsed}
          onCollapsedChange={setCatalogCollapsed}
          hidden={viewing}
        >
          {!data && <p className="muted small">{t.noCatalog}</p>}
          <CatalogBrowser deck={deckAdd} want={WANT_PICK} binder={BINDER_PICK} compact />
        </CatalogPane>
        <section className="editor-deck" aria-label={t.deckRegion(deck.name)}>
          {/* Deck vazio: o caminho para começar vem antes dos erros (esperados) de validação. */}
          {isEmpty && viewing && <p className="muted small">{m.editMode.viewEmpty}</p>}
          {isEmpty && !readOnly && !viewing && (
            <div className="empty-deck">
              <p className="empty-deck__title">{t.emptyDeckTitle}</p>
              <p className="muted small">{t.emptyDeckHint(phone)}</p>
              {phone && (
                <button type="button" className="button" onClick={() => setPane('search')}>
                  {t.searchTab}
                </button>
              )}
            </div>
          )}
          <DeckSummary deck={deck} report={validation} formatLabel={labelOf(deck.format)} />
          <div className="deck-toolbar">
            <EditModeToggle mode={editMode} onChange={changeEditMode} />
            {!viewing && (
              <div className="deck-toolbar__add">
                <span className="deck-toolbar__label" id="add-target-label">
                  {t.addTo}
                </span>
                <div className="segmented" role="radiogroup" aria-labelledby="add-target-label">
                  {ADD_TARGETS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={target === option}
                      className="segmented__item"
                      disabled={readOnly}
                      onClick={() => setTarget(option)}
                    >
                      {option === 'deck' ? t.targetDeck : ZONES[option].label}
                    </button>
                  ))}
                </div>
                {/* Para onde vai cada carta e, com mouse, como arrastar: num balão, não na barra. */}
                <InfoTip
                  className="deck-toolbar__help"
                  label={<InfoIcon />}
                  ariaLabel={t.helpLabel}
                  tip={
                    <>
                      {t.hint(deck.format === PANTHEON_FORMAT)}
                      {finePointer && !readOnly && (
                        <span className="deck-toolbar__help-drag">{m.deckView.dragHint}</span>
                      )}
                    </>
                  }
                />
              </div>
            )}
            <div className="deck-toolbar__end">
              <ViewModeToggle mode={mode} onChange={changeMode} />
              <ListOrganizationControl value={organization} onChange={setOrganization} />
            </div>
          </div>
          <DeckView
            deck={deck}
            data={data}
            mode={mode}
            targeting={targeting}
            issueBadges={cardIssueBadges(validation, {
              banned: m.deckView.badgeBanned,
              overLimit: m.deckView.badgeOverLimit,
            })}
            deckAdd={deckAdd}
            apply={apply}
            readOnly={readOnly}
            viewing={viewing}
            drag={drag}
            onDragChange={setDrag}
            organization={organization}
          />
        </section>
      </div>
    </div>
  );
}

function DeckNameInput(props: {
  readonly name: string;
  readonly disabled: boolean;
  readonly onCommit: (name: string) => void;
}) {
  const [value, setValue] = useState(props.name);
  const { m } = useI18n();
  const problemId = useId();
  const problem = useNameProblem(value, 'deck', props.name);
  const commit = () => {
    if (value.trim() === '') setValue(props.name);
    // Nome recusado pelo filtro: fica no campo com o aviso, sem gravar.
    else if (value !== props.name && !problem) props.onCommit(value);
  };
  return (
    <label className="field field--grow">
      <span className="visually-hidden">{m.editor.deckName}</span>
      <input
        type="text"
        className="deck-name-input"
        value={value}
        maxLength={DECK_NAME_MAX_LENGTH}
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
