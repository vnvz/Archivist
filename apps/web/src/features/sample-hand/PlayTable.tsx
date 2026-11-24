import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import {
  drawCards,
  getDefaultEdition,
  moveTableCard,
  nextTurn,
  setupTable,
  shuffledMainDeck,
  shuffleTableDeck,
  toggleRested,
  type CatalogCard,
  type Deck,
  type TableCard,
  type TableSetup,
  type TableState,
  type TableZone,
} from '@ga-deckbuilder/core';
import type { CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { CardImage } from '../../ui/CardImage';
import { Modal } from '../../ui/Modal';
import { FINE_POINTER_QUERY, useMediaQuery } from '../../ui/useMediaQuery';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';
import { ownCloseHandler } from '../../ui/dialog-events';
import { useFloatingMenu } from '../../ui/floating-menu';
import { editionImageUrl } from '../catalog-browser/format';

/**
 * Mesa de teste (docs/ARCHITECTURE.md §5.20): tela cheia com o lado do
 * jogador (field com o Spirit, memória, mão, deck, cemitério, banimento e
 * Material Deck). Movimento livre por arraste (mouse) ou pelo menu de cada
 * carta (toque e teclado); só o início e as compras seguem as regras
 * (`core/table/play-table.ts`). Nada é salvo.
 */

const DRAG_TYPE = 'application/x-ga-table-card';
const cryptoRng = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

interface Props {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly deck: Deck;
  readonly data: CatalogData;
  readonly setup: TableSetup;
}

export function PlayTable({ open, onClose, deck, data, setup }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="play-table"
      aria-labelledby={titleId}
      onClose={ownCloseHandler(onClose)}
    >
      {open && <Table deck={deck} data={data} setup={setup} titleId={titleId} onClose={onClose} />}
    </dialog>
  );
}

