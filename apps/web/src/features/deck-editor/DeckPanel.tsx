import { useState } from 'react';
import {
  ZONES,
  addCard,
  changeQuantity,
  countZone,
  moveCard,
  removeCard,
  setNotes,
  zonesForFormat,
  type CatalogCard,
  type Deck,
  type DeckEntry,
  type ZoneId,
} from '@ga-deckbuilder/core';
import type { CatalogData } from '../../catalog/CatalogContext';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';

interface DeckPanelProps {
  readonly deck: Deck;
  readonly data: CatalogData | null;
  readonly target: ZoneId;
  readonly onTargetChange: (zone: ZoneId) => void;
  readonly apply: (operation: (deck: Deck) => Deck) => void;
  readonly readOnly: boolean;
}

const collator = new Intl.Collator('en', { sensitivity: 'base' });

/** Lista do deck por zona, com contagens, quantidades, movimentação e notas. */
export function DeckPanel({ deck, data, target, onTargetChange, apply, readOnly }: DeckPanelProps) {
  const zones = zonesForFormat(deck.format);
  const [selected, setSelected] = useState<CatalogCard | null>(null);
  const nameOf = (entry: DeckEntry) => data?.byId.get(entry.cardId)?.name ?? entry.nameSnapshot;

  return (
    <div className="deck-panel">
      <fieldset className="target-zone" disabled={readOnly}>
        <legend className="field__label">Adicionar cartas em</legend>
        <div className="segmented segmented--wrap" role="radiogroup" aria-label="Zona de destino">
          {zones.map((zone) => (
            <button
              key={zone}
              type="button"
              role="radio"
              aria-checked={target === zone}
              className="segmented__item"
              onClick={() => onTargetChange(zone)}
            >
              {ZONES[zone].label}
            </button>
          ))}
        </div>
      </fieldset>

      {zones.map((zone) => {
        const entries = [...deck.zones[zone]].sort((a, b) =>
          collator.compare(nameOf(a), nameOf(b)),
        );
        const titleId = `zone-${zone}`;
        return (
          <section key={zone} className="deck-zone" aria-labelledby={titleId}>
            <h3 id={titleId} className="deck-zone__title">
              {ZONES[zone].label}
              <span className="deck-zone__count">{countZone(deck, zone)}</span>
            </h3>
            {zone === 'maybeboard' && (
              <p className="muted small">Lista pessoal: não conta para a legalidade do deck.</p>
            )}
            {entries.length === 0 ? (
              <p className="muted small deck-zone__empty">Vazio</p>
            ) : (
              <ul className="deck-entries">
                {entries.map((entry) => (
                  <EntryRow
                    key={entry.cardId}
                    entry={entry}
                    zone={zone}
                    zones={zones}
                    name={nameOf(entry)}
                    card={data?.byId.get(entry.cardId) ?? null}
                    catalogLoaded={data !== null}
                    apply={apply}
                    readOnly={readOnly}
                    onOpen={setSelected}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <label className="field deck-notes">
        <span className="field__label">Notas</span>
        <textarea
          key={`${deck.id}:${deck.notes}`}
          defaultValue={deck.notes}
          rows={3}
          disabled={readOnly}
          onBlur={(e) => {
            const notes = e.target.value;
            apply((d) => setNotes(d, notes));
          }}
        />
      </label>

      {data && (
        <CardDetailDialog
          card={selected}
          data={data}
          onClose={() => setSelected(null)}
          deck={
            readOnly
              ? undefined
              : {
                  targetLabel: ZONES[target].label,
                  countInTarget: (cardId) =>
                    deck.zones[target].find((e) => e.cardId === cardId)?.quantity ?? 0,
                  onAdd: (card) =>
                    apply((d) => addCard(d, target, { cardId: card.id, name: card.name })),
                }
          }
        />
      )}
    </div>
  );
}

interface EntryRowProps {
  readonly entry: DeckEntry;
  readonly zone: ZoneId;
  readonly zones: readonly ZoneId[];
  readonly name: string;
  readonly card: CatalogCard | null;
  readonly catalogLoaded: boolean;
  readonly apply: DeckPanelProps['apply'];
  readonly readOnly: boolean;
  readonly onOpen: (card: CatalogCard) => void;
}

function EntryRow({
  entry,
  zone,
  zones,
  name,
  card,
  catalogLoaded,
  apply,
  readOnly,
  onOpen,
}: EntryRowProps) {
  const { cardId, quantity } = entry;
  const zoneLabel = ZONES[zone].label;
  const others = zones.filter((z) => z !== zone);

  return (
    <li className="deck-entry">
      <span className="deck-entry__name">
        {card ? (
          <button type="button" className="text-button" onClick={() => onOpen(card)}>
            {name}
          </button>
        ) : (
          name
        )}
        {catalogLoaded && !card && (
          <span className="badge badge--warn" title="A carta não existe no catálogo atual">
            fora do catálogo
          </span>
        )}
      </span>
      <span className="deck-entry__controls">
        <button
          type="button"
          className="qty-button"
          aria-label={`Remover uma cópia de ${name} do ${zoneLabel}`}
          disabled={readOnly}
          onClick={() => apply((d) => changeQuantity(d, zone, cardId, -1))}
        >
          −
        </button>
        <span className="deck-entry__qty" aria-label={`${quantity} cópias`}>
          {quantity}
        </span>
        <button
          type="button"
          className="qty-button"
          aria-label={`Adicionar uma cópia de ${name} ao ${zoneLabel}`}
          disabled={readOnly}
          onClick={() => apply((d) => changeQuantity(d, zone, cardId, 1))}
        >
          +
        </button>
        <select
          className="deck-entry__move"
          aria-label={`Mover ${name} do ${zoneLabel}`}
          value=""
          disabled={readOnly}
          onChange={(e) => {
            const [to, amount] = e.target.value.split(':') as [ZoneId, string];
            apply((d) => moveCard(d, zone, to, cardId, amount === 'all' ? undefined : 1));
          }}
        >
          <option value="">Mover…</option>
          {others.map((to) =>
            quantity > 1 ? (
              <optgroup key={to} label={ZONES[to].label}>
                <option value={`${to}:1`}>1 cópia → {ZONES[to].label}</option>
                <option value={`${to}:all`}>
                  Todas ({quantity}) → {ZONES[to].label}
                </option>
              </optgroup>
            ) : (
              <option key={to} value={`${to}:all`}>
                → {ZONES[to].label}
              </option>
            ),
          )}
        </select>
        <button
          type="button"
          className="icon-button icon-button--small"
          aria-label={`Remover ${name} do ${zoneLabel}`}
          title="Remover"
          disabled={readOnly}
          onClick={() => apply((d) => removeCard(d, zone, cardId))}
        >
          ×
        </button>
      </span>
    </li>
  );
}
