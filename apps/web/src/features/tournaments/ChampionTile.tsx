import { useMemo } from 'react';
import { getDefaultEdition, type CatalogCard } from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { BrandMark } from '../../ui/BrandMark';
import { editionImageUrl } from '../catalog-browser/format';
import { elementAccent } from '../stats/element-colors';

/**
 * Arte do Champion num quadrado com a borda na cor do elemento (redesign do log de
 * torneios, 2026-11-28). Mostra só a ilustração: a imagem da carta (500×700) é ampliada e
 * deslocada para o quadrado cair sobre a arte (recorte em styles/tournaments.css).
 * Decorativa: o nome do Champion sempre aparece em texto ao lado.
 */

export interface ChampionRef {
  readonly cardId: string | null;
  readonly name: string;
}

/** Champions do catálogo por nome (minúsculo), para achar a carta de um nome digitado. */
export function championsByName(data: CatalogData | null): Map<string, CatalogCard> {
  const map = new Map<string, CatalogCard>();
  for (const card of data?.byId.values() ?? []) {
    if (!card.types.includes('CHAMPION')) continue;
    const key = card.name.toLowerCase();
    if (!map.has(key)) map.set(key, card);
  }
  return map;
}

export function resolveChampion(
  ref: ChampionRef | null,
  data: CatalogData | null,
  byName: Map<string, CatalogCard>,
): CatalogCard | null {
  if (!ref || !data) return null;
  if (ref.cardId) {
    const card = data.byId.get(ref.cardId);
    if (card) return card;
  }
  return byName.get(ref.name.trim().toLowerCase()) ?? null;
}

export function cardArtUrl(card: CatalogCard | null, data: CatalogData | null): string | null {
  if (!card || !data) return null;
  return editionImageUrl(data.imageBaseUrl, getDefaultEdition(card));
}

export function ChampionTile(props: {
  readonly champion: ChampionRef | null;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly className?: string;
}) {
  const { data } = useCatalogContext();
  const byName = useMemo(() => championsByName(data), [data]);
  const card = resolveChampion(props.champion, data, byName);
  const url = cardArtUrl(card, data);
  return (
    <span
      className={`champion-tile champion-tile--${props.size ?? 'md'} ${props.className ?? ''}`}
      style={elementAccent(card?.elements ?? [])}
      aria-hidden="true"
    >
      <span className="champion-tile__art">
        {url ? (
          <img className="champion-tile__img" src={url} alt="" loading="lazy" decoding="async" />
        ) : (
          <BrandMark className="champion-tile__placeholder" />
        )}
      </span>
    </span>
  );
}
