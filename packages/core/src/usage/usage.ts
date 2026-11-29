/**
 * Uso agregado do site (docs/ADMIN.md): quais eventos existem e como um lote enviado pelo
 * navegador é validado. Puro, usado igual pelo site (que só emite eventos conhecidos) e pelo
 * servidor (que valida de novo: a validação que vale).
 *
 * Princípios de privacidade, que este módulo faz cumprir:
 * - só EVENTOS FECHADOS: nome e dimensão vêm de listas (ou de um formato fixo, como a versão);
 *   nenhum texto livre, id de deck, busca ou nome chega ao servidor;
 * - o servidor só guarda CONTAGENS por dia (evento + dimensão), nunca um evento por pessoa;
 * - o navegador respeita "Do Not Track" e "Global Privacy Control" (`respectsPrivacySignals`).
 */

/** Limite do corpo da requisição (bytes): um lote de 20 eventos curtos tem ~700 bytes. */
export const USAGE_BODY_MAX_BYTES = 2048;
/** Eventos por requisição; o excedente é descartado. */
export const USAGE_MAX_EVENTS_PER_REQUEST = 20;

/** Telas (nome da rota do app, sem identificadores) contadas em `page_view`. */
export const USAGE_PAGES = [
  'home',
  'decks',
  'deck',
  'catalog',
  'import',
  'wantlists',
  'wantlist',
  'share',
  'counter',
  'print',
  'tierlists',
  'tierlist',
  'tierlist-share',
  'tournaments',
  'tournament',
] as const;
export type UsagePage = (typeof USAGE_PAGES)[number];

/** Ações-chave contadas em `feature` (uma contagem por ação concluída). */
export const USAGE_FEATURES = [
  'deck-create',
  'deck-import',
  'export-image',
  'export-omnidex',
  'export-link',
  'export-code',
  'sample-hand',
  'short-link-create',
] as const;
export type UsageFeature = (typeof USAGE_FEATURES)[number];

export const USAGE_DEVICES = ['phone', 'tablet', 'desktop'] as const;
export const USAGE_THEMES = ['light', 'dark', 'midnight'] as const;
export const USAGE_LOCALES = ['en', 'pt-BR'] as const;
export const USAGE_MODES = ['browser', 'installed'] as const;

/** Versão do site (`x.y.z`). */
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;

/**
 * Eventos aceitos e o que vale como dimensão de cada um (lista fechada ou formato fixo).
 * `visitor` não está aqui de propósito: só o servidor o cria (visitantes únicos do dia).
 */
export const USAGE_EVENTS = {
  /** Uma tela aberta. */
  page_view: USAGE_PAGES,
  /** Uma ação-chave concluída. */
  feature: USAGE_FEATURES,
  /** Erro não tratado do código do site, por tela (`other` = rota desconhecida). */
  client_error: [...USAGE_PAGES, 'other'],
  /** Uma abertura do site, com o tipo de aparelho… */
  ctx_device: USAGE_DEVICES,
  /** …o tema em uso… */
  ctx_theme: USAGE_THEMES,
  /** …o idioma… */
  ctx_locale: USAGE_LOCALES,
  /** …se está instalado como app (PWA) ou no navegador… */
  ctx_mode: USAGE_MODES,
  /** …e a versão do site. */
  ctx_version: VERSION,
} as const satisfies Record<string, readonly string[] | RegExp>;

export type UsageEventName = keyof typeof USAGE_EVENTS;

export interface UsageEvent {
  readonly event: UsageEventName;
  readonly dim: string;
}

export function isUsageEventName(value: unknown): value is UsageEventName {
  return typeof value === 'string' && Object.hasOwn(USAGE_EVENTS, value);
}

/** `true` se `dim` é uma dimensão válida para o evento. */
export function isUsageDim(event: UsageEventName, dim: unknown): dim is string {
  if (typeof dim !== 'string') return false;
  const allowed: readonly string[] | RegExp = USAGE_EVENTS[event];
  return allowed instanceof RegExp ? allowed.test(dim) : allowed.includes(dim);
}

/**
 * Valida o corpo `{ events: [{ event, dim }] }`. Descarta (sem erro) o que não for um evento
 * conhecido com dimensão válida, e o que passar de `USAGE_MAX_EVENTS_PER_REQUEST`. Devolve
 * `null` se não sobrar nenhum evento ou se o corpo não tiver a forma esperada.
 */
export function parseUsageBatch(body: unknown): UsageEvent[] | null {
  if (typeof body !== 'object' || body === null) return null;
  const raw = (body as { events?: unknown }).events;
  if (!Array.isArray(raw)) return null;
  const events: UsageEvent[] = [];
  for (const item of raw.slice(0, USAGE_MAX_EVENTS_PER_REQUEST)) {
    if (typeof item !== 'object' || item === null) continue;
    const { event, dim } = item as { event?: unknown; dim?: unknown };
    if (!isUsageEventName(event) || !isUsageDim(event, dim)) continue;
    events.push({ event, dim });
  }
  return events.length > 0 ? events : null;
}