function Table({
  deck,
  data,
  setup,
  titleId,
  onClose,
}: Omit<Props, 'open'> & { readonly titleId: string }) {
  const { m } = useI18n();
  const t = m.playTable;
  const [state, setState] = useState<TableState>(() => setupTable(deck, setup));
  const [announcement, setAnnouncement] = useState('');
  const [viewing, setViewing] = useState<TableZone | null>(null);
  const [details, setDetails] = useState<CatalogCard | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<TableZone | null>(null);
  const finePointer = useMediaQuery(FINE_POINTER_QUERY);

  const nameOf = (card: TableCard) => data.byId.get(card.cardId)?.name ?? card.cardId;
  const zoneName = (zone: TableZone) => t.zones[zone];

  const announceDraw = (before: TableState, after: TableState) => {
    const drawn = after.zones.hand.slice(before.zones.hand.length);
    setAnnouncement(
      after.deckedOut && drawn.length === 0 ? t.deckedOut : t.drew(drawn.map(nameOf).join(', ')),
    );
  };
  const apply = (next: TableState, message?: string) => {
    setState(next);
    if (message) setAnnouncement(message);
  };
  const move = (card: TableCard, to: TableZone, position: 'top' | 'bottom' = 'top') =>
    apply(moveTableCard(state, card.uid, to, position), t.moved(nameOf(card), zoneName(to)));

  const actions: CardActions = {
    move,
    rest: (card) => apply(toggleRested(state, card.uid)),
    details: (card) => {
      const found = data.byId.get(card.cardId);
      if (found) setDetails(found);
    },
  };

  const dropProps = (zone: TableZone) =>
    finePointer
      ? {
          'data-over': over === zone && dragging ? true : undefined,
          onDragOver: (event: DragEvent) => {
            if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            if (over !== zone) setOver(zone);
          },
          onDragLeave: (event: DragEvent) => {
            const next = event.relatedTarget;
            if (next instanceof Node && event.currentTarget.contains(next)) return;
            setOver((current) => (current === zone ? null : current));
          },
          onDrop: (event: DragEvent) => {
            const uid = event.dataTransfer.getData(DRAG_TYPE);
            event.preventDefault();
            setOver(null);
            setDragging(null);
            const card = Object.values(state.zones)
              .flat()
              .find((c) => c.uid === uid);
            if (card) move(card, zone);
          },
        }
      : {};

  const dragProps = (card: TableCard) =>
    finePointer
      ? {
          draggable: true,
          onDragStart: (event: DragEvent) => {
            event.dataTransfer.setData(DRAG_TYPE, card.uid);
            event.dataTransfer.effectAllowed = 'move';
            setDragging(card.uid);
          },
          onDragEnd: () => {
            setDragging(null);
            setOver(null);
          },
        }
      : {};

  const cardView = (card: TableCard, zone: TableZone) => (
    <TableCardView
      key={card.uid}
      card={card}
      zone={zone}
      data={data}
      deck={deck}
      actions={actions}
      dragProps={dragProps(card)}
    />
  );

  const spread = (zone: 'field' | 'memory' | 'hand') => (
    <section
      className={`play-zone play-zone--${zone}`}
      aria-label={`${zoneName(zone)}: ${t.count(state.zones[zone].length)}`}
      {...dropProps(zone)}
    >
      <h3 className="play-zone__title">
        {zoneName(zone)} <span className="play-zone__count">{state.zones[zone].length}</span>
      </h3>
      {state.zones[zone].length === 0 ? (
        <p className="play-zone__empty muted small">{t.empty}</p>
      ) : (
        <ul className="play-zone__cards">{state.zones[zone].map((c) => cardView(c, zone))}</ul>
      )}
    </section>
  );

  const pile = (zone: TableZone) => {
    const cards = state.zones[zone];
    // O deck e o Material Deck ficam virados; cemitério e banimento mostram a última carta.
    const faceUp = zone === 'graveyard' || zone === 'banishment';
    const top = faceUp ? cards.at(-1) : undefined;
    return (
      <section key={zone} className={`play-pile play-pile--${zone}`} {...dropProps(zone)}>
        <h3 className="play-zone__title">
          {zoneName(zone)} <span className="play-zone__count">{cards.length}</span>
        </h3>
        <button
          type="button"
          className="play-pile__button"
          aria-label={t.view(zoneName(zone), cards.length)}
          disabled={cards.length === 0}
          onClick={() => setViewing(zone)}
        >
          {cards.length === 0 ? (
            <span className="play-card play-card--empty" aria-hidden="true" />
          ) : top ? (
            <span className="play-card" aria-hidden="true">
              <CardImage src={imageOf(top, data, deck)} alt="" />
            </span>
          ) : (
            <span className="play-card play-card--back" aria-hidden="true" />
          )}
        </button>
      </section>
    );
  };

  return (
    <div className="play-table__body">
      <header className="play-table__header">
        <h2 id={titleId} className="play-table__title">
          {t.title(deck.name)}
        </h2>
        <span className="play-table__turn">{t.turn(state.turn)}</span>
        <div className="play-table__actions">
          <button
            type="button"
            className="button"
            onClick={() => {
              const next = nextTurn(state);
              apply(next);
              announceDraw(state, next);
            }}
          >
            {t.nextTurn}
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => {
              const next = drawCards(state, 1);
              apply(next);
              announceDraw(state, next);
            }}
          >
            {t.drawOne}
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => apply(shuffleTableDeck(state, cryptoRng), t.shuffled)}
          >
            {t.shuffle}
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => {
              const next = setupTable(deck, { ...setup, order: shuffledMainDeck(deck, cryptoRng) });
              setState(next);
              setAnnouncement(m.sampleHand.announceHand(next.zones.hand.map(nameOf).join(', ')));
            }}
          >
            {t.newGame}
          </button>
          <button type="button" className="button button--secondary" onClick={onClose}>
            {t.close}
          </button>
        </div>
      </header>
      <p className="muted small play-table__note">
        {t.freePlay} {finePointer ? t.dragHint : ''}
      </p>
      {state.deckedOut && (
        <p className="alert alert--warning small" role="alert">
          {t.deckedOut}
        </p>
      )}
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      <div className="play-mat">
        <div className="play-mat__left">
          {pile('banishment')}
          {pile('graveyard')}
        </div>
        {spread('field')}
        <div className="play-mat__right">
          {pile('material')}
          {pile('deck')}
        </div>
        {spread('memory')}
        {spread('hand')}
      </div>

      <Modal
        open={viewing !== null}
        title={viewing ? `${zoneName(viewing)} · ${t.count(state.zones[viewing].length)}` : ''}
        onClose={() => setViewing(null)}
        className="modal--wide play-zone-list"
      >
        {viewing && (
          <>
            {state.zones[viewing].length === 0 ? (
              <p className="muted">{t.empty}</p>
            ) : (
              <ul className="play-zone__cards">
                {state.zones[viewing].map((c) => cardView(c, viewing))}
              </ul>
            )}
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setViewing(null)}
            >
              {m.common.close}
            </button>
          </>
        )}
      </Modal>
      <CardDetailDialog card={details} data={data} onClose={() => setDetails(null)} />
    </div>
  );
}

