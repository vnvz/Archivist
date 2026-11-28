import { useId, useMemo } from 'react';
import {
  EMPTY_TOURNAMENT_FILTER,
  allRounds,
  filterTournaments,
  tournamentStats,
  type MatchRecord,
  type Tournament,
  type TournamentFilter,
  type TournamentRound,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { useFormatOptions } from '../decks/formats';

/**
 * Estatísticas (spec 09 §7): retrospecto e % com a fórmula à vista, jogos, por Champion
 * adversário, dado (só rodadas normais), começar o jogo 1 e Bo1 × Bo3. Cada número mostra
 * de quantas partidas saiu, e o que ficou de fora é dito.
 */
export function TournamentStatsView({ rounds }: { readonly rounds: readonly TournamentRound[] }) {
  const { m } = useI18n();
  const t = m.tournaments;
  const s = useMemo(() => tournamentStats(rounds), [rounds]);
  if (s.record.matches === 0) return <p className="muted small">{t.noStats}</p>;
  const pct = (r: MatchRecord) => t.pct(r.winRate, r.matches);
  const rec = (r: MatchRecord) => t.record(r.wins, r.losses, r.draws, r.byes, r.noShows);

  return (
    <div className="tournament-stats">
      <dl className="tournament-stats__grid">
        <div className="tournament-stats__item">
          <dt>{t.recordLabel}</dt>
          <dd className="tournament-stats__big">{rec(s.record)}</dd>
        </div>
        <div className="tournament-stats__item">
          <dt>{t.winRateTitle}</dt>
          <dd className="tournament-stats__big">{pct(s.record)}</dd>
          <dd className="muted small">{t.formula}</dd>
        </div>
        <div className="tournament-stats__item">
          <dt>{t.gamesTitle}</dt>
          {s.games.rounds === 0 ? (
            <dd className="muted small">{t.gamesNone}</dd>
          ) : (
            <>
              <dd className="tournament-stats__big">
                {t.record(s.games.wins, s.games.losses, s.games.draws, 0)}
              </dd>
              <dd className="muted small">{t.gamesNote(s.games.rounds)}</dd>
            </>
          )}
        </div>
        <div className="tournament-stats__item">
          <dt>{t.typeTitle}</dt>
          <dd>
            {m.tournaments.matchTypes.bo1}: {pct(s.byType.bo1)}
          </dd>
          <dd>
            {m.tournaments.matchTypes.bo3}: {pct(s.byType.bo3)}
          </dd>
        </div>
      </dl>

      <h4 className="tournament-stats__title">{t.diceTitle}</h4>
      {s.dice.recorded === 0 ? (
        <p className="muted small">{t.diceExcluded(s.dice.excluded)}</p>
      ) : (
        <dl className="tournament-stats__rows">
          <div>
            <dt>{t.diceWon}</dt>
            <dd>{t.pct(s.dice.wonRate, s.dice.recorded)}</dd>
          </div>
          <div>
            <dt>{t.diceWhenWon}</dt>
            <dd>{pct(s.dice.started)}</dd>
          </div>
          <div>
            <dt>{t.diceWhenLost}</dt>
            <dd>{pct(s.dice.notStarted)}</dd>
          </div>
        </dl>
      )}
      {s.dice.recorded > 0 && s.dice.excluded > 0 && (
        <p className="muted small">{t.diceExcluded(s.dice.excluded)}</p>
      )}

      <h4 className="tournament-stats__title">{t.startTitle}</h4>
      <dl className="tournament-stats__rows">
        <div>
          <dt>{t.startStarted}</dt>
          <dd>{pct(s.start.started)}</dd>
        </div>
        <div>
          <dt>{t.startNotStarted}</dt>
          <dd>{pct(s.start.notStarted)}</dd>
        </div>
      </dl>
      {s.start.excluded > 0 && <p className="muted small">{t.startExcluded(s.start.excluded)}</p>}

      <h4 className="tournament-stats__title">{t.byChampionTitle}</h4>
      {s.byChampion.length === 0 ? (
        <p className="muted small">{t.byChampionNone}</p>
      ) : (
        <table className="tournament-stats__table">
          <thead>
            <tr>
              <th scope="col">{t.championLabel}</th>
              <th scope="col">{t.recordLabel}</th>
              <th scope="col">{t.winRateTitle}</th>
            </tr>
          </thead>
          <tbody>
            {s.byChampion.map((c) => (
              <tr key={c.key}>
                <th scope="row">{c.name}</th>
                <td>{rec(c.record)}</td>
                <td>{pct(c.record)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {s.withoutChampion > 0 && (
        <p className="muted small">{t.withoutChampion(s.withoutChampion)}</p>
      )}
    </div>
  );
}

/** Estatísticas gerais da lista, com filtros por período, formato e deck usado. */
export function TournamentStatsPanel(props: {
  readonly tournaments: readonly Tournament[];
  readonly filter: TournamentFilter;
  readonly onFilter: (filter: TournamentFilter) => void;
}) {
  const { tournaments, filter, onFilter } = props;
  const { m } = useI18n();
  const t = m.tournaments;
  const { labelOf } = useFormatOptions();
  const ids = { from: useId(), to: useId(), format: useId(), deck: useId() };
  const formats = useMemo(() => [...new Set(tournaments.map((x) => x.format))], [tournaments]);
  const decks = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const x of tournaments) {
      const name = x.deck?.name.trim();
      if (name && !byKey.has(name.toLowerCase())) byKey.set(name.toLowerCase(), name);
    }
    return [...byKey.values()].sort((a, b) => a.localeCompare(b));
  }, [tournaments]);
  const rounds = useMemo(
    () => allRounds(filterTournaments(tournaments, filter)),
    [tournaments, filter],
  );
  const filtered =
    filter.from !== null ||
    filter.to !== null ||
    filter.format !== null ||
    filter.deckName !== null;

  return (
    <details className="tournament-stats-panel">
      <summary>
        <h3 className="tournament-stats-panel__title">{t.statsTitle}</h3>
      </summary>
      <fieldset className="tournament-stats-panel__filters">
        <legend className="visually-hidden">{t.statsFilters}</legend>
        <label className="field" htmlFor={ids.from}>
          <span className="field__label">{t.filterFrom}</span>
          <input
            id={ids.from}
            type="date"
            value={filter.from ?? ''}
            onChange={(e) => onFilter({ ...filter, from: e.target.value || null })}
          />
        </label>
        <label className="field" htmlFor={ids.to}>
          <span className="field__label">{t.filterTo}</span>
          <input
            id={ids.to}
            type="date"
            value={filter.to ?? ''}
            onChange={(e) => onFilter({ ...filter, to: e.target.value || null })}
          />
        </label>
        <label className="field" htmlFor={ids.format}>
          <span className="field__label">{t.formatLabel}</span>
          <select
            id={ids.format}
            value={filter.format ?? ''}
            onChange={(e) => onFilter({ ...filter, format: e.target.value || null })}
          >
            <option value="">{t.anyFormat}</option>
            {formats.map((f) => (
              <option key={f} value={f}>
                {labelOf(f)}
              </option>
            ))}
          </select>
        </label>
        <label className="field" htmlFor={ids.deck}>
          <span className="field__label">{t.filterDeck}</span>
          <select
            id={ids.deck}
            value={filter.deckName ?? ''}
            onChange={(e) => onFilter({ ...filter, deckName: e.target.value || null })}
          >
            <option value="">{t.anyDeck}</option>
            {decks.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        {filtered && (
          <button
            type="button"
            className="button button--ghost"
            onClick={() => onFilter({ ...EMPTY_TOURNAMENT_FILTER, text: filter.text })}
          >
            {t.clearFilters}
          </button>
        )}
      </fieldset>
      <TournamentStatsView rounds={rounds} />
    </details>
  );
}
