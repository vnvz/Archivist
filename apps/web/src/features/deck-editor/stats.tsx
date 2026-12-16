import { useMemo, useState } from 'react';
import { ZONES, countZone, zoneStats, type Deck, type ZoneId } from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { formatList } from '../catalog-browser/format';
import { elementColor } from '../stats/element-colors';
import { displayZones } from './zone-targeting';

/**
 * Estatísticas do deck no editor (Fase 6). Calculadas a cada alteração pelo
 * núcleo (`core/stats`), sempre para UMA zona escolhida — o painel diz qual.
 * Contam cópias; uma carta com vários tipos ou elementos conta em cada um.
 */

const percent = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toFixed(0)}%` : '—';

interface BarRow {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly color?: string;
}

/** Barras horizontais com rótulo, contagem e % sempre visíveis (cor nunca é o único código). */
function BarList({
  title,
  rows,
  whole,
  note,
}: {
  readonly title: string;
  readonly rows: readonly BarRow[];
  readonly whole: number;
  readonly note?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  const { m } = useI18n();
  return (
    <section className="stats-block">
      <h4 className="stats-block__title">{title}</h4>
      {rows.length === 0 ? (
        <p className="muted small">{m.stats.noCards}</p>
      ) : (
        <table className="stats-bars">
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row">
                  {row.color && (
                    <span
                      className="stats-swatch"
                      style={{ background: row.color }}
                      aria-hidden="true"
                    />
                  )}
                  {row.label}
                </th>
                <td className="stats-bars__bar" aria-hidden="true">
                  <span
                    style={{
                      ['--fill' as string]: `${(row.count / max) * 100}%`,
                      ...(row.color ? { background: row.color } : {}),
                    }}
                  />
                </td>
                <td className="stats-bars__value">{row.count}</td>
                <td className="stats-bars__pct muted">{percent(row.count, whole)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {note && <p className="muted small stats-block__note">{note}</p>}
    </section>
  );
}

/** Resumo curto (Main Deck: cartas e custo médio) para a faixa do deck; o resto fica nos detalhes. */
export function useStatsSummary(deck: Deck): string | null {
  const { data } = useCatalogContext();
  const { m, decimal } = useI18n();
  const t = m.stats;
  const mainStats = useMemo(
    () => (data ? zoneStats(deck.zones.main, (id) => data.byId.get(id)) : null),
    [deck.zones.main, data],
  );
  return mainStats && mainStats.total > 0
    ? [
        t.summaryMain(mainStats.total),
        mainStats.averageCost !== null ? t.summaryAverage(decimal(mainStats.averageCost)) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;
}

/** Detalhes das estatísticas, abertos pela faixa de resumo do deck (`DeckSummary`). */
export function StatsDetails({ deck }: { readonly deck: Deck }) {
  const { data, snapshot } = useCatalogContext();
  const ruleset = snapshot?.rulesets[deck.format] ?? null;
  const zones = displayZones(deck).filter((z) => deck.zones[z].length > 0);
  const [chosen, setChosen] = useState<ZoneId>('main');
  const zone = zones.includes(chosen) ? chosen : (zones[0] ?? 'main');
  const entries = deck.zones[zone];
  const stats = useMemo(
    () => (data ? zoneStats(entries, (id) => data.byId.get(id)) : null),
    [entries, data],
  );
  const zoneLabel = ZONES[zone].label;
  const { m } = useI18n();
  const t = m.stats;

  return (
    <div className="deck-stats-details">
      <div className="deck-stats__zones small" aria-label={t.zonesLabel}>
        {displayZones(deck, ruleset).map((z) => (
          <span key={z}>
            {ZONES[z].label} <strong>{countZone(deck, z)}</strong>
          </span>
        ))}
      </div>

      {zones.length === 0 ? (
        <p className="muted small">{t.empty}</p>
      ) : !data || !stats ? (
        <p className="muted small">{t.needsCatalog}</p>
      ) : (
        <>
          <div className="deck-stats__toolbar">
            <span className="field__label" id="stats-zone-label">
              {t.zoneAnalyzed}
            </span>
            <div className="segmented" role="radiogroup" aria-labelledby="stats-zone-label">
              {zones.map((z) => (
                <button
                  key={z}
                  type="button"
                  role="radio"
                  aria-checked={zone === z}
                  className="segmented__item"
                  onClick={() => setChosen(z)}
                >
                  {ZONES[z].label}
                </button>
              ))}
            </div>
          </div>
          <p className="muted small deck-stats__scope">
            {t.scopeLead}
            <strong>{zoneLabel}</strong>
            {t.scopeTail(stats.total, stats.distinct)}
            {zone === 'maybeboard' && t.maybeNote}
            {stats.unknown > 0 && t.unknownNote(stats.unknown)}
          </p>
          <StatsBody stats={stats} />
        </>
      )}
    </div>
  );
}

function StatsBody({ stats }: { readonly stats: ReturnType<typeof zoneStats> }) {
  const { data } = useCatalogContext();
  const { m, decimal } = useI18n();
  const t = m.stats;
  if (!data) return null;
  const known = stats.total - stats.unknown;
  const curveMax = Math.max(1, ...stats.costCurve.map((b) => b.count));
  // Graticule atrás das barras: uma linha a cada `step` cópias (no máximo quatro linhas).
  const curveStep = [1, 2, 5, 10, 20, 50, 100].find((step) => curveMax / step <= 4) ?? 100;
  const costTitle =
    stats.costKind === 'memory'
      ? t.curveMemory
      : stats.costKind === 'reserve'
        ? t.curveReserve
        : t.curve;
  const withCost = stats.costCurve.reduce((s, b) => s + b.count, 0);
  const rarityLabel = (value: string) =>
    data.facets.rarities.find((r) => String(r.value) === value)?.label ?? t.rarityFallback(value);

  return (
    <div className="deck-stats__grid">
      <section className="stats-block">
        <h4 className="stats-block__title">{costTitle}</h4>
        {withCost === 0 ? (
          <p className="muted small">{t.noCost}</p>
        ) : (
          <>
            <ol
              className="stats-curve"
              aria-label={t.curveLabel}
              style={{ ['--grid' as string]: `${(curveStep / curveMax) * 100}%` }}
            >
              {stats.costCurve.map((b) => (
                <li key={b.label} title={t.costBar(b.label, b.count)}>
                  <span className="visually-hidden">{t.costBarSr(b.label, b.count)}</span>
                  <span className="stats-curve__value" aria-hidden="true">
                    {b.count > 0 ? b.count : ''}
                  </span>
                  <span className="stats-curve__track" aria-hidden="true">
                    <span
                      className="stats-curve__bar"
                      style={{ ['--fill' as string]: `${(b.count / curveMax) * 100}%` }}
                      data-empty={b.count === 0 || undefined}
                    />
                  </span>
                  <span className="stats-curve__label muted small" aria-hidden="true">
                    {b.label}
                  </span>
                </li>
              ))}
            </ol>
            <p className="muted small stats-block__note">
              {stats.averageCost !== null && t.average(decimal(stats.averageCost))}
              {withCost < known && t.outOfCurve(known - withCost)}
              {stats.costKind === 'mixed' && t.mixed}
            </p>
          </>
        )}
      </section>

      <section className="stats-block">
        <h4 className="stats-block__title">Floating Memory</h4>
        <p className="stats-hero">
          <strong>{stats.floatingMemory.total}</strong>
          <span className="muted">{t.ofCopies(percent(stats.floatingMemory.total, known))}</span>
        </p>
        <p className="muted small stats-block__note">
          {t.fmNote}
          {stats.floatingMemory.conditional > 0 &&
            t.fmConditional(stats.floatingMemory.conditional)}
        </p>
      </section>

      <BarList
        title={t.elements}
        whole={known}
        rows={stats.elements.map((e) => ({
          key: e.value,
          label: formatList([e.value], data.facets.elements),
          count: e.count,
          color: elementColor(e.value),
        }))}
      />
      <BarList
        title={t.types}
        whole={known}
        rows={stats.types.map((t) => ({
          key: t.value,
          label: formatList([t.value], data.facets.types),
          count: t.count,
        }))}
      />
      <BarList
        title={t.rarity}
        whole={known}
        note={t.rarityNote}
        rows={stats.rarities.map((r) => ({
          key: r.value,
          label: rarityLabel(r.value),
          count: r.count,
        }))}
      />
      <BarList
        title={t.copiesPerCard}
        whole={stats.distinct}
        note={t.copiesNote}
        rows={stats.copies.map((c) => ({
          key: String(c.copies),
          label: t.copies(c.copies),
          count: c.cards,
        }))}
      />
    </div>
  );
}
