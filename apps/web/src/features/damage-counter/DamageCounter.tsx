import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useI18n } from '../../i18n/store';
import { goBack } from '../../routing';
import { Modal } from '../../ui/Modal';
import { MenuIcon } from '../../ui/icons';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { useWakeLock } from '../../ui/useWakeLock';
import {
  HOLD_DELAY_MS,
  HOLD_INTERVAL_MS,
  HOLD_STEP,
  PLAYER_NAME_MAX_LENGTH,
  PLAYERS,
  UNDO_WINDOW_MS,
  applyDelta,
  holdRepeats,
  releaseDelta,
  resetMatch,
  setPlayerNames,
  undoReset,
  type CounterState,
  type PlayerIndex,
} from './counter-state';
import { loadCounter, saveCounter } from './counter-storage';

/** Indicador flutuante de um toque (+1, −5…), em coordenadas da metade do jogador. */
interface Float {
  readonly id: number;
  readonly player: PlayerIndex;
  readonly delta: number;
  readonly x: number;
  readonly y: number;
}

const FLOAT_MS = 750;
/** Sinal de menos tipográfico (U+2212), mais legível que o hífen. */
const formatDelta = (delta: number) => (delta > 0 ? `+${delta}` : `−${-delta}`);

/**
 * Contador de dano para dois jogadores, em tela cheia (`#/counter`,
 * docs/ARCHITECTURE.md §5.12). A metade de cima é girada 180° para o
 * oponente. Cada metade tem dois botões: direita (do ponto de vista do
 * jogador) soma, esquerda subtrai; como a metade de cima está girada, a
 * direita do oponente aparece à esquerda da tela.
 */
export function DamageCounter() {
  const { m } = useI18n();
  const t = m.counter;
  const [state, setState] = useState<CounterState>(loadCounter);
  const current = useRef(state);
  const [floats, setFloats] = useState<readonly Float[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [namesOpen, setNamesOpen] = useState(false);
  const [undo, setUndo] = useState<CounterState | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);
  const nextFloat = useRef(0);
  const helpId = useId();

  useDocumentTitle(t.title);
  useWakeLock();
  useEffect(() => {
    saveCounter(state);
  }, [state]);
  // Sem rolagem nem "puxar para atualizar" atrás da tela cheia.
  useEffect(() => {
    document.documentElement.classList.add('counter-open');
    return () => {
      document.documentElement.classList.remove('counter-open');
      window.clearTimeout(undoTimer.current);
    };
  }, []);

  const nameOf = (player: PlayerIndex) => state.names[player] || t.defaultName(player + 1);

  const commit = (next: CounterState) => {
    current.current = next;
    setState(next);
  };

  const change = (player: PlayerIndex, delta: number, point: { x: number; y: number } | null) => {
    const next = applyDelta(current.current, player, delta);
    if (next === current.current) return; // já no limite
    commit(next);
    const name = current.current.names[player] || t.defaultName(player + 1);
    setAnnouncement(t.damage(name, next.damage[player]));
    const id = nextFloat.current++;
    setFloats((list) => [...list, { id, player, delta, x: point?.x ?? 50, y: point?.y ?? 30 }]);
    window.setTimeout(() => setFloats((list) => list.filter((f) => f.id !== id)), FLOAT_MS);
  };

  const reset = () => {
    const { state: next, undo: previous } = resetMatch(current.current);
    commit(next);
    setUndo(previous);
    setAnnouncement(t.resetDone);
    window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_WINDOW_MS);
  };

  const restore = () => {
    if (!undo) return;
    commit(undoReset(current.current, undo));
    setUndo(null);
    window.clearTimeout(undoTimer.current);
    setAnnouncement(t.undone);
  };

  const half = (player: PlayerIndex) => {
    const name = nameOf(player);
    return (
      <section className={`counter__half counter__half--p${player + 1}`} aria-label={t.half(name)}>
        <DamageButton
          side="minus"
          label={t.decrease(name)}
          describedBy={helpId}
          onStep={(delta, point) => change(player, delta, point)}
        />
        <DamageButton
          side="plus"
          label={t.increase(name)}
          describedBy={helpId}
          onStep={(delta, point) => change(player, delta, point)}
        />
        <div className="counter__face" aria-hidden="true">
          {/* Placa de vidro sobre a "fumaça" da cor do jogador (styles/counter.css). */}
          <div className="counter__plate">
            <span className="counter__name">{name}</span>
            <span className="counter__value">{state.damage[player]}</span>
          </div>
        </div>
        {floats
          .filter((f) => f.player === player)
          .map((f) => (
            <span
              key={f.id}
              className={`counter__float counter__float--${f.delta > 0 ? 'up' : 'down'}`}
              style={{ left: `${f.x}%`, top: `${f.y}%` }}
              aria-hidden="true"
            >
              {formatDelta(f.delta)}
            </span>
          ))}
      </section>
    );
  };

  return (
    <div className="counter" onContextMenu={(e) => e.preventDefault()}>
      <p id={helpId} className="visually-hidden">
        {t.help}
      </p>
      {/* Jogador 2 primeiro: é a metade de cima (girada), como na tela. */}
      {half(1)}
      <CenterButton label={t.center} onTap={() => setMenuOpen(true)} onHold={reset} />
      {half(0)}

      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      {undo && (
        <div className="counter__undo" role="status">
          <span>{t.resetDone}</span>
          <button type="button" className="button button--secondary" onClick={restore}>
            {t.undo}
          </button>
        </div>
      )}

      <Modal
        open={menuOpen}
        title={t.menuTitle}
        onClose={() => setMenuOpen(false)}
        className="counter-menu"
      >
        <div className="counter-menu__actions">
          <button
            type="button"
            className="button"
            onClick={() => {
              setMenuOpen(false);
              reset();
            }}
          >
            {t.reset}
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => {
              setMenuOpen(false);
              setNamesOpen(true);
            }}
          >
            {t.editNames}
          </button>
          <button type="button" className="button button--ghost" onClick={() => goBack()}>
            {t.exit}
          </button>
        </div>
      </Modal>

      <Modal open={namesOpen} title={t.namesTitle} onClose={() => setNamesOpen(false)}>
        <NamesForm
          names={state.names}
          onCancel={() => setNamesOpen(false)}
          onSave={(names) => {
            commit(setPlayerNames(current.current, names));
            setNamesOpen(false);
          }}
        />
      </Modal>
    </div>
  );
}

