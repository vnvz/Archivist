import { describe, expect, it } from 'bun:test';
import {
  DAMAGE_MAX,
  HOLD_DELAY_MS,
  HOLD_INTERVAL_MS,
  HOLD_STEP,
  INITIAL_STATE,
  PLAYER_NAME_MAX_LENGTH,
  applyDelta,
  clampDamage,
  holdRepeats,
  normalizePlayerName,
  releaseDelta,
  resetMatch,
  setPlayerNames,
  undoReset,
  type CounterState,
} from '../src/features/damage-counter/counter-state';
import {
  COUNTER_STORAGE_KEY,
  loadCounter,
  saveCounter,
  type CounterStorage,
} from '../src/features/damage-counter/counter-storage';

const at = (a: number, b: number, names: [string, string] = ['', '']): CounterState => ({
  damage: [a, b],
  names,
});

describe('limites e toques', () => {
  it('clamp em 0–99, inteiro, valores inválidos viram 0', () => {
    expect(clampDamage(-3)).toBe(0);
    expect(clampDamage(150)).toBe(99);
    expect(clampDamage(12.9)).toBe(12);
    expect(clampDamage(Number.NaN)).toBe(0);
    expect(clampDamage(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('+1 e −1 só no jogador tocado', () => {
    expect(applyDelta(at(3, 7), 0, 1).damage).toEqual([4, 7]);
    expect(applyDelta(at(3, 7), 1, -1).damage).toEqual([3, 6]);
  });

  it('não passa de 0 nem de 99 (e não cria estado novo à toa)', () => {
    const zero = at(0, 5);
    expect(applyDelta(zero, 0, -1)).toBe(zero);
    expect(applyDelta(at(98, 0), 0, HOLD_STEP).damage).toEqual([DAMAGE_MAX, 0]);
    const max = at(DAMAGE_MAX, 0);
    expect(applyDelta(max, 0, 1)).toBe(max);
    expect(applyDelta(at(3, 0), 0, -HOLD_STEP).damage).toEqual([0, 0]);
  });
});

describe('segurar: repetição de ±5', () => {
  it('nenhuma repetição antes do atraso; uma no atraso; mais uma a cada intervalo', () => {
    expect(holdRepeats(0)).toBe(0);
    expect(holdRepeats(HOLD_DELAY_MS - 1)).toBe(0);
    expect(holdRepeats(HOLD_DELAY_MS)).toBe(1);
    expect(holdRepeats(HOLD_DELAY_MS + HOLD_INTERVAL_MS - 1)).toBe(1);
    expect(holdRepeats(HOLD_DELAY_MS + HOLD_INTERVAL_MS)).toBe(2);
    expect(holdRepeats(HOLD_DELAY_MS + 3 * HOLD_INTERVAL_MS)).toBe(4);
  });

  it('atraso e intervalo ajustáveis', () => {
    expect(holdRepeats(250, 100, 50)).toBe(4);
  });

  it('ao soltar: toque vale ±1; depois de repetir, nada a mais', () => {
    expect(releaseDelta(1, 0)).toBe(1);
    expect(releaseDelta(-1, 0)).toBe(-1);
    expect(releaseDelta(1, 2)).toBe(0);
  });

  it('segurar 1,3 s em "aumentar" a partir de 0 dá 15 (3 repetições de +5, sem +1)', () => {
    const repeats = holdRepeats(1300);
    let state = at(0, 0);
    for (let i = 0; i < repeats; i++) state = applyDelta(state, 0, HOLD_STEP);
    state = applyDelta(state, 0, releaseDelta(1, repeats));
    expect(state.damage).toEqual([15, 0]);
  });
});

describe('zerar e desfazer', () => {
  it('zera os dois danos, mantém os nomes e guarda o anterior', () => {
    const before = at(12, 40, ['Ana', 'Bia']);
    const { state, undo } = resetMatch(before);
    expect(state).toEqual(at(0, 0, ['Ana', 'Bia']));
    expect(undo).toBe(before);
  });

  it('desfazer restaura os danos de antes', () => {
    const before = at(12, 40, ['Ana', 'Bia']);
    const { state, undo } = resetMatch(before);
    expect(undoReset(state, undo)).toEqual(before);
  });

  it('desfazer mantém um nome editado depois de zerar', () => {
    const { state, undo } = resetMatch(at(9, 9, ['Ana', 'Bia']));
    const renamed = setPlayerNames(state, ['Carla', 'Bia']);
    expect(undoReset(renamed, undo)).toEqual(at(9, 9, ['Carla', 'Bia']));
  });
});

describe('nomes', () => {
  it('espaços colapsados, sem controles, até o limite', () => {
    expect(normalizePlayerName('  Ana \n  Maria\u0007 ')).toBe('Ana Maria');
    expect(normalizePlayerName('x'.repeat(100))).toHaveLength(PLAYER_NAME_MAX_LENGTH);
    expect(setPlayerNames(INITIAL_STATE, [' Ana ', '']).names).toEqual(['Ana', '']);
  });
});

/** `localStorage` em memória, com falhas opcionais. */
function memoryStorage(initial: Record<string, string> = {}, fail: 'get' | 'set' | null = null) {
  const data = new Map(Object.entries(initial));
  const storage: CounterStorage = {
    getItem: (key) => {
      if (fail === 'get') throw new Error('SecurityError');
      return data.get(key) ?? null;
    },
    setItem: (key, value) => {
      if (fail === 'set') throw new Error('QuotaExceededError');
      data.set(key, value);
    },
  };
  return { storage, data };
}

describe('persistência', () => {
  it('salva e carrega nomes e valores (chave versionada)', () => {
    const { storage, data } = memoryStorage();
    expect(saveCounter(at(7, 21, ['Ana', '']), storage)).toBe(true);
    expect(JSON.parse(data.get(COUNTER_STORAGE_KEY)!)).toEqual({
      version: 1,
      damage: [7, 21],
      names: ['Ana', ''],
    });
    expect(loadCounter(storage)).toEqual(at(7, 21, ['Ana', '']));
  });

  it('sem nada salvo: estado inicial', () => {
    expect(loadCounter(memoryStorage().storage)).toEqual(INITIAL_STATE);
  });

  it('armazenamento indisponível: estado inicial e gravação ignorada, sem lançar', () => {
    expect(loadCounter(null)).toEqual(INITIAL_STATE);
    expect(saveCounter(at(1, 1), null)).toBe(false);
    expect(loadCounter(memoryStorage({}, 'get').storage)).toEqual(INITIAL_STATE);
    expect(saveCounter(at(1, 1), memoryStorage({}, 'set').storage)).toBe(false);
  });

  it('dado corrompido ou de outra versão: estado inicial', () => {
    for (const raw of [
      '{nope',
      'null',
      '42',
      '[]',
      JSON.stringify({ version: 2, damage: [1, 2] }),
    ]) {
      expect(loadCounter(memoryStorage({ [COUNTER_STORAGE_KEY]: raw }).storage)).toEqual(
        INITIAL_STATE,
      );
    }
  });

  it('campos inválidos isolados são corrigidos', () => {
    const raw = JSON.stringify({ version: 1, damage: [500, 'x'], names: [42, '  Bia  '] });
    expect(loadCounter(memoryStorage({ [COUNTER_STORAGE_KEY]: raw }).storage)).toEqual(
      at(99, 0, ['', 'Bia']),
    );
    const partial = JSON.stringify({ version: 1, damage: [3] });
    expect(loadCounter(memoryStorage({ [COUNTER_STORAGE_KEY]: partial }).storage)).toEqual(
      INITIAL_STATE,
    );
  });
});
