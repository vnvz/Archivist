import { useId, useMemo, useState } from 'react';
import {
  EMPTY_TOURNAMENT_FILTER,
  filterTournaments,
  matchRecord,
  type Tournament,
  type TournamentFilter,
} from '@ga-deckbuilder/core';
import { useAccount } from '../../account/account';
import { useI18n } from '../../i18n/store';
import { navigate, routeHref } from '../../routing';
import { BrandMark } from '../../ui/BrandMark';
import { Modal } from '../../ui/Modal';
import { MoreMenu } from '../../ui/MoreMenu';
import { requestDeletion, useHiddenByDeletion } from '../../ui/pending-deletion';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { SEARCH_MAX_LENGTH } from '../../ui/search';
import { useFormatOptions } from '../decks/formats';
import {
  createNewTournament,
  deleteTournament,
  describeTournamentError,
  duplicateExistingTournament,
  formatEventDate,
  todayLocal,
} from './tournament-actions';
import { ChampionTile } from './ChampionTile';
import { TournamentExportDialog } from './TournamentExportDialog';
import { TournamentStatsPanel } from './TournamentStats';
import { useTournamentList } from './useTournamentList';

/** Lista de torneios (spec 09 §6): mais recentes primeiro, busca e estatísticas gerais. */
export function TournamentList() {
  const { phase, records: allRecords, message, refresh } = useTournamentList();
  const hidden = useHiddenByDeletion();
  const records = allRecords.filter(
    (r) => !hidden.has(r.kind === 'tournament' ? r.tournament.id : r.id),
  );
  const { m } = useI18n();
  const t = m.tournaments;
  const signedIn = useAccount().status === 'signed-in';
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [filter, setFilter] = useState<TournamentFilter>(EMPTY_TOURNAMENT_FILTER);
  const [actionError, setActionError] = useState<string | null>(null);
  const searchId = useId();

  const tournaments = useMemo(
    () => records.flatMap((r) => (r.kind === 'tournament' ? [r.tournament] : [])),
    [records],
  );
  const visible = useMemo(() => filterTournaments(tournaments, filter), [tournaments, filter]);
  const unreadable = records.filter((r) => r.kind === 'unreadable');

  const run = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(describeTournamentError(error));
      refresh();
    }
  };
  const askDelete = (id: string, name: string) =>
    requestDeletion({
      id,
      text: t.deletedNotice(name),
      failedText: m.common.deleteFailed(name),
      commit: () => deleteTournament(id),
    });

  const empty = phase === 'ready' && records.length === 0;

  return (
    <section className="deck-list tournament-list" aria-labelledby="tournament-list-title">
      <div className="page-header">
        <h2 id="tournament-list-title">{t.title}</h2>
        {/* Lista vazia: o convite do centro já cria o primeiro (sem dois botões iguais). */}
        {!empty && (
          <div className="page-header__actions">
            {tournaments.length > 0 && (
              <button
                type="button"
                className="button button--secondary"
                onClick={() => setExporting(true)}
              >
                {t.exportButton}
              </button>
            )}
            {/* No celular vira o botão flutuante "+" (styles/tournaments.css). */}
            <button
              type="button"
              className="button tournament-list__new"
              onClick={() => setCreating(true)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path
                  d="M12 5v14M5 12h14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
              <span className="tournament-list__new-text">{t.newTournament}</span>
            </button>
          </div>
        )}
      </div>
      <p className="muted small">
        {signedIn ? t.introSynced : t.intro} {t.privateNote}
      </p>

      {actionError && (
        <p className="alert alert--error" role="alert">
          {actionError}
        </p>
      )}
      {phase === 'loading' && <p className="muted">{t.loading}</p>}
      {phase === 'error' && (
        <div className="alert alert--error" role="alert">
          <p>{message}</p>
          <button type="button" className="button button--secondary" onClick={refresh}>
            {m.common.retry}
          </button>
          <ReportProblemButton />
        </div>
      )}
      {empty && (
        <div className="welcome">
          <BrandMark className="welcome__mark" />
          <h3 className="welcome__title">{t.emptyTitle}</h3>
          <p className="muted">{t.emptyText}</p>
          <div className="welcome__options">
            <button type="button" className="welcome__option" onClick={() => setCreating(true)}>
              <span className="welcome__option-title">{t.newTournament}</span>
              <span className="muted small">{t.privateNote}</span>
            </button>
          </div>
        </div>
      )}

      {tournaments.length > 0 && (
        <>
          <TournamentStatsPanel tournaments={tournaments} filter={filter} onFilter={setFilter} />
          <div className="tournament-list__search">
            <label className="visually-hidden" htmlFor={searchId}>
              {t.searchLabel}
            </label>
            <input
              id={searchId}
              type="search"
              value={filter.text}
              maxLength={SEARCH_MAX_LENGTH}
              placeholder={t.searchPlaceholder}
              onChange={(event) => setFilter({ ...filter, text: event.target.value })}
            />
          </div>
          {visible.length === 0 && <p className="empty-state">{t.noResults}</p>}
        </>
      )}

      <ul className="tournament-cards">
        {visible.map((tournament) => (
          <TournamentCard
            key={tournament.id}
            tournament={tournament}
            onDuplicate={() => run(() => duplicateExistingTournament(tournament))}
            onDelete={() => askDelete(tournament.id, tournament.name)}
          />
        ))}
        {unreadable.map(
          (record) =>
            record.kind === 'unreadable' && (
              <li key={record.id} className="deck-card deck-card--unreadable">
                <div className="deck-card__body">
                  <p className="deck-card__name">{t.unreadable}</p>
                  <p className="small">
                    {record.problem === 'future-version'
                      ? m.deckList.futureVersion
                      : m.deckList.corrupted}
                  </p>
                </div>
                <div className="deck-card__actions">
                  <button
                    type="button"
                    className="button button--ghost button--danger-text"
                    onClick={() => askDelete(record.id, t.unreadable)}
                  >
                    {t.delete}
                  </button>
                </div>
              </li>
            ),
        )}
      </ul>

      {exporting && (
        <TournamentExportDialog
          tournaments={visible.length > 0 ? visible : tournaments}
          onClose={() => setExporting(false)}
        />
      )}
      <Modal open={creating} title={t.createTitle} onClose={() => setCreating(false)}>
        {creating && <CreateForm onCancel={() => setCreating(false)} />}
      </Modal>
    </section>
  );
}

