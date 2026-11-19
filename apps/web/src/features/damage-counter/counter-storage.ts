import {
  INITIAL_STATE,
  PLAYER_NAME_MAX_LENGTH,
  clampDamage,
  normalizePlayerName,
  type CounterState,
} from './counter-state';

/**
 * Persistência local do contador de dano: `localStorage`, separado dos decks
 * (que ficam no IndexedDB). Chave versionada; se o formato mudar, uma chave
 * nova é criada e os dados antigos são lidos e convertidos aqui.
 */
export const COUNTER_STORAGE_KEY = 'ga-damage-counter-v1';

/** O que o contador precisa do armazenamento (o `localStorage` ou um dublê nos testes). */
export type CounterStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface StoredCounterV1 {
  readonly version: 1;
  readonly damage: readonly [number, number];
  readonly names: readonly [string, string];
}

function defaultStorage(): CounterStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // acesso bloqueado (modo privado, política do navegador)
  }
}

function pairOf<T>(value: unknown, read: (item: unknown) => T): readonly [T, T] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  return [read(value[0]), read(value[1])];
}

/**
 * Lê o contador salvo. Nunca lança: armazenamento indisponível, ausente ou
 * corrompido devolve o estado inicial; campos isolados inválidos são
 * corrigidos (dano fora do limite é limitado, nome inválido vira o padrão).
 */
export function loadCounter(storage: CounterStorage | null = defaultStorage()): CounterState {
  if (!storage) return INITIAL_STATE;
  let raw: string | null;
  try {
    raw = storage.getItem(COUNTER_STORAGE_KEY);
  } catch {
    return INITIAL_STATE;
  }
  if (!raw) return INITIAL_STATE;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return INITIAL_STATE;
  }
  if (typeof data !== 'object' || data === null || (data as { version?: unknown }).version !== 1) {
    return INITIAL_STATE;
  }
  const record = data as Record<string, unknown>;
  const damage = pairOf(record['damage'], (v) => (typeof v === 'number' ? clampDamage(v) : 0));
  const names = pairOf(record['names'], (v) =>
    typeof v === 'string' ? normalizePlayerName(v.slice(0, PLAYER_NAME_MAX_LENGTH * 4)) : '',
  );
  return { damage: damage ?? INITIAL_STATE.damage, names: names ?? INITIAL_STATE.names };
}

/** Grava o contador. Falha (cota, modo privado) é ignorada: o contador segue funcionando. */
export function saveCounter(
  state: CounterState,
  storage: CounterStorage | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  const data: StoredCounterV1 = { version: 1, damage: state.damage, names: state.names };
  try {
    storage.setItem(COUNTER_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
