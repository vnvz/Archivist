import { useId, useMemo, useRef, useState } from 'react';
import {
  TOURNAMENT_LIMITS,
  byeWouldClear,
  clearForBye,
  gamesProblem,
  scoreMismatch,
  setFirstGameStart,
  setOpponentChampion,
  setRoundStage,
  type GameScore,
  type OpponentChampion,
  type RoundResult,
  type RoundStage,
  type MatchType,
  type TournamentRound,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';

/** Opções exclusivas como botões (`role="radiogroup"`, padrão `segmented` do app). */
function Choice<T extends string>(props: {
  readonly label: string;
  readonly value: T | null;
  readonly options: readonly (readonly [T, string])[];
  readonly onChange: (value: T) => void;
  readonly describedBy?: string;
}) {
  const labelId = useId();
  return (
    <div className="field">
      <span className="field__label" id={labelId}>
        {props.label}
      </span>
      <div
        className="segmented tournament-choice"
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={props.describedBy}
      >
        {props.options.map(([value, text]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={props.value === value}
            className="segmented__item"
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
  const { m } = useI18n();
  const t = m.tournaments;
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

/**
 * Champion do oponente: busca nos Champions do catálogo (os já registrados primeiro),
 * com o nome digitado como alternativa quando não há correspondência (spec 09 §5).
 */
function ChampionField(props: {
  readonly value: OpponentChampion | null;
  readonly recent: readonly OpponentChampion[];
  readonly onChange: (value: OpponentChampion | null) => void;
}) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.tournaments;
  const id = useId();
  const listId = useId();
  const hintId = useId();
  const [text, setText] = useState(props.value?.name ?? '');

  const champions = useMemo(() => {
    const byName = new Map<string, string>();
    for (const card of data?.byId.values() ?? []) {
      if (card.types.includes('CHAMPION') && !byName.has(card.name)) byName.set(card.name, card.id);
    }
    return byName;
  }, [data]);
  const options = useMemo(() => {
    const recentNames = props.recent.map((c) => c.name);
    const rest = [...champions.keys()]
      .filter((n) => !recentNames.includes(n))
      .sort((a, b) => a.localeCompare(b));
    return [...recentNames, ...rest];
  }, [champions, props.recent]);

  const resolve = (value: string): OpponentChampion | null => {
    const name = value.trim();
    if (!name) return null;
    const exact =
      [...champions.entries()].find(([n]) => n.toLowerCase() === name.toLowerCase()) ?? null;
    if (exact) return { cardId: exact[1], name: exact[0] };
    const recent = props.recent.find((c) => c.name.toLowerCase() === name.toLowerCase());
    return recent ?? { cardId: null, name };
  };
  const typed = props.value && props.value.cardId === null;

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {t.championLabel}
      </label>
      <div className="tournament-champion">
        <input
          id={id}
          type="text"
          list={listId}
          value={text}
          maxLength={TOURNAMENT_LIMITS.championName}
          placeholder={t.championPlaceholder}
          autoComplete="off"
          aria-describedby={typed ? hintId : undefined}
          onChange={(e) => {
            setText(e.target.value);
            props.onChange(resolve(e.target.value));
          }}
        />
        {text && (
          <button
            type="button"
            className="button button--ghost button--compact"
            onClick={() => {
              setText('');
              props.onChange(null);
            }}
          >
            {t.championClear}
          </button>
        )}
      </div>
      <datalist id={listId}>
        {options.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {typed && (
        <p id={hintId} className="muted small">
          {t.championTyped(props.value!.name)}
        </p>
      )}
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

/**
 * Formulário de uma rodada (spec 09 §5). Trabalha num rascunho; nada é gravado até
 * "Salvar rodada". Mudar para bye limpa os campos que não se aplicam (avisando), e voltar
 * do bye antes de salvar devolve o que estava preenchido.
 */
export function RoundForm(props: {
  readonly initial: TournamentRound;
  readonly defaultLabel: string;
  readonly recentChampions: readonly OpponentChampion[];
  readonly onSave: (round: TournamentRound) => void;
  readonly onCancel: () => void;
  readonly onDelete?: (() => void) | undefined;
  readonly error: string | null;
}) {
  const { m } = useI18n();
  const t = m.tournaments;
  const [draft, setDraft] = useState(props.initial);
  const [announce, setAnnounce] = useState('');
  const beforeBye = useRef<TournamentRound | null>(null);
  const ids = { result: useId(), dice: useId(), score: useId() };
  const bye = draft.result === 'bye';

  const setResult = (result: RoundResult) => {
    if (result === draft.result) return;
    if (result === 'bye') {
      if (byeWouldClear(draft)) {
        beforeBye.current = draft;
        setAnnounce(t.byeCleared);
      }
      setDraft(clearForBye(draft));
      return;
    }
    setAnnounce('');
    const restored = beforeBye.current;
    beforeBye.current = null;
    setDraft({
      ...(restored && draft.result === 'bye' ? restored : draft),
      result,
      comment: draft.comment,
    });
  };

  const scoreError = draft.games ? gamesProblem(draft.matchType, draft.games) : null;
  const mismatch = !scoreError && scoreMismatch(draft);
  const maxGames = draft.matchType === 'bo1' ? 1 : 3;
  const score = draft.games ?? EMPTY_SCORE;
  const setScore = (patch: Partial<GameScore>) =>
    setDraft({ ...draft, games: { ...score, ...patch } });

  const swiss = draft.stage === 'swiss';
  const started = draft.firstGameStart?.iStarted;
  const startValue = started === undefined ? null : started ? 'yes' : 'no';

  return (
    <form
      className="form round-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!scoreError) props.onSave(draft);
      }}
    >
      <TextField
        label={t.labelLabel}
        value={draft.label}
        max={TOURNAMENT_LIMITS.roundLabel}
        placeholder={props.defaultLabel}
        onChange={(label) => setDraft({ ...draft, label })}
      />
      <Choice<RoundResult>
        label={t.resultLabel}
        value={draft.result}
        describedBy={ids.result}
        options={(['win', 'loss', 'draw', 'bye'] as const).map((r) => [r, t.results[r]] as const)}
        onChange={setResult}
      />
      <p id={ids.result} className="muted small">
        {bye ? t.byeHelp : t.drawHelp}
      </p>
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
      {announce && (
        <p className="alert alert--info small" aria-hidden="true">
          {announce}
        </p>
      )}

      <div className="round-form__row">
        <Choice<RoundStage>
          label={t.stageLabel}
          value={draft.stage}
          options={(['swiss', 'playoff'] as const).map((s) => [s, t.stages[s]] as const)}
          onChange={(stage) => setDraft(setRoundStage(draft, stage))}
        />
        <Choice<MatchType>
          label={t.matchTypeLabel}
          value={draft.matchType}
          options={(['bo1', 'bo3'] as const).map((s) => [s, t.matchTypes[s]] as const)}
          onChange={(matchType) => setDraft({ ...draft, matchType })}
        />
      </div>

      {!bye && (
        <>
          <ChampionField
            value={draft.opponentChampion}
            recent={props.recentChampions}
            onChange={(c) => setDraft(setOpponentChampion(draft, c))}
          />

          <fieldset className="round-form__score" aria-describedby={ids.score}>
            <legend className="field__label">{t.gamesLabel}</legend>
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

          <Choice<'yes' | 'no' | 'unknown'>
            label={swiss ? t.diceQuestion : t.startQuestion}
            value={startValue ?? 'unknown'}
            describedBy={ids.dice}
            options={[
              ['yes', swiss ? t.yes : t.me],
              ['no', swiss ? t.no : t.opponent],
              ['unknown', t.dontRemember],
            ]}
            onChange={(v) =>
              setDraft(setFirstGameStart(draft, v === 'unknown' ? null : v === 'yes'))
            }
          />
          <p id={ids.dice} className="muted small">
            {swiss ? t.diceHelp : t.startHelp}
          </p>

          <TextField
            label={t.opponentDeckLabel}
            value={draft.opponentDeckName}
            max={TOURNAMENT_LIMITS.opponentDeckName}
            placeholder={t.opponentDeckPlaceholder}
            onChange={(opponentDeckName) => setDraft({ ...draft, opponentDeckName })}
          />
          <TextField
            label={t.opponentNameLabel}
            value={draft.opponentName}
            max={TOURNAMENT_LIMITS.opponentName}
            onChange={(opponentName) => setDraft({ ...draft, opponentName })}
          />
        </>
      )}

      <TextField
        label={t.commentLabel}
        value={draft.comment}
        max={TOURNAMENT_LIMITS.comment}
        multiline
        onChange={(comment) => setDraft({ ...draft, comment })}
      />

      {props.error && (
        <p className="alert alert--error" role="alert">
          {props.error}
        </p>
      )}
      <div className="form-actions">
        {props.onDelete && (
          <button
            type="button"
            className="button button--ghost button--danger-text form-actions__start"
            onClick={props.onDelete}
          >
            {t.deleteRound}
          </button>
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