/** Posição do toque em % da metade, já no sistema de coordenadas dela (girada ou não). */
function pointIn(element: HTMLElement, event: ReactPointerEvent): { x: number; y: number } {
  const half = element.closest('.counter__half') ?? element;
  const rect = half.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * 100;
  const y = ((event.clientY - rect.top) / rect.height) * 100;
  // Metade girada 180°: o canto de cima à esquerda da tela é o de baixo à direita dela.
  const rotated = half.classList.contains('counter__half--p2');
  return rotated ? { x: 100 - x, y: 100 - y } : { x, y };
}

/**
 * Área de toque de um lado da metade. Toque: ±1 ao soltar. Segurando: ±5 a
 * partir de `HOLD_DELAY_MS` e a cada `HOLD_INTERVAL_MS` (contados por
 * `holdRepeats`, então atrasos do timer não perdem repetições). Teclado:
 * Enter/Espaço dão ±1 (o clique do teclado tem `detail === 0`).
 */
function DamageButton(props: {
  readonly side: 'minus' | 'plus';
  readonly label: string;
  readonly describedBy: string;
  readonly onStep: (delta: number, point: { x: number; y: number } | null) => void;
}) {
  const direction = props.side === 'plus' ? 1 : -1;
  const press = useRef<{
    start: number;
    applied: number;
    timer: number | undefined;
    point: { x: number; y: number };
  } | null>(null);
  const onStep = useRef(props.onStep);
  onStep.current = props.onStep;

  const stop = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => stop, []);

  const tick = () => {
    const current = press.current;
    if (!current) return;
    const due = holdRepeats(performance.now() - current.start);
    while (current.applied < due) {
      current.applied++;
      onStep.current(direction * HOLD_STEP, current.point);
    }
    const nextAt = current.start + HOLD_DELAY_MS + current.applied * HOLD_INTERVAL_MS;
    current.timer = window.setTimeout(tick, Math.max(0, nextAt - performance.now()));
  };

  return (
    <button
      type="button"
      className={`counter__side counter__side--${props.side}`}
      aria-label={props.label}
      aria-describedby={props.describedBy}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        stop();
        press.current = {
          start: performance.now(),
          applied: 0,
          timer: window.setTimeout(tick, HOLD_DELAY_MS),
          point: pointIn(event.currentTarget, event),
        };
      }}
      onPointerUp={() => {
        const current = press.current;
        if (!current) return;
        const delta = releaseDelta(direction, current.applied);
        const point = current.point;
        stop();
        if (delta !== 0) onStep.current(delta, point);
      }}
      onPointerCancel={stop}
      onClick={(event) => {
        if (event.detail === 0) onStep.current(direction, null);
      }}
    >
      <span className="counter__glyph" aria-hidden="true">
        {props.side === 'plus' ? '+' : '−'}
      </span>
    </button>
  );
}

