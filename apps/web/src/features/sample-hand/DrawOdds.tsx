import { useId, useMemo, useState } from 'react';
import {
  cardsSeenByTurn,
  countZone,
  facetLabel,
  probAtLeast,
  type CardId,
  type CatalogCard,
  type Deck,
} from '@ga-deckbuilder/core';
import type { CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';

/**
 * Chances de compra (spec 01): por carta do Main Deck e para um grupo de
 * cartas relevantes marcado pelo usuário (só nesta visita). Hipergeométrica
 * exata do `core`, com o Spirit e a ordem de turno escolhidos acima.
 */

const MAX_HORIZON = 10;
const DEFAULT_HORIZON = 4;
const GROUP_K = [1, 2, 3, 4] as const;

interface Column {
  readonly key: string;
  readonly label: string;
  readonly seen: number;
}

interface Row {
  readonly cardId: CardId;
  readonly name: string;
  readonly copies: number;
  readonly card: CatalogCard | undefined;
}

export function DrawOdds({
  deck,
  data,
  openingCount,
  goesFirst,
}: {
  readonly deck: Deck;
  readonly data: CatalogData;
  readonly openingCount: number;
  readonly goesFirst: boolean;
}) {
  const { m, locale } = useI18n();
  const t = m.sampleHand;
  const [horizon, setHorizon] = useState(DEFAULT_HORIZON);
  const [sort, setSort] = useState<'copies' | 'name'>('copies');
  const [relevant, setRelevant] = useState<ReadonlySet<CardId>>(new Set());
  const ids = { horizon: useId(), caption: useId() };
  const N = countZone(deck, 'main');

  const percent = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        style: 'percent',
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    [locale],
  );

  // Mão inicial e cada turno até o horizonte; turnos sem compra nova (turno 1 de quem começa) somem.
  const columns = useMemo(() => {
    const list: Column[] = [{ key: 'opening', label: t.opening, seen: Math.min(openingCount, N) }];
    for (let turn = 1; turn <= horizon; turn++) {
      const seen = cardsSeenByTurn(openingCount, turn, {
        goesFirst,
        format: deck.format,
        deckSize: N,
      });
      if (seen !== list[list.length - 1]!.seen)
        list.push({ key: `t${turn}`, label: t.turn(turn), seen });
    }
    return list;
  }, [openingCount, horizon, goesFirst, deck.format, N, t]);

  const rows = useMemo(() => {
    const list: Row[] = deck.zones.main.map((entry) => {
      const card = data.byId.get(entry.cardId);
      return {
        cardId: entry.cardId,
        name: card?.name ?? entry.nameSnapshot,
        copies: entry.quantity,
        card,
      };
    });
    const byName = (a: Row, b: Row) => a.name.localeCompare(b.name, locale);
    return list.sort(sort === 'name' ? byName : (a, b) => b.copies - a.copies || byName(a, b));
  }, [deck.zones.main, data, sort, locale]);

  const groupRows = rows.filter((r) => relevant.has(r.cardId));
  const K = groupRows.reduce((sum, r) => sum + r.copies, 0);

  const toggle = (cardId: CardId) =>
    setRelevant((current) => {
      const next = new Set(current);
      if (next.has(cardId)) next.delete(cardId);
      else next.add(cardId);
      return next;
    });
  const addWhere = (match: (card: CatalogCard) => boolean) =>
    setRelevant((current) => {
      const next = new Set(current);
      for (const r of rows) if (r.card && match(r.card)) next.add(r.cardId);
      return next;
    });

  const sortHeader = (key: 'copies' | 'name', label: string) => (
    <th
      scope="col"
      aria-sort={sort === key ? (key === 'name' ? 'ascending' : 'descending') : 'none'}
    >
      <button type="button" className="text-button" onClick={() => setSort(key)}>
        {label}
      </button>
    </th>
  );
  const seenHeader = (column: Column) => (
    <th key={column.key} scope="col" className="draw-odds__num">
      {column.label}
      <span className="muted small draw-odds__seen">{t.seenCards(column.seen)}</span>
    </th>
  );

  return (
    <section className="draw-odds" aria-labelledby={ids.caption}>
      <div className="draw-odds__head">
        <h4 id={ids.caption} className="sample-hand__title">
          {t.odds}
        </h4>
        <div className="draw-odds__horizon">
          <label className="field__label" htmlFor={ids.horizon}>
            {t.horizon}
          </label>
          <select
            id={ids.horizon}
            value={horizon}
            onChange={(e) => setHorizon(Number(e.target.value))}
          >
            {Array.from({ length: MAX_HORIZON }, (_, i) => i + 1).map((turn) => (
              <option key={turn} value={turn}>
                {turn}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="muted small">{t.oddsLegend}</p>

      <div className="draw-odds__scroll">
        <table className="draw-odds__table small">
          <caption className="visually-hidden">{t.oddsCaption}</caption>
          <thead>
            <tr>
              <td />
              {sortHeader('name', t.card)}
              {sortHeader('copies', t.copies)}
              {columns.map(seenHeader)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.cardId} data-relevant={relevant.has(row.cardId) || undefined}>
                <td>
                  <input
                    type="checkbox"
                    checked={relevant.has(row.cardId)}
                    aria-label={t.relevant(row.name)}
                    onChange={() => toggle(row.cardId)}
                  />
                </td>
                <th scope="row">{row.name}</th>
                <td className="draw-odds__num">{row.copies}</td>
                {columns.map((column) => (
                  <td key={column.key} className="draw-odds__num">
                    {percent.format(probAtLeast(N, row.copies, column.seen, 1))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="draw-odds__group">
        <h4 className="sample-hand__title">{t.group}</h4>
        <p className="muted small">{t.groupHelp}</p>
        <GroupShortcuts
          rows={rows}
          data={data}
          onAdd={addWhere}
          onClear={() => setRelevant(new Set())}
        />
        {K === 0 ? (
          <p className="muted small">{t.groupEmpty}</p>
        ) : (
          <>
            <p className="small">
              {t.groupCount(groupRows.length, K)}: {groupRows.map((r) => r.name).join(', ')}
            </p>
            <div className="draw-odds__scroll">
              <table className="draw-odds__table small">
                <caption className="visually-hidden">{t.groupCaption}</caption>
                <thead>
                  <tr>
                    <td />
                    {columns.map(seenHeader)}
                  </tr>
                </thead>
                <tbody>
                  {GROUP_K.map((k) => (
                    <tr key={k}>
                      <th scope="row">{t.atLeast(k)}</th>
                      {columns.map((column) => (
                        <td key={column.key} className="draw-odds__num">
                          {percent.format(probAtLeast(N, K, column.seen, k))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </section>
  );
}

/** Atalhos: acrescentar ao grupo as cartas do Main com um tipo, elemento, classe ou custo até X. */
function GroupShortcuts({
  rows,
  data,
  onAdd,
  onClear,
}: {
  readonly rows: readonly Row[];
  readonly data: CatalogData;
  readonly onAdd: (match: (card: CatalogCard) => boolean) => void;
  readonly onClear: () => void;
}) {
  const t = useI18n().m.sampleHand;
  const cards = rows.flatMap((r) => (r.card ? [r.card] : []));
  const present = (pick: (card: CatalogCard) => readonly string[]) => [
    ...new Set(cards.flatMap(pick)),
  ];
  const costs = [
    ...new Set(cards.flatMap((c) => (typeof c.cost?.value === 'number' ? [c.cost.value] : []))),
  ].sort((a, b) => a - b);
  const { facets } = data;
  const shortcut = (
    label: string,
    values: readonly (readonly [string, string])[],
    match: (value: string) => (card: CatalogCard) => boolean,
  ) =>
    values.length > 0 && (
      <ShortcutSelect label={label} values={values} onPick={(value) => onAdd(match(value))} />
    );
  return (
    <div className="draw-odds__shortcuts">
      {shortcut(
        t.addByType,
        present((c) => c.types).map((v) => [v, facetLabel(facets.types, v)] as const),
        (v) => (c) => c.types.includes(v),
      )}
      {shortcut(
        t.addByElement,
        present((c) => c.elements).map((v) => [v, facetLabel(facets.elements, v)] as const),
        (v) => (c) => c.elements.includes(v),
      )}
      {shortcut(
        t.addByClass,
        present((c) => c.classes).map((v) => [v, facetLabel(facets.classes, v)] as const),
        (v) => (c) => c.classes.includes(v),
      )}
      {shortcut(
        t.addByCost,
        costs.map((v) => [String(v), String(v)] as const),
        (v) => (c) => typeof c.cost?.value === 'number' && c.cost.value <= Number(v),
      )}
      <button type="button" className="button button--secondary" onClick={onClear}>
        {t.clear}
      </button>
    </div>
  );
}

function ShortcutSelect({
  label,
  values,
  onPick,
}: {
  readonly label: string;
  readonly values: readonly (readonly [string, string])[];
  readonly onPick: (value: string) => void;
}) {
  const id = useId();
  const t = useI18n().m.sampleHand;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value=""
        onChange={(e) => {
          if (e.target.value) onPick(e.target.value);
        }}
      >
        <option value="">{t.choose}</option>
        {values.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}
