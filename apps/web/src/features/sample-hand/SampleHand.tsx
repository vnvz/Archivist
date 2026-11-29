import { useEffect, useId, useMemo, useState } from 'react';
import {
  cardsSeenByTurn,
  countZone,
  getDefaultEdition,
  isSimulatedFormat,
  openingDrawFor,
  shuffledMainDeck,
  startingChampions,
  type CardId,
  type CatalogCard,
  type Deck,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { CardImage } from '../../ui/CardImage';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';
import { editionImageUrl } from '../catalog-browser/format';
import { useFormatOptions } from '../decks/formats';
import { DrawOdds } from './DrawOdds';
import { PlayTable } from './PlayTable';
import { track } from '../../usage/usage';

/**
 * Mão de exemplo (spec 01, docs/ARCHITECTURE.md §5.19): mão inicial pelo
 * Spirit nível 0 escolhido, compras turno a turno e as chances de compra. Só o
 * Main Deck. Nada é salvo no deck.
 */

/** Aleatoriedade do navegador para embaralhar (`crypto.getRandomValues`). */
const cryptoRng = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

const MAX_MANUAL = 15;

export function SampleHandPanel({ deck }: { readonly deck: Deck }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.sampleHand;
  const { labelOf } = useFormatOptions();

  if (!data) return <p className="muted small">{t.needsCatalog}</p>;
  if (!isSimulatedFormat(deck.format))
    return <p className="muted small">{t.unsupportedFormat(labelOf(deck.format))}</p>;
  if (countZone(deck, 'main') === 0) return <p className="muted small">{t.emptyMain}</p>;
  return <Simulator deck={deck} data={data} />;
}

function Simulator({ deck, data }: { readonly deck: Deck; readonly data: CatalogData }) {
  const { m } = useI18n();
  const t = m.sampleHand;
  useEffect(() => track('feature', 'sample-hand'), []);
  const getCard = (id: CardId) => data.byId.get(id);
  const champions = useMemo(() => startingChampions(deck, (id) => data.byId.get(id)), [deck, data]);
  const [championId, setChampionId] = useState<CardId | null>(null);
  const champion = champions.find((c) => c.id === championId) ?? champions[0] ?? null;
  const draw = champion ? openingDrawFor(champion) : null;
  const [manual, setManual] = useState<number | null>(null);
  const [goesFirst, setGoesFirst] = useState(true);
  const ids = { champion: useId(), manual: useId(), order: useId() };

  const known = draw?.kind === 'known' ? draw : null;
  const openingCount = known ? known.count : manual;
  const toMemory = known?.destination === 'memory';
  const deckSize = countZone(deck, 'main');

  // Nova ordem quando o Main Deck muda (o usuário está montando) ou em "Nova mão".
  const mainKey = deck.zones.main.map((e) => `${e.cardId}:${e.quantity}`).join('|');
  const [shuffle, setShuffle] = useState(() => ({
    key: mainKey,
    order: shuffledMainDeck(deck, cryptoRng),
    turn: 1,
  }));
  const current =
    shuffle.key === mainKey
      ? shuffle
      : { key: mainKey, order: shuffledMainDeck(deck, cryptoRng), turn: 1 };
  if (current !== shuffle) setShuffle(current);
  const [announcement, setAnnouncement] = useState('');
  const [tableOpen, setTableOpen] = useState(false);

  const options = { goesFirst, format: deck.format, deckSize };
  const seen = openingCount === null ? 0 : cardsSeenByTurn(openingCount, current.turn, options);
  const openingCards =
    openingCount === null ? [] : current.order.slice(0, Math.min(openingCount, deckSize));
  const drawnCards = current.order.slice(openingCards.length, seen);
  const handCards = toMemory ? drawnCards : [...openingCards, ...drawnCards];
  const memoryCards = toMemory ? openingCards : [];
  const deckedOut = openingCount !== null && seen >= deckSize;
  const name = (id: CardId) => getCard(id)?.name ?? id;

  const newHand = () => {
    const order = shuffledMainDeck(deck, cryptoRng);
    setShuffle({ key: mainKey, order, turn: 1 });
    if (openingCount !== null)
      setAnnouncement(t.announceHand(order.slice(0, openingCount).map(name).join(', ')));
  };
  const nextTurn = () => {
    if (openingCount === null) return;
    const turn = current.turn + 1;
    const after = cardsSeenByTurn(openingCount, turn, options);
    setShuffle({ ...current, turn });
    setAnnouncement(
      after > seen ? t.announceDraw(turn, name(current.order[seen]!)) : t.announceNoDraw(turn),
    );
  };

  return (
    <div className="sample-hand">
      <p className="muted small">{t.scope}</p>
      <div className="sample-hand__config">
        {champions.length > 0 && (
          <div className="field">
            <label className="field__label" htmlFor={ids.champion}>
              {t.champion}
            </label>
            <select
              id={ids.champion}
              value={champion?.id ?? ''}
              onChange={(e) => {
                setChampionId(e.target.value);
                setShuffle({ ...current, turn: 1 });
              }}
            >
              {champions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <span className="field__label" id={ids.order}>
            {t.order}
          </span>
          <div className="segmented" role="radiogroup" aria-labelledby={ids.order}>
            {([true, false] as const).map((first) => (
              <button
                key={String(first)}
                type="button"
                role="radio"
                aria-checked={goesFirst === first}
                className="segmented__item"
                onClick={() => {
                  setGoesFirst(first);
                  setShuffle({ ...current, turn: 1 });
                }}
              >
                {first ? t.first : t.second}
              </button>
            ))}
          </div>
        </div>
      </div>

      {champions.length === 0 && <p className="alert alert--warning small">{t.noChampion}</p>}
      {draw?.kind === 'unknown' && champion && (
        <div className="alert alert--warning small">
          <p>{t.unknownDraw}</p>
          <blockquote className="sample-hand__effect">{champion.effectText}</blockquote>
        </div>
      )}
      {!known && (
        <div className="field sample-hand__manual">
          <label className="field__label" htmlFor={ids.manual}>
            {t.manualCount}
          </label>
          <input
            id={ids.manual}
            type="number"
            min={1}
            max={MAX_MANUAL}
            inputMode="numeric"
            value={manual ?? ''}
            onChange={(e) => {
              const value = Number.parseInt(e.target.value, 10);
              setManual(
                Number.isInteger(value) && value >= 1 && value <= MAX_MANUAL ? value : null,
              );
              setShuffle({ ...current, turn: 1 });
            }}
          />
        </div>
      )}

      {openingCount !== null && (
        <>
          <div className="sample-hand__actions">
            <button type="button" className="button button--secondary" onClick={newHand}>
              {t.newHand}
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={nextTurn}
              disabled={deckedOut}
            >
              {t.draw}
            </button>
            <span className="sample-hand__turn">{t.turn(current.turn)}</span>
          </div>
          <div className="sample-hand__table-cta">
            <button type="button" className="button" onClick={() => setTableOpen(true)}>
              {m.playTable.open}
            </button>
            <span className="muted small">{m.playTable.openHint}</span>
          </div>
          <PlayTable
            open={tableOpen}
            onClose={() => setTableOpen(false)}
            deck={deck}
            data={data}
            setup={{
              order: current.order,
              championId: champion?.id ?? null,
              openingCount,
              openingTo: toMemory ? 'memory' : 'hand',
              options: { goesFirst, format: deck.format },
            }}
          />
          <p className="visually-hidden" aria-live="polite">
            {announcement}
          </p>

          <ul className="sample-hand__notes muted small">
            <li>{t.noMulligan}</li>
            {known?.glimpse && <li>{t.glimpse(known.glimpse)}</li>}
            <li>{t.otherEffects}</li>
            {goesFirst && current.turn === 1 && deck.format !== 'PANTHEON' && (
              <li>{t.firstTurnSkip}</li>
            )}
          </ul>
          {deckSize < openingCount && (
            <p className="alert alert--warning small">{t.shortDeck(deckSize, openingCount)}</p>
          )}

          {toMemory && champion && (
            <HandBlock
              title={t.memory}
              note={t.memoryNote(champion.name)}
              cards={memoryCards}
              deck={deck}
              data={data}
            />
          )}
          <HandBlock title={t.hand} cards={handCards} deck={deck} data={data} />
          {deckedOut && <p className="alert alert--warning small">{t.deckedOut}</p>}

          <DrawOdds deck={deck} data={data} openingCount={openingCount} goesFirst={goesFirst} />
        </>
      )}
    </div>
  );
}

function HandBlock({
  title,
  note,
  cards,
  deck,
  data,
}: {
  readonly title: string;
  readonly note?: string;
  readonly cards: readonly CardId[];
  readonly deck: Deck;
  readonly data: CatalogData;
}) {
  const [selected, setSelected] = useState<CatalogCard | null>(null);
  const t = useI18n().m;
  // Cartas novas (mão nova ou compra) entram "distribuídas", uma a cada 40 ms; as que já
  // estavam na mão não animam de novo. `kept` = quantas do começo continuam iguais.
  const [previous, setPrevious] = useState<readonly CardId[]>([]);
  const [kept, setKept] = useState(0);
  if (previous.join('|') !== cards.join('|')) {
    let same = 0;
    while (same < cards.length && same < previous.length && cards[same] === previous[same]) same++;
    setPrevious(cards);
    setKept(same);
  }
  const editionOf = (card: CatalogCard) => {
    const chosen = deck.zones.main.find((e) => e.cardId === card.id)?.editionId;
    return card.editions.find((e) => e.id === chosen) ?? getDefaultEdition(card);
  };
  return (
    <section className="sample-hand__block">
      <h4 className="sample-hand__title">
        {title} <span className="deck-group__count">{cards.length}</span>
      </h4>
      {note && <p className="muted small">{note}</p>}
      <ul className="sample-hand__cards">
        {cards.map((id, i) => {
          const card = data.byId.get(id);
          return (
            <li
              key={`${id}:${i}`}
              style={i >= kept ? { ['--deal' as string]: i - kept } : undefined}
            >
              {card ? (
                <button
                  type="button"
                  className="sample-hand__card"
                  aria-label={t.deckView.details(card.name)}
                  onClick={() => setSelected(card)}
                >
                  <CardImage
                    src={editionImageUrl(data.imageBaseUrl, editionOf(card))}
                    alt={card.name}
                  />
                </button>
              ) : (
                <CardImage src={null} alt={id} />
              )}
            </li>
          );
        })}
      </ul>
      <CardDetailDialog card={selected} data={data} onClose={() => setSelected(null)} />
    </section>
  );
}