function TournamentCard(props: {
  readonly tournament: Tournament;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
}) {
  const { tournament } = props;
  const { m, locale } = useI18n();
  const t = m.tournaments;
  const { labelOf } = useFormatOptions();
  const record = matchRecord(tournament.rounds);
  const deck = [tournament.deck?.name, tournament.deck?.champion].filter(Boolean).join(' — ');
  const champion = tournament.deck?.champion
    ? { cardId: null, name: tournament.deck.champion }
    : null;
  const extra = record.byes + record.noShows > 0;
  return (
    <li className={`tournament-card${tournament.finished ? ' tournament-card--finished' : ''}`}>
      <ChampionTile champion={champion} size="md" />
      <div className="tournament-card__body">
        <a
          className="tournament-card__name"
          href={routeHref({ name: 'tournament', id: tournament.id })}
        >
          {tournament.name}
        </a>
        <p className="tournament-card__date muted small">
          {formatEventDate(tournament.date, locale)}
          {deck && <span className="tournament-card__deck"> · {deck}</span>}
        </p>
        <ul className="tournament-tags">
          <li className="tournament-tag">{labelOf(tournament.format)}</li>
          {tournament.location && (
            <li className="tournament-tag tournament-tag--place">{tournament.location}</li>
          )}
          {tournament.finished && (
            <li className="tournament-tag tournament-tag--lock">{t.finishedTag}</li>
          )}
        </ul>
      </div>
      <p className="tournament-card__result">
        <span className="visually-hidden">
          {t.recordLabel}:{' '}
          {t.record(record.wins, record.losses, record.draws, record.byes, record.noShows)}
        </span>
        <span className="tournament-card__score" aria-hidden="true">
          {record.wins}-{record.losses}
          {record.draws ? `-${record.draws}` : ''}
        </span>
        {tournament.placement && (
          <span className="tournament-card__placement">
            {t.placementOf(tournament.placement, tournament.playerCount)}
          </span>
        )}
        {extra && (
          <span className="tournament-card__extra muted" aria-hidden="true">
            {t.record(record.wins, record.losses, record.draws, record.byes, record.noShows)}
          </span>
        )}
      </p>
      <div className="tournament-card__menu">
        <MoreMenu label={t.moreActions} text={m.editor.more}>
          <button type="button" className="more-menu__item" onClick={props.onDuplicate}>
            {t.duplicate}
          </button>
          <button
            type="button"
            className="more-menu__item more-menu__item--danger"
            onClick={props.onDelete}
          >
            {t.delete}
          </button>
        </MoreMenu>
      </div>
    </li>
  );
}

/** Criar: nome, data (hoje) e formato; abre o torneio para adicionar as rodadas. */
function CreateForm({ onCancel }: { readonly onCancel: () => void }) {
  const { m } = useI18n();
  const t = m.tournaments;
  const { options } = useFormatOptions();
  const [name, setName] = useState('');
  const [date, setDate] = useState(todayLocal);
  const [format, setFormat] = useState(options[0]?.value ?? 'STANDARD');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), date: useId(), format: useId() };

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        createNewTournament({ name, date, format })
          .then((saved) => navigate({ name: 'tournament', id: saved.id }))
          .catch((e: unknown) => {
            setError(describeTournamentError(e));
            setBusy(false);
          });
      }}
    >
      <label className="field" htmlFor={ids.name}>
        <span className="field__label">{t.nameLabel}</span>
        <input
          id={ids.name}
          type="text"
          value={name}
          maxLength={80}
          placeholder={t.namePlaceholder}
          required
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="field" htmlFor={ids.date}>
        <span className="field__label">{t.dateLabel}</span>
        <input
          id={ids.date}
          type="date"
          value={date}
          required
          onChange={(event) => setDate(event.target.value)}
        />
      </label>
      <label className="field" htmlFor={ids.format}>
        <span className="field__label">{t.formatLabel}</span>
        <select id={ids.format} value={format} onChange={(e) => setFormat(e.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onCancel}>
          {m.common.cancel}
        </button>
        <button type="submit" className="button" disabled={busy}>
          {t.create}
        </button>
      </div>
    </form>
  );
}
