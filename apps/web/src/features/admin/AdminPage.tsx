import {
  USAGE_DEVICES,
  USAGE_FEATURES,
  USAGE_LOCALES,
  USAGE_MODES,
  USAGE_PAGES,
  USAGE_THEMES,
  dailySeries,
  dayRange,
  sum,
  totalsByDim,
  type CountByKey,
} from '@ga-deckbuilder/core';
import { useMemo, useState } from 'react';
import { useAccount } from '../../account/account';
import { useI18n } from '../../i18n/store';
import { appRelease } from '../../version';
import { BarList, TrendChart, type BarItem } from './admin-charts';
import { useAdminDashboard, type SiteHealth } from './admin-data';

const RANGES = [7, 30, 90] as const;
/** Dados do servidor mais velhos que isto (horas) são marcados como atrasados. */
const STALE_HOURS = 48;

/** Itens de barra: todas as chaves conhecidas (mesmo com 0) e as que o banco trouxer a mais. */
function barItems(
  known: readonly string[],
  totals: readonly CountByKey[],
  labels: Readonly<Record<string, string>>,
): BarItem[] {
  const byKey = new Map(totals.map((row) => [row.key, row.count]));
  const keys = [...known, ...totals.map((row) => row.key).filter((key) => !known.includes(key))];
  return keys
    .map((key) => ({ key, label: labels[key] ?? key, count: byKey.get(key) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function Kpi({
  label,
  value,
  hint,
}: {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
}) {
  return (
    <div className="admin-kpi">
      <dt className="admin-kpi__label">{label}</dt>
      <dd className="admin-kpi__value">{value}</dd>
      {hint && <dd className="admin-kpi__hint">{hint}</dd>}
    </div>
  );
}

/** Largura no painel: `main` = 2/3 da linha, `full` = linha inteira, `third` = 1/3 (padrão). */
type CardSpan = 'third' | 'main' | 'full';

function Card({
  title,
  children,
  span = 'third',
}: {
  readonly title: string;
  readonly children: React.ReactNode;
  readonly span?: CardSpan;
}) {
  return (
    <section className={`admin-card admin-card--${span}`}>
      <h3 className="admin-card__title">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Painel de administração (`#/admin`): só números agregados, só leitura (docs/ADMIN.md). Quem
 * decide se uma conta vê os dados é o banco (`admin_dashboard`, lista `admins`); esta tela
 * apenas pede e mostra. Não há link para ela no app.
 */
export function AdminPage() {
  const account = useAccount();
  const { m, number, dateTime } = useI18n();
  const t = m.admin;
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [reload, setReload] = useState(0);
  const state = useAdminDashboard(account.status === 'signed-in', days, reload);

  const view = useMemo(() => {
    if (state.phase !== 'ready') return null;
    const { data } = state;
    const today = (data.generatedAt || new Date().toISOString()).slice(0, 10);
    const first = new Date(Date.parse(`${today}T00:00:00Z`) - (data.days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const range = dayRange(first, today);
    const visitors = dailySeries(data.usage, 'visitor', range);
    const views = dailySeries(data.usage, 'page_view', range);
    const errors = dailySeries(data.usage, 'client_error', range);
    const newAccounts = range.map(
      (day) => data.accounts.newPerDay.find((row) => row.day === day)?.count ?? 0,
    );
    return {
      data,
      range,
      visitors,
      views,
      errors,
      newAccounts,
      features: totalsByDim(data.usage, 'feature'),
      pages: totalsByDim(data.usage, 'page_view'),
      errorPages: totalsByDim(data.usage, 'client_error'),
      devices: totalsByDim(data.usage, 'ctx_device'),
      themes: totalsByDim(data.usage, 'ctx_theme'),
      locales: totalsByDim(data.usage, 'ctx_locale'),
      modes: totalsByDim(data.usage, 'ctx_mode'),
      versions: totalsByDim(data.usage, 'ctx_version').slice(0, 6),
    };
  }, [state]);

  const ageOf = (iso: string, now: number): string => {
    const hours = Math.max(0, Math.round((now - Date.parse(iso)) / 3_600_000));
    return t.ago(hours);
  };
  const stale = (iso: string, now: number) => (now - Date.parse(iso)) / 3_600_000 > STALE_HOURS;

  const health = (h: SiteHealth, now: number) => (
    <dl className="admin-health">
      <div>
        <dt>{t.healthRelease}</dt>
        <dd>{appRelease()}</dd>
      </div>
      <div>
        <dt>{t.healthCatalog}</dt>
        <dd
          className={
            h.catalog && stale(h.catalog.generatedAt, now) ? 'admin-health__stale' : undefined
          }
        >
          {h.catalog
            ? `${ageOf(h.catalog.generatedAt, now)} · ${t.cards(number(h.catalog.cardCount))}`
            : t.healthUnavailable}
        </dd>
      </div>
      <div>
        <dt>{t.healthPrices}</dt>
        <dd
          className={
            h.prices && stale(h.prices.generatedAt, now) ? 'admin-health__stale' : undefined
          }
        >
          {h.prices ? ageOf(h.prices.generatedAt, now) : t.healthUnavailable}
        </dd>
      </div>
    </dl>
  );

  let body: React.ReactNode;
  if (account.status === 'disabled') body = <p className="alert">{t.noAccounts}</p>;
  else if (
    account.status === 'loading' ||
    state.phase === 'loading' ||
    (state.phase === 'idle' && account.status === 'signed-in')
  ) {
    body = (
      <p className="muted" role="status">
        {m.common.loading}
      </p>
    );
  } else if (account.status === 'signed-out') body = <p className="alert">{t.signIn}</p>;
  else if (state.phase === 'forbidden')
    body = (
      <p className="alert alert--error" role="alert">
        {t.forbidden}
      </p>
    );
  else if (state.phase === 'error') {
    body = (
      <div className="alert alert--error" role="alert">
        <p>{t.error}</p>
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setReload((n) => n + 1)}
        >
          {m.common.retry}
        </button>
      </div>
    );
  } else if (view && state.phase === 'ready') {
    const { data } = view;
    const now = state.loadedAt;
    const visitorsToday = view.visitors[view.visitors.length - 1] ?? 0;
    const errorsTotal = sum(view.errors);
    body = (
      <>
        <dl className="admin-kpis">
          <Kpi label={t.kpiVisitorsToday} value={number(visitorsToday)} />
          <Kpi
            label={t.kpiVisitors(data.days)}
            value={number(sum(view.visitors))}
            hint={t.kpiVisitorsHint}
          />
          <Kpi label={t.kpiViews(data.days)} value={number(sum(view.views))} />
          <Kpi
            label={t.kpiAccounts}
            value={number(data.accounts.total)}
            hint={t.kpiActive(number(data.accounts.active30))}
          />
          <Kpi
            label={t.kpiFeedback}
            value={number(data.feedback.open)}
            hint={t.kpiFeedbackHint(number(data.feedback.last7))}
          />
          <Kpi label={t.kpiErrors(data.days)} value={number(errorsTotal)} />
        </dl>

        <div className="admin-grid">
          <Card title={t.secTraffic} span="main">
            <TrendChart
              label={t.secTraffic}
              days={view.range}
              series={[
                { label: t.serVisitors, values: view.visitors },
                { label: t.serViews, values: view.views, dashed: true },
              ]}
            />
            <p className="muted small">{t.utcNote}</p>
          </Card>

          <Card title={t.secFeatures}>
            <BarList items={barItems(USAGE_FEATURES, view.features, t.features)} empty={t.empty} />
          </Card>
          <Card title={t.secScreens}>
            <BarList items={barItems(USAGE_PAGES, view.pages, t.pages)} empty={t.empty} />
          </Card>

          <Card title={t.secAccounts}>
            <dl className="admin-kpis admin-kpis--compact">
              <Kpi label={t.accTotal} value={number(data.accounts.total)} />
              <Kpi label={t.accActive7} value={number(data.accounts.active7)} />
              <Kpi label={t.accActive30} value={number(data.accounts.active30)} />
              <Kpi label={t.accWithData} value={number(data.records.accountsWithRecords)} />
              <Kpi label={t.accLinks} value={number(data.sharedLinks.total)} />
            </dl>
            <TrendChart
              label={t.serNewAccounts}
              height={110}
              days={view.range}
              series={[{ label: t.serNewAccounts, values: view.newAccounts }]}
            />
          </Card>
          <Card title={t.secHealth}>
            {health(state.health, now)}
            <h4>{t.errorsTitle}</h4>
            <TrendChart
              label={t.serErrors}
              height={110}
              days={view.range}
              series={[{ label: t.serErrors, values: view.errors }]}
            />
            <BarList
              items={barItems([], view.errorPages, { ...t.pages, other: t.otherScreen })}
              empty={t.noErrors}
            />
          </Card>

          <Card title={t.secAudience} span="full">
            <p className="muted small">{t.audienceNote}</p>
            <div className="admin-audience">
              <div>
                <h4>{t.audDevice}</h4>
                <BarList items={barItems(USAGE_DEVICES, view.devices, t.devices)} empty={t.empty} />
              </div>
              <div>
                <h4>{t.audTheme}</h4>
                <BarList items={barItems(USAGE_THEMES, view.themes, t.themes)} empty={t.empty} />
              </div>
              <div>
                <h4>{t.audLocale}</h4>
                <BarList items={barItems(USAGE_LOCALES, view.locales, t.locales)} empty={t.empty} />
              </div>
              <div>
                <h4>{t.audMode}</h4>
                <BarList items={barItems(USAGE_MODES, view.modes, t.modes)} empty={t.empty} />
              </div>
              <div>
                <h4>{t.audVersion}</h4>
                <BarList
                  items={view.versions.map((v) => ({ ...v, label: v.key }))}
                  empty={t.empty}
                />
              </div>
            </div>
          </Card>

          <Card title={t.secProviders}>
            <BarList
              items={data.accounts.providers.map((row) => ({
                key: row.key,
                label: t.providers[row.key as keyof typeof t.providers] ?? row.key,
                count: row.count,
              }))}
              empty={t.empty}
            />
          </Card>
          <Card title={t.secRecords}>
            <p className="muted small">{t.recordsNote}</p>
            <BarList
              items={data.records.byKind.map((row) => ({
                key: row.key,
                label: t.recordKinds[row.key as keyof typeof t.recordKinds] ?? row.key,
                count: row.count,
              }))}
              empty={t.empty}
            />
          </Card>

          <Card title={t.secFeedback}>
            <p className="small">{t.feedbackWhere}</p>
            <BarList
              items={data.feedback.byKind.map((row) => ({
                key: row.key,
                label: t.feedbackKinds[row.key as keyof typeof t.feedbackKinds] ?? row.key,
                count: row.count,
              }))}
              empty={t.empty}
            />
            <p className="muted small">{t.feedbackNote}</p>
          </Card>
        </div>

        <p className="muted small">{t.updated(dateTime(state.loadedAt))}</p>
      </>
    );
  }

  return (
    <div className="admin">
      <header className="admin__head">
        <div>
          <h2 className="page-title">{t.title}</h2>
          <p className="muted">{t.intro}</p>
        </div>
        {state.phase === 'ready' && (
          <div className="admin__controls">
            <label className="field field--inline">
              <span className="field__label">{t.range}</span>
              <select
                className="select"
                value={days}
                onChange={(event) => setDays(Number(event.target.value) as (typeof RANGES)[number])}
              >
                {RANGES.map((n) => (
                  <option key={n} value={n}>
                    {t.rangeOption(n)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setReload((n) => n + 1)}
            >
              {t.refresh}
            </button>
          </div>
        )}
      </header>
      {body}
    </div>
  );
}
