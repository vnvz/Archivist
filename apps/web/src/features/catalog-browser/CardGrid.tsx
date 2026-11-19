import { useEffect, useRef } from 'react';
import type { CatalogCard } from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { CardImage } from '../../ui/CardImage';
import { cardFoilTier } from '../../ui/foil';
import { PlusIcon } from '../../ui/icons';
import type { CardSize } from '../../ui/useCardSize';
import type { DeckAddOptions } from './CatalogBrowser';
import { defaultImageUrl } from './format';

interface CardGridProps {
  readonly cards: readonly CatalogCard[];
  readonly limit: number;
  readonly imageBaseUrl: string;
  readonly onShowMore: () => void;
  readonly onSelect: (card: CatalogCard) => void;
  /** Quando presente, cada carta ganha um botão para adicioná-la ao deck. */
  readonly deck?: DeckAddOptions | undefined;
  /** Densidade da grade escolhida pelo usuário. */
  readonly size?: CardSize;
}

/**
 * Grade de cartas com renderização incremental: mostra `limit` cartas e
 * carrega mais ao rolar até o fim (ou pelo botão, acessível por teclado).
 */
export function CardGrid({
  cards,
  limit,
  imageBaseUrl,
  onShowMore,
  onSelect,
  deck,
  size = 'medium',
}: CardGridProps) {
  const sentinel = useRef<HTMLDivElement>(null);
  const { m } = useI18n();
  const t = m.catalog;
  const remaining = cards.length - limit;

  useEffect(() => {
    const element = sentinel.current;
    if (!element || remaining <= 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onShowMore();
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [remaining, onShowMore]);

  return (
    <>
      <ul className="card-grid" data-size={size}>
        {cards.slice(0, limit).map((card) => {
          const inDeck = deck?.countFor(card) ?? 0;
          const destination = deck?.destination(card);
          return (
            <li
              key={card.id}
              className="card-grid__item"
              draggable={deck?.drag ? true : undefined}
              onDragStart={deck?.drag ? (event) => deck.drag?.start(event, card) : undefined}
              onDragEnd={deck?.drag?.end}
            >
              <button type="button" className="card-tile" onClick={() => onSelect(card)}>
                {/* Brilho foil ao passar o mouse, mais forte nas raridades altas. */}
                <span className="foil" data-foil={cardFoilTier(card)}>
                  <CardImage src={defaultImageUrl(imageBaseUrl, card)} alt={card.name} />
                </span>
                <span className="card-tile__name">{card.name}</span>
              </button>
              {deck && destination && (
                <>
                  {inDeck > 0 && destination.label !== null && (
                    <span className="card-tile__count" title={t.inZone(inDeck, destination.label)}>
                      {inDeck}
                    </span>
                  )}
                  {destination.label !== null ? (
                    <button
                      type="button"
                      className="card-tile__add"
                      aria-label={t.addCardTo(card.name, destination.label)}
                      title={t.addTo(destination.label)}
                      onClick={() => deck.onAdd(card)}
                    >
                      <PlusIcon />
                    </button>
                  ) : (
                    <span
                      className="card-tile__add card-tile__add--blocked"
                      role="img"
                      aria-label={`${card.name}: ${destination.reason}`}
                      title={destination.reason}
                    >
                      ⊘
                    </span>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {remaining > 0 && (
        <div ref={sentinel} className="card-grid__more">
          <button type="button" className="button button--secondary" onClick={onShowMore}>
            {t.showMore(remaining)}
          </button>
        </div>
      )}
    </>
  );
}
