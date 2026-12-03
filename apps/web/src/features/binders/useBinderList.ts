import { useCallback, useEffect, useState } from 'react';
import type { StoredBinderRecord } from '@ga-deckbuilder/core';
import { messages } from '../../i18n/store';
import { subscribeBinderEvents } from '../../persistence/binder-events';
import { binderRepository } from '../../services';

export interface BinderListState {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly records: readonly StoredBinderRecord[];
  readonly message: string | null;
}

const updatedAt = (record: StoredBinderRecord) =>
  record.kind === 'binder' ? record.binder.updatedAt : '';

/** Binders salvos, dos mais recentes para os mais antigos; atualiza com outras abas. */
export function useBinderList(): BinderListState & { refresh: () => void } {
  const [state, setState] = useState<BinderListState>({
    phase: 'loading',
    records: [],
    message: null,
  });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    binderRepository
      .list()
      .then((records) => {
        if (!active) return;
        const sorted = [...records].sort((a, b) => updatedAt(b).localeCompare(updatedAt(a)));
        setState({ phase: 'ready', records: sorted, message: null });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState((prev) => ({
          ...prev,
          phase: 'error',
          message: error instanceof Error ? error.message : messages().binders.loadError,
        }));
      });
    return () => {
      active = false;
    };
  }, [version]);

  useEffect(() => subscribeBinderEvents(refresh), [refresh]);

  return { ...state, refresh };
}
