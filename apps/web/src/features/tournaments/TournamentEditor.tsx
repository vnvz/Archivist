import { useCallback, useId, useMemo, useState } from 'react';
import {
  TOURNAMENT_LIMITS,
  addRound,
  matchRecord,
  moveRound,
  newRound,
  normalizeRound,
  removeRound,
  roundNumber,
  setTournamentFinished,
  updateRound,
  updateTournament,
  type OpponentChampion,
  type Tournament,
  type TournamentId,
  type TournamentRound,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { navigate, routeHref } from '../../routing';
import { HistoryButtons, useUndoShortcuts } from '../../ui/HistoryButtons';
import { Modal } from '../../ui/Modal';
import { MoreMenu } from '../../ui/MoreMenu';
import { requestDeletion } from '../../ui/pending-deletion';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { useFormatOptions } from '../decks/formats';
import { SaveIndicator } from '../deck-editor/SaveIndicator';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { ChampionTile } from './ChampionTile';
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
  | { readonly kind: 'details' }
  | { readonly kind: 'round'; readonly round: TournamentRound; readonly isNew: boolean };

const svg = (d: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path
      d={d}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const ICONS = {
  back: 'M19 12H5M11 6l-6 6 6 6',
  plus: 'M12 5v14M5 12h14',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
  photo: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01',
  share:
    'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  chevron: 'M6 9l6 6 6-6',
} as const;

function EditorView({
  tournament,
  editor,
}: {
  readonly tournament: Tournament;
  readonly editor: Editor;
}) {
  const { apply, saveStatus } = editor;
  const { m, locale } = useI18n();
  const t = m.tournaments;
  const { labelOf } = useFormatOptions();
  const storageReadOnly = saveStatus.state === 'read-only';
  const finished = tournament.finished;
  const editable = !storageReadOnly && !finished;
  const [dialog, setDialog] = useState<Dialog>({ kind: 'none' });
  const [roundError, setRoundError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const [picking, setPicking] = useState(false);
  const close = () => {
    setDialog({ kind: 'none' });
    setRoundError(null);
  };

  // Finalizado: nada muda até reabrir (nem pelo atalho de desfazer).
  const undo = useCallback(() => {
    if (!finished) editor.undo();
  }, [editor, finished]);
  const redo = useCallback(() => {
    if (!finished) editor.redo();
  }, [editor, finished]);
  useUndoShortcuts(undo, redo);

  const setFinished = (value: boolean) => {
    if (apply((x) => setTournamentFinished(x, value), { record: false })) {
      setAnnounce(value ? t.finishedNotice : t.reopenedNotice);
    }
  };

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

  const record = matchRecord(tournament.rounds);
  const deckChampion = tournament.deck?.champion
    ? { cardId: null, name: tournament.deck.champion }
    : null;
  const placement = tournament.placement
    ? t.placementOf(tournament.placement, tournament.playerCount)
    : '';

  return (
    <div className="tournament-editor">
      <div className="tournament-top">
        <a
          className="icon-button tournament-top__back"
          href={routeHref({ name: 'tournaments' })}
          aria-label={t.back}
          title={t.back}
        >
          {svg(ICONS.back)}
        </a>
        <div className="tournament-top__title">
          <h2 className="tournament-top__name">{tournament.name}</h2>
          <p className="tournament-top__date muted small">
            {formatEventDate(tournament.date, locale)}
          </p>
        </div>
        <div className="tournament-top__actions">
          {editable && (
            <HistoryButtons
              canUndo={editor.canUndo}
              canRedo={editor.canRedo}
              onUndo={undo}
              onRedo={redo}
            />
          )}
          <MoreMenu label={t.moreActions} text={m.editor.more}>
            {editable && (
              <button
                type="button"
                className="more-menu__item"
                onClick={() => setDialog({ kind: 'details' })}
              >
                {t.editDetails}
              </button>
            )}
            <button
              type="button"
              className="more-menu__item"
              onClick={() => setDialog({ kind: 'export' })}
            >
              {t.exportButton}
            </button>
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
            {!storageReadOnly && (
              <button
                type="button"
                className="more-menu__item"
                onClick={() => setFinished(!finished)}
              >
                {finished ? t.reopen : t.finish}
              </button>
            )}
            {!storageReadOnly && (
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
        </div>
      </div>
      <SaveIndicator
        status={saveStatus}
        onRetry={editor.retrySave}
        onReload={editor.reload}
        onOverwrite={editor.overwrite}
      />

      {(editor.operationError || actionError) && (
        <p className="alert alert--error" role="alert">
          {editor.operationError ?? actionError}
        </p>
      )}
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>

      <section className="tournament-hero" aria-label={t.deckLabel}>
        <ChampionTile champion={deckChampion} size="lg" />
        <div className="tournament-hero__info">
          <p className="tournament-hero__deck">
            {[tournament.deck?.name, tournament.deck?.champion].filter(Boolean).join(' — ') ||
              t.noDeck}
          </p>
          <ul className="tournament-tags" aria-label={t.eventSection}>
            <li className="tournament-tag">{labelOf(tournament.format)}</li>
            {tournament.location && (
              <li className="tournament-tag tournament-tag--place">{tournament.location}</li>
            )}
            {finished && (
              <li className="tournament-tag tournament-tag--lock">
                {svg(ICONS.lock)} {t.finishedTag}
              </li>
            )}
          </ul>
          <p className="tournament-hero__record">
            <span className="visually-hidden">{t.recordLabel}: </span>
            <span className="tournament-hero__score">
              {record.wins}-{record.losses}
              {record.draws ? `-${record.draws}` : ''}
            </span>
            {placement && <span className="tournament-hero__placement">{placement}</span>}
          </p>
          {(record.byes > 0 || record.noShows > 0) && (
            <p className="muted small">
              {t.record(record.wins, record.losses, record.draws, record.byes, record.noShows)}
            </p>
          )}
        </div>
      </section>
      {editable && !tournament.list && (
        <button type="button" className="pill-button" onClick={() => setPicking(true)}>
          {svg(ICONS.plus)} {t.addDeck}
        </button>
      )}
      {tournament.notes && <p className="tournament-notes">{tournament.notes}</p>}

      <section className="tournament-rounds" aria-labelledby="tournament-rounds-title">
        <h3 id="tournament-rounds-title">{t.roundsTitle}</h3>
        {tournament.rounds.length === 0 ? (
          <p className="muted">{t.noRounds}</p>
        ) : (
          <ol className="round-cards">
            {tournament.rounds.map((round, index) => (
              <RoundCard
                key={round.id}
                round={round}
                number={index + 1}
                label={labelOfRound(round)}
                editable={editable}
                onEdit={() => setDialog({ kind: 'round', round, isNew: false })}
              />
            ))}
          </ol>
        )}
      </section>

      <ListUsed
        tournament={tournament}
        editable={editable}
        apply={apply}
        picking={picking}
        onPickingChange={setPicking}
      />

      <details className="tournament-stats-details">
        <summary>
          <h3>{t.statsShow}</h3>
        </summary>
        <TournamentStatsView rounds={tournament.rounds} />
      </details>

      <div className="tournament-bar" role="toolbar" aria-label={t.moreActions}>
        <button
          type="button"
          className="icon-button"
          aria-label={t.photoButton}
          title={t.photoButton}
          onClick={() => {
            const section = document.getElementById('tournament-list-used');
            section?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            section?.querySelector<HTMLElement>('button, a, input')?.focus();
          }}
        >
          {svg(ICONS.photo)}
        </button>
        {finished ? (
          <button
            type="button"
            className="pill-button pill-button--muted"
            disabled={storageReadOnly}
            onClick={() => setFinished(false)}
          >
            {svg(ICONS.lock)} {t.finishedBar}
          </button>
        ) : (
          editable && (
            <button
              type="button"
              className="pill-button pill-button--primary"
              disabled={tournament.rounds.length >= TOURNAMENT_LIMITS.rounds}
              onClick={startNewRound}
            >
              {svg(ICONS.plus)} {t.addRound}
            </button>
          )
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={t.exportButton}
          title={t.exportButton}
          onClick={() => setDialog({ kind: 'export' })}
        >
          {svg(ICONS.share)}
        </button>
      </div>

      <Modal
        open={dialog.kind === 'round'}
        className="modal--sheet"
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
            isNew={dialog.isNew}
            defaultLabel={
              dialog.isNew ? t.round(tournament.rounds.length + 1) : labelOfRound(dialog.round)
            }
            recentChampions={recentChampions}
            error={roundError}
            onCancel={close}
            onSave={(round) => saveRound(round, dialog.isNew)}
            onDelete={dialog.isNew ? undefined : () => deleteRoundNow(dialog.round)}
            onMove={
              dialog.isNew
                ? undefined
                : (delta) => {
                    const index = tournament.rounds.findIndex((r) => r.id === dialog.round.id);
                    apply((x) => moveRound(x, dialog.round.id, index + delta));
                  }
            }
            canMove={{
              up: tournament.rounds[0]?.id !== dialog.round.id,
              down: tournament.rounds.at(-1)?.id !== dialog.round.id,
            }}
          />
        )}
      </Modal>
      <Modal
        open={dialog.kind === 'details'}
        className="modal--sheet"
        title={t.detailsTitle}
        onClose={close}
      >
        {dialog.kind === 'details' && <DetailsForm tournament={tournament} apply={apply} />}
      </Modal>
      {dialog.kind === 'export' && (
        <TournamentExportDialog tournaments={[tournament]} single onClose={close} />
      )}
    </div>
  );
}

/** Uma rodada: número, Champion do oponente, selos (dado, quem começou, resultado). */
function RoundCard(props: {
  readonly round: TournamentRound;
  readonly number: number;
  readonly label: string;
  readonly editable: boolean;
  readonly onEdit: () => void;
}) {
  const { round, label } = props;
  const { m } = useI18n();
  const t = m.tournaments;
  const [open, setOpen] = useState(true);
  const commentId = useId();
  const start = round.firstGameStart;
  const custom = round.label !== '';
  const title =
    round.opponentChampion?.name ??
    (round.result === 'bye' ? t.results.bye : round.opponentDeckName || t.results[round.result]);

  const content = (
    <>
      <span className="round-card__number" aria-hidden="true">
        {props.number}
      </span>
      <ChampionTile champion={round.opponentChampion} size="sm" />
      <span className="round-card__body">
        <span className="visually-hidden">{label}: </span>
        <span className="round-card__title">{title}</span>
        <span className="round-card__sub">
          {custom && <span className="round-card__label">{round.label}</span>}
          {round.opponentName && (
            <span className="round-card__vs">
              <span className="round-card__vs-tag">vs</span> {round.opponentName}
            </span>
          )}
          {round.opponentChampion && round.opponentDeckName && (
            <span className="muted">{round.opponentDeckName}</span>
          )}
          {round.games && (
            <span className="muted">
              {round.games.wins}-{round.games.losses}-{round.games.draws}
            </span>
          )}
          {round.stage === 'playoff' && round.result !== 'bye' && (
            <span className="muted">{t.stages.playoff}</span>
          )}
        </span>
      </span>
      <span className="round-card__badges">
        {start && start.decidedBy === 'random' && (
          <span
            className={`round-badge round-badge--die round-badge--${start.iStarted ? 'win' : 'loss'}`}
            title={start.iStarted ? t.diceBadge.won : t.diceBadge.lost}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <rect x="4" y="4" width="16" height="16" rx="3.5" fill="currentColor" />
              <g fill="var(--surface)">
                <circle cx="9" cy="9" r="1.5" />
                <circle cx="15" cy="15" r="1.5" />
                <circle cx="12" cy="12" r="1.5" />
              </g>
            </svg>
            <span className="visually-hidden">
              {start.iStarted ? t.diceBadge.won : t.diceBadge.lost}
            </span>
          </span>
        )}
        {start && (
          <span
            className="round-badge"
            title={start.iStarted ? t.startBadgeLabel.first : t.startBadgeLabel.second}
          >
            <span aria-hidden="true">
              {start.iStarted ? t.startBadge.first : t.startBadge.second}
            </span>
            <span className="visually-hidden">
              {start.iStarted ? t.startBadgeLabel.first : t.startBadgeLabel.second}
            </span>
          </span>
        )}
        <span className={`round-badge round-badge--result round-badge--${round.result}`}>
          <span aria-hidden="true">{t.resultShort[round.result]}</span>
          <span className="visually-hidden">{t.results[round.result]}</span>
        </span>
      </span>
    </>
  );

  return (
    <li className={`round-card round-card--${round.result}`}>
      {props.editable ? (
        <button
          type="button"
          className="round-card__main"
          aria-describedby={round.comment ? commentId : undefined}
          onClick={props.onEdit}
        >
          {content}
        </button>
      ) : (
        <div className="round-card__main">{content}</div>
      )}
      {round.comment && (
        <div className="round-card__comment" data-open={open}>
          <p id={commentId} className="round-card__comment-text" hidden={!open}>
            {round.comment}
          </p>
          <button
            type="button"
            className="icon-button round-card__toggle"
            aria-expanded={open}
            aria-label={open ? t.hideComment(label) : t.showComment(label)}
            onClick={() => setOpen(!open)}
          >
            {svg(ICONS.chevron)}
          </button>
        </div>
      )}
    </li>
  );
}

type Apply = Editor['apply'];

/** Dados do evento num diálogo (o topo da tela fica com o deck e o retrospecto). */
function DetailsForm({
  tournament,
  apply,
}: {
  readonly tournament: Tournament;
  readonly apply: Apply;
}) {
  const { m } = useI18n();
  const t = m.tournaments;
  const { options: formatOptions, labelOf } = useFormatOptions();
  const formatId = useId();
  return (
    <div className="tournament-fields">
      <CommitInput
        label={t.nameLabel}
        value={tournament.name}
        max={TOURNAMENT_LIMITS.name}
        required
        onCommit={(name) => apply((x) => updateTournament(x, { name }))}
      />
      <CommitInput
        label={t.dateLabel}
        type="date"
        value={tournament.date}
        required
        onCommit={(date) => apply((x) => updateTournament(x, { date }))}
      />
      <label className="field" htmlFor={formatId}>
        <span className="field__label">{t.formatLabel}</span>
        <select
          id={formatId}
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
          apply((x) => updateTournament(x, { playerCount: v.trim() === '' ? null : Number(v) }))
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
      {tournament.deck?.deckId && (
        <a
          className="button button--ghost button--compact"
          href={routeHref({ name: 'deck', id: tournament.deck.deckId })}
        >
          {t.openDeck}
        </a>
      )}
    </div>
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
    maxLength: props.max,
    placeholder: props.placeholder,
    onBlur: commit,
  };
  return (
    <label className="field" htmlFor={id}>
      <span className="field__label">{props.label}</span>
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