/**
 * Botão do meio. Toque (ou teclado): menu. Segurar `HOLD_DELAY_MS`: zera direto.
 *
 * O menu abre no `click`, não no `pointerup`: no celular o navegador dispara o
 * `click` logo depois que o dedo sobe, e ele cairia no menu recém-aberto — bem no
 * centro, em "Zerar partida" (bug de 2026-11-19: um toque zerava a partida).
 */
function CenterButton(props: {
  readonly label: string;
  readonly onTap: () => void;
  readonly onHold: () => void;
}) {
  const timer = useRef<number | undefined>(undefined);
  /** O toque atual já virou "segurar" (zerou): o `click` que vem ao soltar é ignorado. */
  const held = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      className="counter__center"
      aria-label={props.label}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        held.current = false;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          held.current = true;
          props.onHold();
        }, HOLD_DELAY_MS);
      }}
      onPointerUp={() => window.clearTimeout(timer.current)}
      onPointerCancel={() => window.clearTimeout(timer.current)}
      onClick={() => {
        if (held.current) {
          held.current = false;
          return;
        }
        props.onTap();
      }}
    >
      <MenuIcon />
    </button>
  );
}

function NamesForm(props: {
  readonly names: readonly [string, string];
  readonly onCancel: () => void;
  readonly onSave: (names: readonly [string, string]) => void;
}) {
  const { m } = useI18n();
  const t = m.counter;
  const [values, setValues] = useState<[string, string]>([props.names[0], props.names[1]]);
  const ids = [useId(), useId()] as const;
  const problemIds = [useId(), useId()] as const;
  const problems = [
    useNameProblem(values[0], 'player', props.names[0]),
    useNameProblem(values[1], 'player', props.names[1]),
  ] as const;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (problems[0] || problems[1]) return; // o aviso já está ao lado do campo
    props.onSave(values);
  };

  return (
    <form className="form" onSubmit={submit}>
      {PLAYERS.map((player) => (
        <div className="field" key={player}>
          <label className="field__label" htmlFor={ids[player]}>
            {t.nameLabel(player + 1)}
          </label>
          <input
            id={ids[player]}
            type="text"
            value={values[player]}
            maxLength={PLAYER_NAME_MAX_LENGTH}
            placeholder={t.defaultName(player + 1)}
            autoComplete="off"
            aria-invalid={problems[player] ? true : undefined}
            aria-describedby={problemIds[player]}
            onChange={(e) =>
              setValues((current) =>
                player === 0 ? [e.target.value, current[1]] : [current[0], e.target.value],
              )
            }
          />
          <span className="muted small">{player === 0 ? t.nameHintBottom : t.nameHintTop}</span>
          <NameProblem id={problemIds[player]} message={problems[player]} />
        </div>
      ))}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={props.onCancel}>
          {m.common.cancel}
        </button>
        <button type="submit" className="button">
          {m.common.save}
        </button>
      </div>
    </form>
  );
}
