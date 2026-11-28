import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  TOURNAMENT_LIMITS,
  clearForBye,
  clearForNoShow,
  gamesProblem,
  scoreMismatch,
  setFirstGameStart,
  setOpponentChampion,
  setRoundStage,
  type GameScore,
  type MatchType,
  type OpponentChampion,
  type TournamentRound,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { ChampionTile, championsByName } from './ChampionTile';

/** Tipo escolhido na primeira etapa (spec 09 + redesign de 2026-11-28). */
export type RoundKind = 'swiss' | 'playoff' | 'bye' | 'noShow';

export const roundKind = (round: TournamentRound): RoundKind =>
  round.result === 'bye' || round.result === 'noShow' ? round.result : round.stage;

/** Opções exclusivas como botões grandes (`role="radiogroup"`). */
function Choice<T extends string>(props: {
  readonly label: ReactNode;
  readonly value: T | null;
  readonly options: readonly (readonly [T, string, string?])[];
  readonly onChange: (value: T) => void;
  readonly describedBy?: string;
  readonly className?: string;
}) {
  const labelId = useId();
  return (
    <div className={`field round-choice ${props.className ?? ''}`}>
      <span className="field__label" id={labelId}>
        {props.label}
      </span>
      <div
        className="round-choice__options"
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={props.describedBy}
      >
        {props.options.map(([value, text, tone]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={props.value === value}
            className={`round-choice__option${tone ? ` round-choice__option--${tone}` : ''}`}
            onClick={() => props.onChange(value)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Contador com − e + (alvo de toque grande; o número fica num campo editável). */
function Stepper(props: {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
}) {
  const t = useI18n().m.tournaments;
  const id = useId();
  const clamp = (n: number) => Math.max(0, Math.min(props.max, n));
  return (
    <div className="tournament-stepper">
      <label htmlFor={id} className="tournament-stepper__label small">
        {props.label}
      </label>
      <div className="tournament-stepper__controls">
        <button
          type="button"
          className="button button--secondary tournament-stepper__button"
          aria-label={t.less(props.label)}
          disabled={props.value <= 0}
          onClick={() => props.onChange(clamp(props.value - 1))}
        >
          −
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={props.max}
          value={props.value}
          onChange={(e) => props.onChange(clamp(Number(e.target.value) || 0))}
        />
        <button
          type="button"
          className="button button--secondary tournament-stepper__button"
          aria-label={t.more(props.label)}
          disabled={props.value >= props.max}
          onClick={() => props.onChange(clamp(props.value + 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}

/** Quantos Champions o carrossel mostra de uma vez (a busca filtra o resto). */
const CAROUSEL_LIMIT = 24;

/**
 * Champion do oponente: busca com carrossel de cartas (arte e nome). Os já registrados
 * aparecem primeiro; sem correspondência, o nome digitado é usado como está.
 */
function ChampionPicker(props: {
  readonly value: OpponentChampion | null;
  readonly recent: readonly OpponentChampion[];
  readonly onChange: (value: OpponentChampion | null) => void;
}) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.tournaments;
  const id = useId();
  const hintId = useId();
  const [text, setText] = useState(props.value?.name ?? '');
  const byName = useMemo(() => championsByName(data), [data]);

  const options = useMemo(() => {
    const query = text.trim().toLowerCase();
    const seen = new Set<string>();
    const list: OpponentChampion[] = [];
    const push = (c: OpponentChampion) => {
      const key = c.name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(c);
    };
    // O selecionado sempre à vista; depois os já registrados; depois o catálogo.
    if (props.value) push(props.value);
    for (const c of props.recent) if (!query || c.name.toLowerCase().includes(query)) push(c);
    const catalog = [...byName.values()]
      .filter((card) => !query || card.name.toLowerCase().includes(query))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const card of catalog) push({ cardId: card.id, name: card.name });
    return list.slice(0, CAROUSEL_LIMIT);
  }, [byName, props.recent, props.value, text]);

  const select = (champion: OpponentChampion) => {
    const same = props.value?.name.toLowerCase() === champion.name.toLowerCase();
    props.onChange(same ? null : champion);
    if (!same) setText(champion.name);
  };
  const onType = (value: string) => {
    setText(value);
    const name = value.trim();
    if (!name) return props.onChange(null);
    const card = byName.get(name.toLowerCase());
    const recent = props.recent.find((c) => c.name.toLowerCase() === name.toLowerCase());
    props.onChange(
      card ? { cardId: card.id, name: card.name } : (recent ?? { cardId: null, name }),
    );
  };
  const typed = props.value !== null && props.value.cardId === null;

  return (
    <div className="field champion-picker">
      <label className="field__label" htmlFor={id}>
        {t.championLabel}
      </label>
      <input
        id={id}
        type="search"
        className="champion-picker__search"
        value={text}
        maxLength={TOURNAMENT_LIMITS.championName}
        placeholder={t.searchChampions}
        autoComplete="off"
        aria-describedby={hintId}
        onChange={(e) => onType(e.target.value)}
      />
      <ul className="champion-picker__list" aria-label={t.championOptions}>
        {options.map((c) => {
          const selected = props.value?.name.toLowerCase() === c.name.toLowerCase();
          return (
            <li key={c.cardId ?? `name:${c.name}`}>
              <button
                type="button"
                className="champion-picker__option"
                aria-pressed={selected}
                onClick={() => select(c)}
              >
                <ChampionTile champion={c} size="md" />
                <span className="champion-picker__name">{c.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p id={hintId} className="muted small" aria-live="polite">
        {typed
          ? t.championTyped(props.value!.name)
          : options.length === 0 && text.trim()
            ? t.noChampionMatch
            : ''}
      </p>
    </div>
  );
}

function TextField(props: {
  readonly label: string;
  readonly value: string;
  readonly max: number;
  readonly placeholder?: string;
  readonly multiline?: boolean;
  readonly onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span className="field__label">{props.label}</span>
      {props.multiline ? (
        <textarea
          id={id}
          value={props.value}
          maxLength={props.max}
          rows={3}
          placeholder={props.placeholder}
          onChange={(e) => props.onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          type="text"
          value={props.value}
          maxLength={props.max}
          placeholder={props.placeholder}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </label>
  );
}

const EMPTY_SCORE: GameScore = { wins: 0, losses: 0, draws: 0 };

const KIND_ICONS: Record<RoundKind, string> = {
  swiss: 'M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01',
  playoff:
    'M7.5 4h9v5a4.5 4.5 0 0 1-9 0V4ZM7.5 6H4.5v1.5A3 3 0 0 0 7.6 10.5M16.5 6h3v1.5a3 3 0 0 1-3.1 3M12 13.5V17M8.5 20h7',
  bye: 'M6 6l7 6-7 6V6ZM17 6v12',
  noShow: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 20a7 7 0 0 1 11.3-5.5M4 4l16 16',
};

/** Primeira etapa: o tipo da rodada. */
function KindStep(props: {
  readonly onPick: (kind: RoundKind) => void;
  readonly onCancel: () => void;
}) {
  const t = useI18n().m.tournaments;
  return (
    <div className="round-kind">
      <p className="muted round-kind__hint">{t.roundTypeHint}</p>
      <div className="round-kind__grid">
        {(['swiss', 'playoff', 'bye', 'noShow'] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            className={`round-kind__option round-kind__option--${kind}`}
            onClick={() => props.onPick(kind)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d={KIND_ICONS[kind]}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="round-kind__text">
              <span className="round-kind__title">{t.roundTypes[kind].title}</span>
              <span className="muted small">{t.roundTypes[kind].hint}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={props.onCancel}>
          {t.cancel}
        </button>
      </div>
    </div>
  );
}

/** Aplica o tipo escolhido ao rascunho. */
function withKind(round: TournamentRound, kind: RoundKind): TournamentRound {
  if (kind === 'bye') return clearForBye(round);
  if (kind === 'noShow') return clearForNoShow(round);
  const staged = setRoundStage(round, kind);
  return staged.result === 'bye' || staged.result === 'noShow'
    ? { ...staged, result: 'win' }
    : staged;
}

/**
 * Formulário de uma rodada (spec 09 §5), numa folha em duas etapas: o tipo (normal,
 * playoff, bye ou no show) e os dados. Trabalha num rascunho; nada é gravado até "Salvar
 * rodada". Trocar o tipo antes de salvar devolve o que estava preenchido.
 */
export function RoundForm(props: {
  readonly initial: TournamentRound;
  readonly isNew: boolean;
  readonly defaultLabel: string;
  readonly recentChampions: readonly OpponentChampion[];
  readonly onSave: (round: TournamentRound) => void;
  readonly onCancel: () => void;
  readonly onDelete?: (() => void) | undefined;
  readonly onMove?: ((delta: -1 | 1) => void) | undefined;
  readonly canMove?: { readonly up: boolean; readonly down: boolean };
  readonly error: string | null;
}) {
  const { m } = useI18n();
  const t = m.tournaments;
  const [step, setStep] = useState<'kind' | 'form'>(props.isNew ? 'kind' : 'form');
  const [draft, setDraft] = useState(props.initial);
  /** O que estava preenchido antes de virar bye/no show (para voltar sem perder). */
  const filled = useRef<TournamentRound>(props.initial);
  const ids = { dice: useId(), score: useId() };
  const kind = roundKind(draft);

  const pickKind = (next: RoundKind) => {
    if (kind !== 'bye' && kind !== 'noShow') filled.current = draft;
    const source = next === 'bye' || next === 'noShow' ? draft : filled.current;
    setDraft(withKind({ ...source, comment: draft.comment, label: draft.label }, next));
    setStep('form');
  };

  if (step === 'kind') return <KindStep onPick={pickKind} onCancel={props.onCancel} />;

  const played = kind === 'swiss' || kind === 'playoff';
  const scoreError = draft.games ? gamesProblem(draft.matchType, draft.games) : null;
  const mismatch = !scoreError && scoreMismatch(draft);
  const maxGames = draft.matchType === 'bo1' ? 1 : 3;
  const score = draft.games ?? EMPTY_SCORE;
  const setScore = (patch: Partial<GameScore>) =>
    setDraft({ ...draft, games: { ...score, ...patch } });
  const started = draft.firstGameStart?.iStarted;
  const startValue = started === undefined ? 'unknown' : started ? 'yes' : 'no';

  return (
    <form
      className="form round-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!scoreError) props.onSave(draft);
      }}
    >
      <button
        type="button"
        className="round-form__kind"
        aria-label={`${t.changeType}: ${t.roundTypes[kind].title}`}
        onClick={() => setStep('kind')}
      >
        <span aria-hidden="true">←</span> {t.roundTypes[kind].title}
      </button>

      {kind === 'bye' && <p className="muted small">{t.byeHelp}</p>}
      {kind === 'noShow' && <p className="muted small">{t.noShowHelp}</p>}

      {kind !== 'bye' && (
        <ChampionPicker
          value={draft.opponentChampion}
          recent={props.recentChampions}
          onChange={(c) => setDraft(setOpponentChampion(draft, c))}
        />
      )}

      {played && (
        <>
          <Choice<'yes' | 'no' | 'unknown'>
            label={kind === 'swiss' ? t.diceQuestion : t.startQuestion}
            value={startValue}
            describedBy={ids.dice}
            options={
              kind === 'swiss'
                ? [
                    ['yes', t.diceWonOption, 'win'],
                    ['no', t.diceLostOption, 'loss'],
                    ['unknown', t.dontRemember],
                  ]
                : [
                    ['yes', t.startFirstOption, 'neutral'],
                    ['no', t.startSecondOption, 'neutral'],
                    ['unknown', t.dontRemember],
                  ]
            }
            onChange={(v) =>
              setDraft(setFirstGameStart(draft, v === 'unknown' ? null : v === 'yes'))
            }
          />
          <p id={ids.dice} className="muted small round-form__help">
            {kind === 'swiss' ? t.diceHelp : t.startHelp}
          </p>

          <Choice<'win' | 'loss' | 'draw'>
            label={t.resultLabel}
            value={draft.result as 'win' | 'loss' | 'draw'}
            className="round-choice--result"
            options={[
              ['win', t.results.win, 'win'],
              ['loss', t.results.loss, 'loss'],
              ['draw', t.results.draw, 'draw'],
            ]}
            onChange={(result) => setDraft({ ...draft, result })}
          />
          <p className="muted small round-form__help">{t.drawHelp}</p>
        </>
      )}

      {kind !== 'bye' && (
        <div className="round-form__pair">
          <TextField
            label={t.opponentNameLabel}
            value={draft.opponentName}
            max={TOURNAMENT_LIMITS.opponentName}
            onChange={(opponentName) => setDraft({ ...draft, opponentName })}
          />
          <TextField
            label={t.opponentDeckLabel}
            value={draft.opponentDeckName}
            max={TOURNAMENT_LIMITS.opponentDeckName}
            placeholder={t.opponentDeckPlaceholder}
            onChange={(opponentDeckName) => setDraft({ ...draft, opponentDeckName })}
          />
        </div>
      )}

      <TextField
        label={t.commentLabel}
        value={draft.comment}
        max={TOURNAMENT_LIMITS.comment}
        multiline
        onChange={(comment) => setDraft({ ...draft, comment })}
      />

      <details className="round-form__more" open={draft.games !== null || draft.label !== ''}>
        <summary>{t.gamesLabel}</summary>
        <div className="round-form__more-body">
          <TextField
            label={t.labelLabel}
            value={draft.label}
            max={TOURNAMENT_LIMITS.roundLabel}
            placeholder={props.defaultLabel}
            onChange={(label) => setDraft({ ...draft, label })}
          />
          <Choice<MatchType>
            label={t.matchTypeLabel}
            value={draft.matchType}
            options={(['bo1', 'bo3'] as const).map((s) => [s, t.matchTypes[s]] as const)}
            onChange={(matchType) => setDraft({ ...draft, matchType })}
          />
          {played && (
            <fieldset className="round-form__score" aria-describedby={ids.score}>
              <legend className="visually-hidden">{t.gamesLabel}</legend>
              <div className="round-form__steppers">
                <Stepper
                  label={t.gameWins}
                  value={score.wins}
                  max={maxGames}
                  onChange={(wins) => setScore({ wins })}
                />
                <Stepper
                  label={t.gameLosses}
                  value={score.losses}
                  max={maxGames}
                  onChange={(losses) => setScore({ losses })}
                />
                <Stepper
                  label={t.gameDraws}
                  value={score.draws}
                  max={maxGames}
                  onChange={(draws) => setScore({ draws })}
                />
              </div>
              {draft.games && (
                <button
                  type="button"
                  className="button button--ghost button--compact"
                  onClick={() => setDraft({ ...draft, games: null })}
                >
                  {t.clearScore}
                </button>
              )}
              <div id={ids.score} aria-live="polite">
                {scoreError && (
                  <p className="field-error small" role="alert">
                    {t.gamesInvalid[scoreError]}
                  </p>
                )}
                {mismatch && <p className="muted small">{t.scoreMismatch}</p>}
              </div>
            </fieldset>
          )}
        </div>
      </details>

      {props.error && (
        <p className="alert alert--error" role="alert">
          {props.error}
        </p>
      )}
      <div className="form-actions round-form__actions">
        {props.onDelete && (
          <button
            type="button"
            className="button button--ghost button--danger-text form-actions__start"
            onClick={props.onDelete}
          >
            {t.deleteRound}
          </button>
        )}
        {props.onMove && (
          <>
            <button
              type="button"
              className="button button--ghost button--compact"
              aria-label={t.moveUp(props.defaultLabel)}
              disabled={!props.canMove?.up}
              onClick={() => props.onMove!(-1)}
            >
              ↑
            </button>
            <button
              type="button"
              className="button button--ghost button--compact"
              aria-label={t.moveDown(props.defaultLabel)}
              disabled={!props.canMove?.down}
              onClick={() => props.onMove!(1)}
            >
              ↓
            </button>
          </>
        )}
        <button type="button" className="button button--secondary" onClick={props.onCancel}>
          {t.cancel}
        </button>
        <button type="submit" className="button" disabled={scoreError !== null}>
          {t.saveRound}
        </button>
      </div>
    </form>
  );
}
