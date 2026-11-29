import { sum } from '@ga-deckbuilder/core';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/store';

/*
 * Gráficos do painel de administração em SVG e CSS puros: sem biblioteca (CLAUDE.md §2). Cada
 * gráfico traz os mesmos números numa tabela recolhida, para leitor de tela e para conferir
 * valores exatos, e distingue as séries por traço (cheio × tracejado), não só por cor.
 */

/** Maior valor "redondo" (1, 2, 5 × 10ⁿ) que cobre `value`. */
export function niceMax(value: number): number {
  if (value <= 1) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const n = value / magnitude;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * magnitude;
}

export interface TrendSeries {
  readonly label: string;
  readonly values: readonly number[];
  /** Traço tracejado: diferencia a segunda série sem depender de cor. */
  readonly dashed?: boolean;
}

const PAD = { left: 40, right: 10, top: 10, bottom: 24 };

/**
 * Largura real do elemento, para o SVG desenhar em escala 1:1: com `viewBox` fixo o gráfico
 * crescia em altura junto com a largura do cartão e empurrava o resto do painel para baixo.
 */
function useWidth<T extends Element>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(Math.max(200, Math.round(element.clientWidth)));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function TrendChart({
  days,
  series,
  label,
  height = 180,
}: {
  /** Dias `YYYY-MM-DD` (UTC), um por valor. */
  readonly days: readonly string[];
  readonly series: readonly TrendSeries[];
  /** Nome do gráfico (leitor de tela). */
  readonly label: string;
  /** Altura do gráfico em px; a largura acompanha o cartão. */
  readonly height?: number;
}) {
  const { locale, number, m } = useI18n();
  const t = m.admin;
  const tableId = useId();
  const [frame, W] = useWidth<HTMLDivElement>(640);
  const H = height;
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (days.length <= 1 ? innerW / 2 : (i * innerW) / (days.length - 1));
  const y = (v: number) => PAD.top + innerH * (1 - v / max);
  const dayFormat = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const dayLabel = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));
  const ticks = [0, max / 2, max].filter(
    (v, i, all) => Number.isInteger(v) && all.indexOf(v) === i,
  );
  const xLabels =
    days.length <= 2
      ? days.map((_, i) => i)
      : [0, Math.floor((days.length - 1) / 2), days.length - 1];
  const markers = days.length <= 31;

  return (
    <figure className="admin-chart">
      <div ref={frame}>
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={label}
          className="admin-chart__svg"
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                className="admin-chart__grid"
                x1={PAD.left}
                x2={W - PAD.right}
                y1={y(tick)}
                y2={y(tick)}
              />
              <text
                className="admin-chart__tick"
                x={PAD.left - 6}
                y={y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {number(tick)}
              </text>
            </g>
          ))}
          {xLabels.map((i) => (
            <text
              key={i}
              className="admin-chart__tick"
              x={x(i)}
              y={H - 6}
              textAnchor={
                i === 0 && days.length > 2
                  ? 'start'
                  : i === days.length - 1 && days.length > 2
                    ? 'end'
                    : 'middle'
              }
            >
              {days[i] ? dayLabel(days[i]!) : ''}
            </text>
          ))}
          {series.map((s, index) => {
            const points = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
            return (
              <g key={s.label}>
                {index === 0 && s.values.length > 1 && (
                  <polygon
                    className="admin-chart__area"
                    points={`${x(0).toFixed(1)},${y(0)} ${points.join(' ')} ${x(s.values.length - 1).toFixed(1)},${y(0)}`}
                  />
                )}
                <polyline
                  className={
                    s.dashed ? 'admin-chart__line admin-chart__line--dashed' : 'admin-chart__line'
                  }
                  points={points.join(' ')}
                />
                {markers &&
                  s.values.map((v, i) => (
                    <circle
                      key={i}
                      className={
                        s.dashed ? 'admin-chart__dot admin-chart__dot--muted' : 'admin-chart__dot'
                      }
                      cx={x(i)}
                      cy={y(v)}
                      r={2.5}
                    />
                  ))}
              </g>
            );
          })}
        </svg>
      </div>
      {series.length > 1 && (
        <ul className="admin-chart__legend">
          {series.map((s) => (
            <li key={s.label}>
              <svg width="26" height="8" aria-hidden="true">
                <line
                  x1="0"
                  x2="26"
                  y1="4"
                  y2="4"
                  className={
                    s.dashed ? 'admin-chart__line admin-chart__line--dashed' : 'admin-chart__line'
                  }
                />
              </svg>
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <details className="admin-chart__data">
        <summary>{t.showData}</summary>
        <table id={tableId}>
          <caption className="visually-hidden">{label}</caption>
          <thead>
            <tr>
              <th scope="col">{t.day}</th>
              {series.map((s) => (
                <th key={s.label} scope="col">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day, i) => (
              <tr key={day}>
                <th scope="row">{dayLabel(day)}</th>
                {series.map((s) => (
                  <td key={s.label}>{number(s.values[i] ?? 0)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

export interface BarItem {
  readonly key: string;
  readonly label: string;
  readonly count: number;
}

/** Lista de barras horizontais: rótulo, barra proporcional ao maior e "valor · %". */
export function BarList({
  items,
  empty,
}: {
  readonly items: readonly BarItem[];
  readonly empty: string;
}) {
  const { number, m } = useI18n();
  const t = m.admin;
  if (items.length === 0 || sum(items.map((item) => item.count)) === 0) {
    return <p className="muted small">{empty}</p>;
  }
  const total = sum(items.map((item) => item.count));
  const max = Math.max(1, ...items.map((item) => item.count));
  // Itens sem uso viram uma linha de texto: listas longas (telas, funções) cabem sem rolar.
  const used = items.filter((item) => item.count > 0);
  const unused = items.filter((item) => item.count === 0);
  return (
    <>
      <ul className="admin-bars">
        {used.map((item) => (
          <li key={item.key} className="admin-bars__row">
            <span className="admin-bars__label">{item.label}</span>
            <span className="admin-bars__track" aria-hidden="true">
              <span
                className="admin-bars__fill"
                style={{ width: `${(item.count / max) * 100}%` }}
              />
            </span>
            <span className="admin-bars__value">
              {number(item.count)} · {Math.round((item.count / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
      {unused.length > 0 && (
        <p className="admin-bars__unused">
          {t.unused(unused.map((item) => item.label).join(', '))}
        </p>
      )}
    </>
  );
}
