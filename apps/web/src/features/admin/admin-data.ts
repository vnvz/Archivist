import { parseAdminDashboard, type AdminDashboard } from '@ga-deckbuilder/core';
import { useEffect, useState } from 'react';
import { accountClient } from '../../account/account';

/** A conta não está na lista de administradores (o banco recusou: `forbidden`). */
export class AdminForbiddenError extends Error {
  override readonly name = 'AdminForbiddenError';
}

/** Painel do banco (`admin_dashboard`): só contagens; recusado para quem não é admin. */
export async function fetchAdminDashboard(days: number): Promise<AdminDashboard> {
  const client = await accountClient();
  const { data, error } = await client.rpc('admin_dashboard', { p_days: days });
  if (error) {
    // 42501 = insufficient_privilege: a função levanta `forbidden` para quem não é admin.
    if (error.code === '42501' || /forbidden/i.test(error.message)) throw new AdminForbiddenError();
    throw new Error(error.message);
  }
  const parsed = parseAdminDashboard(data);
  if (!parsed) throw new Error('Unexpected response from admin_dashboard');
  return parsed;
}

/** Idade dos dados que o servidor publica (catálogo e preços). `null` = não respondeu. */
export interface SiteHealth {
  readonly catalog: { readonly generatedAt: string; readonly cardCount: number } | null;
  readonly prices: { readonly generatedAt: string } | null;
}

const SERVER = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');

async function getJson(path: string, signal: AbortSignal): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(`${SERVER}${path}`, { signal, cache: 'no-store' });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function fetchSiteHealth(signal: AbortSignal): Promise<SiteHealth> {
  const [catalog, prices] = await Promise.all([
    getJson('/api/catalog/meta', signal),
    getJson('/api/prices/meta', signal),
  ]);
  return {
    catalog:
      catalog && typeof catalog['generatedAt'] === 'string'
        ? {
            generatedAt: catalog['generatedAt'],
            cardCount: typeof catalog['cardCount'] === 'number' ? catalog['cardCount'] : 0,
          }
        : null,
    prices:
      prices && typeof prices['generatedAt'] === 'string'
        ? { generatedAt: prices['generatedAt'] }
        : null,
  };
}

export type AdminState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'loading' }
  | { readonly phase: 'forbidden' }
  | { readonly phase: 'error' }
  | {
      readonly phase: 'ready';
      readonly data: AdminDashboard;
      readonly health: SiteHealth;
      readonly loadedAt: number;
    };

/** Carrega o painel quando `enabled` (conta logada) e de novo a cada `reload` ou troca de período. */
export function useAdminDashboard(enabled: boolean, days: number, reload: number): AdminState {
  const [state, setState] = useState<AdminState>({ phase: 'idle' });
  useEffect(() => {
    if (!enabled) {
      setState({ phase: 'idle' });
      return;
    }
    const controller = new AbortController();
    setState((previous) => (previous.phase === 'ready' ? previous : { phase: 'loading' }));
    Promise.all([fetchAdminDashboard(days), fetchSiteHealth(controller.signal)])
      .then(([data, health]) => {
        if (!controller.signal.aborted)
          setState({ phase: 'ready', data, health, loadedAt: Date.now() });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ phase: error instanceof AdminForbiddenError ? 'forbidden' : 'error' });
      });
    return () => controller.abort();
  }, [enabled, days, reload]);
  return state;
}
