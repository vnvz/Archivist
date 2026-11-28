import { useMemo, useState, useId } from 'react';
import {
  TOURNAMENT_LIMITS,
  addRound,
  moveRound,
  newRound,
  normalizeRound,
  removeRound,
  roundNumber,
  updateRound,
  updateTournament,
  type OpponentChampion,
  type Tournament,
  type TournamentId,
  type TournamentRound,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { navigate, routeHref } from '../../routing';
import { EditModeToggle } from '../../ui/EditModeToggle';
import { initialEditMode, saveEditMode, type EditMode } from '../../ui/edit-mode';
import { HistoryButtons, useUndoShortcuts } from '../../ui/HistoryButtons';
import { Modal } from '../../ui/Modal';
import { MoreMenu } from '../../ui/MoreMenu';
import { requestDeletion } from '../../ui/pending-deletion';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { useFormatOptions } from '../decks/formats';
import { SaveIndicator } from '../deck-editor/SaveIndicator';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { ListUsed } from './ListUsed';
import { RoundForm } from './RoundForm';
import { TournamentExportDialog } from './TournamentExportDialog';
import { TournamentStatsView } from './TournamentStats';
import {
  deleteTournament,
  describeTournamentError,
  duplicateExistingTournament,
  formatEventDate,
} from './tournament-actions';
import { useTournamentList } from './useTournamentList';
import { useTournamentEditor, type TournamentEditor as Editor } from './useTournamentEditor';

/** Editor de torneio (`#/tournaments/:id`), com salvamento automático como o deck. */
export function TournamentEditor({ id }: { readonly id: TournamentId }) {
  const editor = useTournamentEditor(id);
  const { state } = editor;
  const { m } = useI18n();
  const t = m.tournaments;
  useDocumentTitle(
    state.phase === 'ready'
      ? state.tournament.name
      : state.phase === 'loading'
        ? t.loadingOne
        : t.notFound,
  );

  if (state.phase === 'ready') return <EditorView tournament={state.tournament} editor={editor} />;

  const texts: Record<Exclude<typeof state.phase, 'ready'>, string> = {
    loading: t.loadingOne,
    'not-found': t.notFound,
    deleted: t.notFound,
    unreadable: 'message' in state ? state.message : t.unreadable,
    error: 'message' in state ? state.message : t.loadError,
  };
  return (
    <section className="panel" aria-busy={state.phase === 'loading'}>
      <h2>{state.phase === 'unreadable' ? t.unreadable : texts[state.phase]}</h2>
      {state.phase === 'unreadable' && <p className="muted">{texts.unreadable}</p>}
      {state.phase === 'error' && (
        <button type="button" className="button" onClick={editor.reload}>
          {m.common.retry}
        </button>
      )}
      {(state.phase === 'error' || state.phase === 'unreadable') && <ReportProblemButton />}
      {state.phase !== 'loading' && (
        <a className="button button--secondary" href={routeHref({ name: 'tournaments' })}>
          {t.back}
        </a>
      )}
    </section>
  );
}

type Dialog =
  | { readonly kind: 'none' }
  | { readonly kind: 'export' }
  | { readonly kind: 'round'; readonly round: TournamentRound; readonly isNew: boolean };

function EditorView({
  tournament,
  editor,
}: {
  readonly tournament: Tournament;
  readonly editor: Editor;
}) {
  const { apply, saveStatus, undo, redo } = editor;
  const { m, locale } = useI18n();
  const t = m.tournaments;
  const { options: formatOptions, labelOf } = useFormatOptions();
  const readOnly = saveStatus.state === 'read-only';
  const [editMode, setEditMode] = useState<EditMode>(() =>
    initialEditMode(tournament.rounds.length === 0),
  );
  const editable = !readOnly && editMode === 'edit';
  const [dialog, setDialog] = useState<Dialog>({ kind: 'none' });
  const [roundError, setRoundError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const close = () => {
    setDialog({ kind: 'none' });
    setRoundError(null);
  };

  useUndoShortcuts(undo, redo);

  // Champions já registrados (em todos os torneios), para aparecerem primeiro na busca.
  const { records } = useTournamentList();
  const recentChampions = useMemo(() => {
    const seen = new Map<string, OpponentChampion>();
    const all = [
      tournament,
      ...records.flatMap((r) => (r.kind === 'tournament' ? [r.tournament] : [])),
    ];
    for (const x of all)
      for (const r of x.rounds)
        if (r.opponentChampion) {
          const key = r.opponentChampion.cardId ?? r.opponentChampion.name.toLowerCase();
          if (!seen.has(key)) seen.set(key, r.opponentChampion);
        }
    return [...seen.values()];
  }, [tournament, records]);

  const labelOfRound = (round: TournamentRound) =>
    round.label || t.round(roundNumber(tournament, round.id));

  const saveRound = (round: TournamentRound, isNew: boolean) => {
    setRoundError(null);
    let normalized: TournamentRound;
    try {
      normalized = normalizeRound(round);
      // Valida antes (limite de rodadas etc.) para mostrar o erro dentro do formulário.
      if (isNew) addRound(tournament, normalized);
      else updateRound(tournament, normalized);
    } catch (error) {
      setRoundError(describeTournamentError(error));
      return;
    }
    apply((x) => (isNew ? addRound(x, normalized) : updateRound(x, normalized)));
    const number = isNew ? tournament.rounds.length + 1 : roundNumber(tournament, round.id);
    setAnnounce(t.roundSaved(normalized.label || t.round(number)));
    close();
  };

  const deleteRoundNow = (round: TournamentRound) => {
    const label = labelOfRound(round);
    if (apply((x) => removeRound(x, round.id))) setAnnounce(t.roundDeleted(label));
    close();
  };

  const startNewRound = () =>
    setDialog({
      kind: 'round',
      round: newRound(tournament, crypto.randomUUID?.() ?? String(Date.now())),
      isNew: true,
    });

  return (
    <div className="tournament-editor">
      <div className="editor-header">
        <a
          className="button button--ghost button--compact"
          href={routeHref({ name: 'tournaments' })}
        >
          {t.back}
        </a>
        <CommitInput
          label={t.nameLabel}
          className="deck-name-input"
          value={tournament.name}
          max={TOURNAMENT_LIMITS.name}
          disabled={!editable}
          required
          onCommit={(name) => apply((x) => updateTournament(x, { name }))}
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
          onClick={() => setDialog({ kind: 'export' })}
        >
          {t.exportButton}
        </button>
        <MoreMenu label={m.editor.more} text={m.editor.more}>
          <button
            type="button"
            className="more-menu__item"
            onClick={() =>
              void duplicateExistingTournament(tournament)
                .then((copy) => navigate({ name: 'tournament', id: copy.id }))
                .catch((error: unknown) => setActionError(describeTournamentError(error)))
            }
          >
            {t.duplicate}
          </button>
          {!readOnly && (
            <button
              type="button"
              className="more-menu__item more-menu__item--danger"
              onClick={() => {
                const { id, name } = tournament;
                requestDeletion({
                  id,
                  text: t.deletedNotice(name),
                  failedText: m.common.deleteFailed(name),
                  commit: () => deleteTournament(id),
                });
                navigate({ name: 'tournaments' });
              }}
            >
              {t.delete}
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
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>

      {!readOnly && (
        <div className="tournament-editor__mode">
          <EditModeToggle
            mode={editMode}
            onChange={(mode) => {
              setEditMode(mode);
              saveEditMode(mode);
            }}
          />
        </div>
      )}

      <div className="tournament-editor__layout">
        <div className="tournament-editor__main">
          <section className="panel tournament-section" aria-labelledby="tournament-event-title">
            <h3 id="tournament-event-title">{t.eventSection}</h3>
            {editable ? (
              <div className="tournament-fields">
                <CommitInput
                  label={t.dateLabel}
                  type="date"
                  value={tournament.date}
                  required
                  onCommit={(date) => apply((x) => updateTournament(x, { date }))}
                />
                <label className="field">
                  <span className="field__label">{t.formatLabel}</span>
                  <select
                    value={tournament.format}
                    onChange={(e) => apply((x) => updateTournament(x, { format: e.target.value }))}
                  >
                    {formatOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                    {!formatOptions.some((o) => o.value === tournament.format) && (
                      <option value={tournament.format}>{labelOf(tournament.format)}</option>
                    )}
                  </select>
                </label>
                <CommitInput
                  label={t.locationLabel}
                  value={tournament.location}
                  max={TOURNAMENT_LIMITS.location}
                  placeholder={t.locationPlaceholder}
                  onCommit={(location) => apply((x) => updateTournament(x, { location }))}
                />
                <CommitInput
                  label={t.placementLabel}
                  value={tournament.placement}
                  max={TOURNAMENT_LIMITS.placement}
                  placeholder={t.placementPlaceholder}
                  onCommit={(placement) => apply((x) => updateTournament(x, { placement }))}
                />
                <CommitInput
                  label={t.playersLabel}
                  type="number"
                  value={tournament.playerCount === null ? '' : String(tournament.playerCount)}
                  onCommit={(v) =>
                    apply((x) =>
                      updateTournament(x, { playerCount: v.trim() === '' ? null : Number(v) }),
                    )
                  }
                />
                <CommitInput
                  label={t.deckLabel}
                  value={tournament.deck?.name ?? ''}
                  max={TOURNAMENT_LIMITS.deckName}
                  placeholder={t.deckNamePlaceholder}
                  onCommit={(name) =>
                    apply((x) => ({
                      ...x,
                      deck: {
                        deckId: x.deck?.deckId ?? null,
                        champion: x.deck?.champion ?? null,
                        name: name.trim(),
                      },
                    }))
                  }
                />
                <CommitInput
                  label={t.deckChampionLabel}
                  value={tournament.deck?.champion ?? ''}
                  max={TOURNAMENT_LIMITS.championName}
                  onCommit={(champion) =>
                    apply((x) => ({
                      ...x,
                      deck: {
                        deckId: x.deck?.deckId ?? null,
                        name: x.deck?.name ?? '',
                        champion: champion.trim() || null,
                      },
                    }))
                  }
                />
                <CommitInput
                  label={t.notesLabel}
                  multiline
                  value={tournament.notes}
                  max={TOURNAMENT_LIMITS.notes}
                  onCommit={(notes) => apply((x) => updateTournament(x, { notes }))}
                />
              </div>
            ) : (
              <dl className="tournament-summary">
                <div>
                  <dt>{t.dateLabel}</dt>
                  <dd>{formatEventDate(tournament.date, locale)}</dd>
                </div>
                <div>
                  <dt>{t.formatLabel}</dt>
                  <dd>{labelOf(tournament.format)}</dd>
                </div>
                {tournament.location && (
                  <div>
                    <dt>{t.locationLabel}</dt>
                    <dd>{tournament.location}</dd>
                  </div>
                )}
                {tournament.placement && (
                  <div>
                    <dt>{t.placementLabel}</dt>
                    <dd>{tournament.placement}</dd>
                  </div>
                )}
                {tournament.playerCount !== null && (
                  <div>
                    <dt>{t.playersLabel}</dt>
                    <dd>{tournament.playerCount}</dd>
                  </div>
                )}
                <div>
                  <dt>{t.deckLabel}</dt>
                  <dd>
                    {[tournament.deck?.name, tournament.deck?.champion]
                      .filter(Boolean)
                      .join(' — ') || t.noDeck}
                  </dd>
                </div>
                {tournament.notes && (
                  <div className="tournament-summary__wide">
                    <dt>{t.notesLabel}</dt>
                    <dd className="tournament-summary__notes">{tournament.notes}</dd>
                  </div>
                )}
              </dl>
            )}
            {tournament.deck?.deckId && (
              <a
                className="button button--ghost button--compact"
                href={routeHref({ name: 'deck', id: tournament.deck.deckId })}
              >
                {t.openDeck}
              </a>
            )}
          </section>

          <ListUsed tournament={tournament} editable={editable} apply={apply} />

          <section className="panel tournament-section" aria-labelledby="tournament-rounds-title">
            <div className="tournament-section__header">
              <h3 id="tournament-rounds-title">{t.roundsTitle}</h3>
              {editable && (
                <button
                  type="button"
                  className="button"
                  disabled={tournament.rounds.length >= TOURNAMENT_LIMITS.rounds}
                  onClick={startNewRound}
                >
                  {t.addRound}
                </button>
              )}
            </div>
            {tournament.rounds.length === 0 ? (
              <p className="muted">{t.noRounds}</p>
            ) : (
              <ol className="round-list">
                {tournament.rounds.map((round, index) => (
                  <RoundRow
                    key={round.id}
                    round={round}
                    label={labelOfRound(round)}
                    editable={editable}
                    first={index === 0}
                    last={index === tournament.rounds.length - 1}
                    onEdit={() => setDialog({ kind: 'round', round, isNew: false })}
                    onMove={(delta) => apply((x) => moveRound(x, round.id, index + delta))}
                  />
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside
          className="panel tournament-section tournament-editor__stats"
          aria-labelledby="tournament-stats-title"
        >
          <h3 id="tournament-stats-title">{t.statsTitle}</h3>
          <TournamentStatsView rounds={tournament.rounds} />
        </aside>
      </div>

      <Modal
        open={dialog.kind === 'round'}
        title={
          dialog.kind === 'round'
            ? dialog.isNew
              ? t.newRoundTitle
              : t.editRoundTitle(labelOfRound(dialog.round))
            : ''
        }
        onClose={close}
      >
        {dialog.kind === 'round' && (
          <RoundForm
            key={dialog.round.id}
            initial={dialog.round}
            defaultLabel={
              dialog.isNew ? t.round(tournament.rounds.length + 1) : labelOfRound(dialog.round)
            }
            recentChampions={recentChampions}
            error={roundError}
            onCancel={close}
            onSave={(round) => saveRound(round, dialog.isNew)}
            onDelete={dialog.isNew ? undefined : () => deleteRoundNow(dialog.round)}
          />
        )}
      </Modal>
      {dialog.kind === 'export' && (
        <TournamentExportDialog tournaments={[tournament]} single onClose={close} />
      )}
    </div>
  );
}

function RoundRow(props: {
  readonly round: TournamentRound;
  readonly label: string;
  readonly editable: boolean;
  readonly first: boolean;
  readonly last: boolean;
  readonly onEdit: () => void;
  readonly onMove: (delta: -1 | 1) => void;
}) {
  const { round, label } = props;
  const { m } = useI18n();
  const t = m.tournaments;
  const s = t.startedLabels;
  const started = round.firstGameStart
    ? round.firstGameStart.decidedBy === 'random'
      ? round.firstGameStart.iStarted
        ? s.diceWon
        : s.diceLost
      : round.firstGameStart.iStarted
        ? s.started
        : s.notStarted
    : null;
  const details = [
    round.games && `${round.games.wins}-${round.games.losses}-${round.games.draws}`,
    t.matchTypes[round.matchType],
    round.stage === 'playoff' && t.stages.playoff,
    started,
  ].filter(Boolean);
  const opponent = [round.opponentChampion?.name, round.opponentDeckName]
    .filter(Boolean)
    .join(' · ');

  return (
    <li className={`round-row round-row--${round.result}`}>
      <div className="round-row__main">
        <span className="round-row__label">{label}</span>
        <span className={`round-row__result round-row__result--${round.result}`}>
          {t.results[round.result]}
        </span>
        {opponent && <span className="round-row__opponent">{t.vs(opponent)}</span>}
        <span className="round-row__details muted small">{details.join(' · ')}</span>
        {round.comment && <span className="round-row__comment small">{round.comment}</span>}
      </div>
      {props.editable && (
        <div className="round-row__actions">
          <button
            type="button"
            className="button button--ghost button--compact"
            aria-label={t.moveUp(label)}
            disabled={props.first}
            onClick={() => props.onMove(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            className="button button--ghost button--compact"
            aria-label={t.moveDown(label)}
            disabled={props.last}
            onClick={() => props.onMove(1)}
          >
            ↓
          </button>
          <button
            type="button"
            className="button button--secondary button--compact"
            aria-label={t.editRoundTitle(label)}
            onClick={props.onEdit}
          >
            {t.editRound}
          </button>
        </div>
      )}
    </li>
  );
}

/** Campo que grava ao sair (ou com Enter); Esc desfaz o que foi digitado. */
function CommitInput(props: {
  readonly label: string;
  readonly value: string;
  readonly onCommit: (value: string) => void;
  readonly type?: 'text' | 'date' | 'number';
  readonly max?: number;
  readonly placeholder?: string;
  readonly multiline?: boolean;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const value = draft ?? props.value;
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (props.required && draft.trim() === '') return;
    if (draft !== props.value) props.onCommit(draft);
  };
  const common = {
    id,
    value,
    disabled: props.disabled,
    maxLength: props.max,
    placeholder: props.placeholder,
    className: props.className,
    onBlur: commit,
  };
  return (
    <label className="field" htmlFor={id}>
      <span className={props.className ? 'visually-hidden' : 'field__label'}>{props.label}</span>
      {props.multiline ? (
        <textarea {...common} rows={3} onChange={(e) => setDraft(e.target.value)} />
      ) : (
        <input
          {...common}
          type={props.type ?? 'text'}
          min={props.type === 'number' ? 2 : undefined}
          max={props.type === 'number' ? TOURNAMENT_LIMITS.playerCount : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            // Data escolhida no seletor nativo: grava na hora (não há "sair do campo" claro).
            if (props.type === 'date' && e.target.value) props.onCommit(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setDraft(null);
              e.currentTarget.blur();
            }
          }}
        />
      )}
    </label>
  );
}
