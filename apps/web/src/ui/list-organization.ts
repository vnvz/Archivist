import { useState } from 'react';
import { parseListOrganization, type GroupBy, type SortBy } from '@ga-deckbuilder/core';

/**
 * Agrupar e ordenar a lista do deck (spec 05, docs/ARCHITECTURE.md §5.17).
 * Preferência única deste navegador (não por deck), como o modo Editar /
 * Visualizar: vale no editor e no deck compartilhado. Leitura e gravação
 * protegidas contra falha do armazenamento.
 */

export interface ListOrganization {
  readonly groupBy: GroupBy;
  readonly sortBy: SortBy;
}

export const LIST_ORGANIZATION_KEY = 'ga-deckbuilder:list-organization';

export const DEFAULT_LIST_ORGANIZATION: ListOrganization = { groupBy: 'none', sortBy: 'default' };

type PrefStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): PrefStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Preferência salva; o padrão se não houver, se for inválida ou se o armazenamento falhar. */
export function readListOrganization(
  storage: PrefStorage | null = defaultStorage(),
): ListOrganization {
  try {
    const raw = storage?.getItem(LIST_ORGANIZATION_KEY);
    return raw ? parseListOrganization(JSON.parse(raw)) : DEFAULT_LIST_ORGANIZATION;
  } catch {
    return DEFAULT_LIST_ORGANIZATION;
  }
}

/** Guarda a escolha; sem armazenamento, vale só nesta visita. */
export function saveListOrganization(
  value: ListOrganization,
  storage: PrefStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(LIST_ORGANIZATION_KEY, JSON.stringify(value));
  } catch {
    // Armazenamento indisponível: só não lembra a escolha.
  }
}

/** Estado da organização da lista, lembrado entre visitas. */
export function useListOrganization(): [ListOrganization, (next: ListOrganization) => void] {
  const [value, setValue] = useState(() => readListOrganization());
  const change = (next: ListOrganization) => {
    setValue(next);
    saveListOrganization(next);
  };
  return [value, change];
}
