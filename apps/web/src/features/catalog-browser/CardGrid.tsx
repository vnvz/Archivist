import { useEffect, useRef } from 'react';
import type { CatalogCard } from '@ga-deckbuilder/core';
import { CardImage } from '../../ui/CardImage';
import { defaultImageUrl } from './format';

interface CardGridProps {
  readonly cards: readonly CatalogCard[];
  readonly limit: number;
  readonly imageBaseUrl: string;
  readonly onShowMore: () => void;
  readonly onSelect: (card: CatalogCard) => void;
}

/**
 * Grade de cartas com renderização incremental: mostra `limit` cartas e
 * carrega mais ao rolar até o fim (ou pelo botão, acessível por teclado).
 */
export function CardGrid({ cards, limit, imageBaseUrl, onShowMore, onSelect }: CardGridProps) {
  const sentinel = useRef<HTMLDivElement>(null);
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
      <ul className="card-grid">
        {cards.slice(0, limit).map((card) => (
          <li key={card.id}>
            <button type="button" className="card-tile" onClick={() => onSelect(card)}>
              <CardImage src={defaultImageUrl(imageBaseUrl, card)} alt={card.name} />
              <span className="card-tile__name">{card.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {remaining > 0 && (
        <div ref={sentinel} className="card-grid__more">
          <button type="button" className="button button--secondary" onClick={onShowMore}>
            Mostrar mais ({remaining} restantes)
          </button>
        </div>
      )}
    </>
  );
}
