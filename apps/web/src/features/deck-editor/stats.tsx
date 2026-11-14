import { useMemo, useState } from 'react';
import { ZONES, countZone, zoneStats, type Deck, type ZoneId } from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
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
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const decimal = (n: number) => n.toFixed(1).replace('.', ',');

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
  return (
    <section className="stats-block">
      <h4 className="stats-block__title">{title}</h4>
      {rows.length === 0 ? (
        <p className="muted small">Nenhuma carta.</p>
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
                      width: `${(row.count / max) * 100}%`,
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

export function StatsPanel({ deck }: { readonly deck: Deck }) {
  const { data } = useCatalogContext();
  const zones = displayZones(deck.format).filter((z) => deck.zones[z].length > 0);
  const [chosen, setChosen] = useState<ZoneId>('main');
  const zone = zones.includes(chosen) ? chosen : (zones[0] ?? 'main');
  const entries = deck.zones[zone];
  const stats = useMemo(
    () => (data ? zoneStats(entries, (id) => data.byId.get(id)) : null),
    [entries, data],
  );
  const zoneLabel = ZONES[zone].label;
  const mainStats = useMemo(
    () => (data ? zoneStats(deck.zones.main, (id) => data.byId.get(id)) : null),
    [deck.zones.main, data],
  );

  const summary =
    mainStats && mainStats.total > 0
      ? [
          `Main Deck: ${plural(mainStats.total, 'carta', 'cartas')}`,
          mainStats.averageCost !== null ? `custo médio ${decimal(mainStats.averageCost)}` : null,
          mainStats.floatingMemory.total > 0
            ? `${mainStats.floatingMemory.total} Floating Memory`
            : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null;

  return (
    <details className="deck-stats">
      <summary className="deck-stats__summary">
        <span className="deck-stats__title">Estatísticas</span>
        {summary && <span className="muted small">{summary}</span>}
      </summary>

      <div className="deck-stats__zones small" aria-label="Cartas por zona">
        {displayZones(deck.format).map((z) => (
          <span key={z}>
            {ZONES[z].label} <strong>{countZone(deck, z)}</strong>
          </span>
        ))}
      </div>

      {zones.length === 0 ? (
        <p className="muted small">O deck está vazio.</p>
      ) : !data || !stats ? (
        <p className="muted small">As estatísticas precisam do catálogo de cartas carregado.</p>
      ) : (
        <>
          <div className="deck-stats__toolbar">
            <span className="field__label" id="stats-zone-label">
              Zona analisada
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
            Todos os números abaixo são só do <strong>{zoneLabel}</strong>:{' '}
            {plural(stats.total, 'cópia', 'cópias')} de{' '}
            {plural(stats.distinct, 'carta diferente', 'cartas diferentes')}. Uma carta com vários
            tipos ou elementos conta em cada um.
            {zone === 'maybeboard' && ' O Maybeboard não conta na validação.'}
            {stats.unknown > 0 &&
              ` ${plural(stats.unknown, 'cópia está', 'cópias estão')} fora do catálogo e não ${stats.unknown === 1 ? 'entra' : 'entram'} nas distribuições.`}
          </p>
          <StatsBody stats={stats} />
        </>
      )}
    </details>
  );
}

function StatsBody({ stats }: { readonly stats: ReturnType<typeof zoneStats> }) {
  const { data } = useCatalogContext();
  if (!data) return null;
  const known = stats.total - stats.unknown;
  const curveMax = Math.max(1, ...stats.costCurve.map((b) => b.count));
  const costTitle =
    stats.costKind === 'memory'
      ? 'Curva de custo (memória)'
      : stats.costKind === 'reserve'
        ? 'Curva de custo (reserva)'
        : 'Curva de custo';
  const withCost = stats.costCurve.reduce((s, b) => s + b.count, 0);
  const rarityLabel = (value: string) =>
    data.facets.rarities.find((r) => String(r.value) === value)?.label ?? `Raridade ${value}`;

  return (
    <div className="deck-stats__grid">
      <section className="stats-block">
        <h4 className="stats-block__title">{costTitle}</h4>
        {withCost === 0 ? (
          <p className="muted small">Nenhuma carta com custo.</p>
        ) : (
          <>
            <ol className="stats-curve" aria-label="Cópias por custo">
              {stats.costCurve.map((b) => (
                <li key={b.label} title={`Custo ${b.label}: ${b.count}`}>
                  <span className="visually-hidden">
                    Custo {b.label}: {plural(b.count, 'cópia', 'cópias')}
                  </span>
                  <span className="stats-curve__value" aria-hidden="true">
                    {b.count > 0 ? b.count : ''}
                  </span>
                  <span className="stats-curve__track" aria-hidden="true">
                    <span
                      className="stats-curve__bar"
                      style={{ height: `${(b.count / curveMax) * 100}%` }}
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
              {stats.averageCost !== null && `Custo médio ${decimal(stats.averageCost)}. `}
              {withCost < known &&
                `${plural(known - withCost, 'cópia sem custo fica', 'cópias sem custo ficam')} fora da curva.`}
              {stats.costKind === 'mixed' && ' Mistura custos de memória e de reserva.'}
            </p>
          </>
        )}
      </section>

      <section className="stats-block">
        <h4 className="stats-block__title">Floating Memory</h4>
        <p className="stats-hero">
          <strong>{stats.floatingMemory.total}</strong>
          <span className="muted"> {percent(stats.floatingMemory.total, known)} das cópias</span>
        </p>
        <p className="muted small stats-block__note">
          Cartas com a palavra-chave no próprio texto.
          {stats.floatingMemory.conditional > 0 &&
            ` ${stats.floatingMemory.conditional} dependem de condição ([Class Bonus], [Level N+]…), que o app não avalia.`}
        </p>
      </section>

      <BarList
        title="Elementos"
        whole={known}
        rows={stats.elements.map((e) => ({
          key: e.value,
          label: formatList([e.value], data.facets.elements),
          count: e.count,
          color: elementColor(e.value),
        }))}
      />
      <BarList
        title="Tipos"
        whole={known}
        rows={stats.types.map((t) => ({
          key: t.value,
          label: formatList([t.value], data.facets.types),
          count: t.count,
        }))}
      />
      <BarList
        title="Raridade"
        whole={known}
        note="Pela edição escolhida de cada carta (ou a padrão)."
        rows={stats.rarities.map((r) => ({
          key: r.value,
          label: rarityLabel(r.value),
          count: r.count,
        }))}
      />
      <BarList
        title="Cópias por carta"
        whole={stats.distinct}
        note="Quantas cartas diferentes têm cada número de cópias; % das cartas diferentes."
        rows={stats.copies.map((c) => ({
          key: String(c.copies),
          label: plural(c.copies, 'cópia', 'cópias'),
          count: c.cards,
        }))}
      />
    </div>
  );
}