/** Sinais de privacidade do navegador/requisição que pedem para não medir. */
export interface PrivacySignals {
  /** `navigator.doNotTrack` ou o cabeçalho `DNT`. */
  readonly doNotTrack?: string | null | undefined;
  /** `navigator.globalPrivacyControl` ou o cabeçalho `Sec-GPC` (`'1'`). */
  readonly globalPrivacyControl?: boolean | string | null | undefined;
}

/** `false` quando a pessoa pediu para não ser medida (DNT ou GPC): nada é enviado nem gravado. */
export function respectsPrivacySignals(signals: PrivacySignals): boolean {
  const dnt = signals.doNotTrack;
  if (dnt === '1' || dnt === 'yes') return false;
  const gpc = signals.globalPrivacyControl;
  return !(gpc === true || gpc === '1');
}

/** Tipo de aparelho pela largura da janela (px), os mesmos cortes de celular/tablet do site. */
export function deviceFromWidth(width: number): (typeof USAGE_DEVICES)[number] {
  if (width < 600) return 'phone';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

// ---------------------------------------------------------------------------
// Painel de administração: formato da resposta de `admin_dashboard` (banco)
// ---------------------------------------------------------------------------

export interface UsageRow {
  readonly day: string;
  readonly event: string;
  readonly dim: string;
  readonly count: number;
}

export interface CountByKey {
  readonly key: string;
  readonly count: number;
}

export interface DayCount {
  readonly day: string;
  readonly count: number;
}

/** Resposta de `admin_dashboard` já conferida. Só contagens: nenhum dado de pessoa. */
export interface AdminDashboard {
  readonly generatedAt: string;
  readonly days: number;
  readonly usage: readonly UsageRow[];
  readonly accounts: {
    readonly total: number;
    readonly active7: number;
    readonly active30: number;
    readonly newPerDay: readonly DayCount[];
    readonly providers: readonly CountByKey[];
  };
  readonly records: {
    readonly byKind: readonly CountByKey[];
    readonly accountsWithRecords: number;
  };
  readonly sharedLinks: { readonly total: number };
  readonly feedback: {
    readonly byKind: readonly CountByKey[];
    readonly open: number;
    readonly last7: number;
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

function counts(value: unknown, keyField: string): CountByKey[] {
  return list(value)
    .filter(isRecord)
    .map((row) => ({ key: str(row[keyField]), count: num(row['count']) }));
}

/**
 * Confere a resposta do banco: campos ausentes ou de tipo errado viram 0/lista vazia (uma
 * migração a menos não derruba o painel). Devolve `null` se nem for um objeto.
 */
export function parseAdminDashboard(value: unknown): AdminDashboard | null {
  if (!isRecord(value)) return null;
  const accounts = isRecord(value['accounts']) ? value['accounts'] : {};
  const records = isRecord(value['records']) ? value['records'] : {};
  const links = isRecord(value['sharedLinks']) ? value['sharedLinks'] : {};
  const feedback = isRecord(value['feedback']) ? value['feedback'] : {};
  return {
    generatedAt: str(value['generatedAt']),
    days: num(value['days']),
    usage: list(value['usage'])
      .filter(isRecord)
      .map((row) => ({
        day: str(row['day']),
        event: str(row['event']),
        dim: str(row['dim']),
        count: num(row['count']),
      })),
    accounts: {
      total: num(accounts['total']),
      active7: num(accounts['active7']),
      active30: num(accounts['active30']),
      newPerDay: list(accounts['newPerDay'])
        .filter(isRecord)
        .map((row) => ({ day: str(row['day']), count: num(row['count']) })),
      providers: counts(accounts['providers'], 'provider'),
    },
    records: {
      byKind: counts(records['byKind'], 'kind'),
      accountsWithRecords: num(records['accountsWithRecords']),
    },
    sharedLinks: { total: num(links['total']) },
    feedback: {
      byKind: counts(feedback['byKind'], 'kind'),
      open: num(feedback['open']),
      last7: num(feedback['last7']),
    },
  };
}

// ---------------------------------------------------------------------------
// Agregações do painel (puras, testadas)
// ---------------------------------------------------------------------------

/** Dias `YYYY-MM-DD` (UTC) de `from` até `to`, inclusive. */
export function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** Contagem diária de um evento (soma das dimensões), com 0 nos dias sem registro. */
export function dailySeries(
  rows: readonly UsageRow[],
  event: string,
  days: readonly string[],
  dim?: string,
): number[] {
  const byDay = new Map<string, number>();
  for (const row of rows) {
    if (row.event !== event || (dim !== undefined && row.dim !== dim)) continue;
    byDay.set(row.day, (byDay.get(row.day) ?? 0) + row.count);
  }
  return days.map((day) => byDay.get(day) ?? 0);
}

/** Total do período por dimensão de um evento, do maior para o menor (empate: por nome). */
export function totalsByDim(rows: readonly UsageRow[], event: string): CountByKey[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.event === event) totals.set(row.dim, (totals.get(row.dim) ?? 0) + row.count);
  }
  return [...totals]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
