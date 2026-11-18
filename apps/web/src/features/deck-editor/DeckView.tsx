import { useState } from 'react';
import {
  ZONES,
  changeQuantity,
  compareCardsInZone,
  countZone,
  getDefaultEdition,
  moveCard,
  removeCard,
  setEdition,
  setNotes,
  type CatalogCard,
  type Deck,
  type DeckEntry,
  type ZoneId,
} from '@ga-deckbuilder/core';
import type { CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { CardImage } from '../../ui/CardImage';
import { cardFoilTier } from '../../ui/foil';
import type { DeckAddOptions } from '../catalog-browser/CatalogBrowser';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';
import { editionImageUrl } from '../catalog-browser/format';
import type { ApplyOptions } from './useDeckEditor';
import { displayZones, type ZoneTargeting } from './zone-targeting';
import type { WantAddMode } from '../wantlists/AddToWantlist';

export type DeckViewMode = 'images' | 'list';

const WANT_PICK: WantAddMode = { kind: 'pick' };

interface DeckViewProps {
  readonly deck: Deck;
  readonly data: CatalogData | null;
  readonly mode: DeckViewMode;
  readonly targeting: ZoneTargeting;
  /** Problemas de validação por carta e zona (ex.: "banida"). */
  readonly issueBadges: (cardId: string, zone: ZoneId) => readonly string[];
  readonly deckAdd: DeckAddOptions | undefined;
  readonly apply: (operation: (deck: Deck) => Deck, options?: ApplyOptions) => boolean;
  readonly readOnly: boolean;
}

/** Dados de exibição de uma entrada do deck, comuns às duas visualizações. */
interface EntryView {
  readonly entry: DeckEntry;
  readonly zone: ZoneId;
  readonly name: string;
  readonly card: CatalogCard | null;
  readonly imageUrl: string | null;
  readonly moveTargets: readonly ZoneId[];
  readonly misplaced: boolean;
  readonly issues: readonly string[];
}

/** Deck separado por zona, em imagens (padrão) ou lista compacta. */
export function DeckView({
  deck,
  data,
  mode,
  targeting,
  issueBadges,
  deckAdd,
  apply,
  readOnly,
}: DeckViewProps) {
  const [selected, setSelected] = useState<{ card: CatalogCard; zone: ZoneId } | null>(null);
  const t = useI18n().m.deckView;
  // Lida do deck atual, para o diálogo refletir a troca de edição enquanto está aberto.
  const selectedEntry = selected
    ? deck.zones[selected.zone].find((e) => e.cardId === selected.card.id)
    : undefined;

  const view = (entry: DeckEntry, zone: ZoneId): EntryView => {
    const card = data?.byId.get(entry.cardId) ?? null;
    const edition = card
      ? (card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card))
      : null;
    return {
      entry,
      zone,
      card,
      name: card?.name ?? entry.nameSnapshot,
      imageUrl: data ? editionImageUrl(data.imageBaseUrl, edition) : null,
      moveTargets: targeting.moveTargets(card, zone),
      misplaced: targeting.isMisplaced(card, zone),
      issues: issueBadges(entry.cardId, zone),
    };
  };

  return (
    <div className="deck-view">
      {displayZones(deck.format).map((zone) => {
        const entries = deck.zones[zone]
          .map((entry) => view(entry, zone))
          .sort(compareCardsInZone(zone));
        const titleId = `zone-${zone}`;
        return (
          <section key={zone} className="deck-zone" aria-labelledby={titleId}>
            <h3 id={titleId} className="deck-zone__title">
              {ZONES[zone].label}
              <span className="deck-zone__count">{countZone(deck, zone)}</span>
            </h3>
            {zone === 'maybeboard' && <p className="muted small">{t.maybeNote}</p>}
            {zone === 'tokens' && <p className="muted small">{t.tokensNote}</p>}
            {entries.length === 0 ? (
              <p className="muted small deck-zone__empty">{t.empty}</p>
            ) : mode === 'images' ? (
              <ul className="deck-tiles">
                {entries.map((e) => (
                  <ImageTile
                    key={e.entry.cardId}
                    view={e}
                    apply={apply}
                    readOnly={readOnly}
                    onOpen={(card) => setSelected({ card, zone })}
                  />
                ))}
              </ul>
            ) : (
              <ul className="deck-entries">
                {entries.map((e) => (
                  <ListRow
                    key={e.entry.cardId}
                    view={e}
                    catalogLoaded={data !== null}
                    apply={apply}
                    readOnly={readOnly}
                    onOpen={(card) => setSelected({ card, zone })}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <label className="field deck-notes">
        <span className="field__label">{t.notes}</span>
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
          card={selected?.card ?? null}
          data={data}
          onClose={() => setSelected(null)}
          deck={deckAdd}
          want={WANT_PICK}
          entry={
            selected && selectedEntry
              ? {
                  zoneLabel: ZONES[selected.zone].label,
                  editionId: selectedEntry.editionId,
                  readOnly,
                  onChoose: (editionId) =>
                    apply((d) => setEdition(d, selected.zone, selected.card.id, editionId)),
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

interface EntryProps {
  readonly view: EntryView;
  readonly apply: DeckViewProps['apply'];
  readonly readOnly: boolean;
  readonly onOpen: (card: CatalogCard) => void;
}

function EntryBadges({ view }: { readonly view: EntryView }) {
  return (
    <>
      {view.misplaced && <ZoneBadge view={view} />}
      {view.issues.map((issue) => (
        <span key={issue} className="badge badge--error">
          {issue}
        </span>
      ))}
    </>
  );
}

function ZoneBadge({ view }: { readonly view: EntryView }) {
  const t = useI18n().m.deckView;
  return (
    <span className="badge badge--warn" title={t.misplacedTitle(ZONES[view.zone].label)}>
      {t.misplaced}
    </span>
  );
}

function QuantityControls({ view, apply, readOnly }: Omit<EntryProps, 'onOpen'>) {
  const { zone, name, entry } = view;
  const zoneLabel = ZONES[zone].label;
  const { m } = useI18n();
  const t = m.deckView;
  return (
    <>
      <button
        type="button"
        className="qty-button"
        aria-label={t.removeOne(name, zoneLabel)}
        disabled={readOnly}
        onClick={() =>
          apply(
            (d) => changeQuantity(d, zone, entry.cardId, -1),
            // A última cópia some da lista: o aviso oferece desfazer.
            entry.quantity === 1 ? { notice: m.editor.removed(name, zoneLabel) } : {},
          )
        }
      >
        −
      </button>
      <span className="deck-entry__qty" aria-label={t.copies(entry.quantity)}>
        {entry.quantity}
      </span>
      <button
        type="button"
        className="qty-button"
        aria-label={t.addOne(name, zoneLabel)}
        disabled={readOnly}
        onClick={() => apply((d) => changeQuantity(d, zone, entry.cardId, 1))}
      >
        +
      </button>
    </>
  );
}

/** Mover para outra zona: só zonas que o ruleset aceita para a carta. */
function MoveSelect({ view, apply, readOnly }: Omit<EntryProps, 'onOpen'>) {
  const { zone, name, entry, moveTargets } = view;
  const t = useI18n().m.deckView;
  if (moveTargets.length === 0) return null;
  return (
    <select
      className="deck-entry__move"
      aria-label={t.move(name, ZONES[zone].label)}
      title={t.moveTitle}
      value=""
      disabled={readOnly}
      onChange={(e) => {
        const [to, amount] = e.target.value.split(':') as [ZoneId, string];
        apply((d) => moveCard(d, zone, to, entry.cardId, amount === 'all' ? undefined : 1));
      }}
    >
      <option value="">{t.movePlaceholder}</option>
      {moveTargets.map((to) =>
        entry.quantity > 1 ? (
          <optgroup key={to} label={ZONES[to].label}>
            <option value={`${to}:1`}>{t.moveOne(ZONES[to].label)}</option>
            <option value={`${to}:all`}>{t.moveAll(entry.quantity, ZONES[to].label)}</option>
          </optgroup>
        ) : (
          <option key={to} value={`${to}:all`}>
            → {ZONES[to].label}
          </option>
        ),
      )}
    </select>
  );
}

function ImageTile({ view, apply, readOnly, onOpen }: EntryProps) {
  const { card, name, imageUrl, entry } = view;
  // Brilho foil ao passar o mouse, pela raridade da edição usada no deck.
  const image = (
    <span className="foil" data-foil={card ? cardFoilTier(card, entry.editionId) : 'base'}>
      <CardImage src={imageUrl} alt={name} />
    </span>
  );
  const t = useI18n().m.deckView;
  return (
    <li className="deck-tile" data-copies={Math.min(entry.quantity, 4)}>
      <div className="deck-tile__media">
        {card ? (
          <button
            type="button"
            className="deck-tile__image"
            aria-label={t.details(name)}
            onClick={() => onOpen(card)}
          >
            {image}
          </button>
        ) : (
          <div className="deck-tile__image">{image}</div>
        )}
        <span className="deck-tile__qty" aria-hidden="true">
          {entry.quantity}
        </span>
        {/* Com mouse, aparece sobre a imagem ao passar o cursor ou focar; no toque, abaixo dela. */}
        <div className="deck-tile__controls">
          <QuantityControls view={view} apply={apply} readOnly={readOnly} />
          <MoveSelect view={view} apply={apply} readOnly={readOnly} />
        </div>
      </div>
      <EntryBadges view={view} />
    </li>
  );
}

function ListRow({
  view,
  catalogLoaded,
  apply,
  readOnly,
  onOpen,
}: EntryProps & { readonly catalogLoaded: boolean }) {
  const { card, name, zone, entry } = view;
  const { m } = useI18n();
  const t = m.deckView;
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
          <span className="badge badge--warn" title={t.notInCatalogTitle}>
            {t.notInCatalog}
          </span>
        )}
        <EntryBadges view={view} />
      </span>
      <span className="deck-entry__controls">
        <QuantityControls view={view} apply={apply} readOnly={readOnly} />
        <MoveSelect view={view} apply={apply} readOnly={readOnly} />
        <button
          type="button"
          className="icon-button icon-button--small"
          aria-label={t.remove(name, ZONES[zone].label)}
          title={t.removeTitle}
          disabled={readOnly}
          onClick={() =>
            apply((d) => removeCard(d, zone, entry.cardId), {
              notice: m.editor.removed(name, ZONES[zone].label),
            })
          }
        >
          ×
        </button>
      </span>
    </li>
  );
}
