/**
 * Desfazer/refazer genérico para os editores (deck, wantlist). Guarda só os
 * campos editáveis escolhidos (`keys`): o resto do registro (revisão, datas,
 * versões salvas, favorito…) acompanha o estado atual, para que desfazer uma
 * troca de carta não apague, por exemplo, uma versão salva depois dela. O
 * histórico vive só na memória da aba e recomeça ao abrir o registro.
 */

export interface EditHistory<C> {
  /** Estados anteriores, do mais antigo para o mais recente. */
  readonly past: readonly C[];
  /** Estados desfeitos, do mais recente para o mais antigo (o próximo a refazer é o último). */
  readonly future: readonly C[];
}

export const EMPTY_HISTORY: EditHistory<never> = { past: [], future: [] };

/** Passos guardados; os mais antigos são descartados. */
export const HISTORY_LIMIT = 100;

export interface HistoryOps<T, C> {
  contentOf(value: T): C;
  /** As operações do domínio devolvem objetos novos só no que muda: basta comparar referências. */
  contentChanged(before: T, after: T): boolean;
  /** Registra uma edição. Sem mudança de conteúdo, o histórico fica igual. */
  record(history: EditHistory<C>, before: T, after: T, limit?: number): EditHistory<C>;
  /** Volta um passo; `null` quando não há o que desfazer. */
  undo(history: EditHistory<C>, current: T): { history: EditHistory<C>; value: T } | null;
  /** Refaz o último passo desfeito; `null` quando não há o que refazer. */
  redo(history: EditHistory<C>, current: T): { history: EditHistory<C>; value: T } | null;
}

export function createHistoryOps<T, K extends keyof T>(
  keys: readonly K[],
): HistoryOps<T, Pick<T, K>> {
  type C = Pick<T, K>;
  const contentOf = (value: T): C => {
    const content = {} as C;
    for (const key of keys) content[key] = value[key];
    return content;
  };
  const contentChanged = (before: T, after: T) => keys.some((key) => before[key] !== after[key]);
  return {
    contentOf,
    contentChanged,
    record(history, before, after, limit = HISTORY_LIMIT) {
      if (!contentChanged(before, after)) return history;
      const past = [...history.past, contentOf(before)];
      return { past: past.length > limit ? past.slice(past.length - limit) : past, future: [] };
    },
    undo(history, current) {
      const previous = history.past.at(-1);
      if (!previous) return null;
      return {
        history: {
          past: history.past.slice(0, -1),
          future: [...history.future, contentOf(current)],
        },
        value: { ...current, ...previous },
      };
    },
    redo(history, current) {
      const next = history.future.at(-1);
      if (!next) return null;
      return {
        history: {
          past: [...history.past, contentOf(current)],
          future: history.future.slice(0, -1),
        },
        value: { ...current, ...next },
      };
    },
  };
}