interface CardActions {
  readonly move: (card: TableCard, to: TableZone, position?: 'top' | 'bottom') => void;
  readonly rest: (card: TableCard) => void;
  readonly details: (card: TableCard) => void;
}

function imageOf(card: TableCard, data: CatalogData, deck: Deck): string | null {
  const found = data.byId.get(card.cardId);
  if (!found) return null;
  const chosen = [...deck.zones.main, ...deck.zones.material].find(
    (e) => e.cardId === card.cardId,
  )?.editionId;
  return editionImageUrl(
    data.imageBaseUrl,
    found.editions.find((e) => e.id === chosen) ?? getDefaultEdition(found),
  );
}

const DESTINATIONS: readonly TableZone[] = [
  'hand',
  'field',
  'memory',
  'graveyard',
  'banishment',
  'material',
];

/** Carta na mesa: imagem que abre um menu de ações (mover, repousar, detalhes). */
function TableCardView({
  card,
  zone,
  data,
  deck,
  actions,
  dragProps,
}: {
  readonly card: TableCard;
  readonly zone: TableZone;
  readonly data: CatalogData;
  readonly deck: Deck;
  readonly actions: CardActions;
  readonly dragProps: object;
}) {
  const menu = useFloatingMenu<HTMLLIElement>();
  const { open, act } = menu;
  const t = useI18n().m.playTable;
  const name = data.byId.get(card.cardId)?.name ?? card.cardId;

  return (
    <li
      ref={menu.rootRef}
      className="play-card-slot"
      data-rested={card.rested || undefined}
      {...dragProps}
      {...menu.rootHandlers}
    >
      <button
        ref={menu.toggleRef}
        type="button"
        className="play-card play-card--button"
        aria-label={`${t.cardMenu(name, t.zones[zone])}${card.rested ? ` (${t.rested})` : ''}`}
        aria-expanded={open}
        aria-controls={menu.menuId}
        onClick={() => menu.setOpen((v) => !v)}
      >
        <CardImage src={imageOf(card, data, deck)} alt={name} />
      </button>
      <div
        ref={menu.menuRef}
        id={menu.menuId}
        className="play-card-menu"
        hidden={!open}
        style={menu.menuStyle}
      >
        <button type="button" onClick={() => act(() => actions.details(card))}>
          {t.details}
        </button>
        {zone === 'field' && (
          <button type="button" onClick={() => act(() => actions.rest(card))}>
            {card.rested ? t.wake : t.rest}
          </button>
        )}
        {DESTINATIONS.filter((to) => to !== zone).map((to) => (
          <button key={to} type="button" onClick={() => act(() => actions.move(card, to))}>
            {t.moveTo(t.zones[to])}
          </button>
        ))}
        <button type="button" onClick={() => act(() => actions.move(card, 'deck', 'top'))}>
          {t.deckTop}
        </button>
        <button type="button" onClick={() => act(() => actions.move(card, 'deck', 'bottom'))}>
          {t.deckBottom}
        </button>
      </div>
    </li>
  );
}
