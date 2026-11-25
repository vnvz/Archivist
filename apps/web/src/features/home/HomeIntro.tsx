import { useMemo, useState, type ReactNode } from 'react';
import { getDefaultEdition } from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { routeHref, type Route } from '../../routing';
import { BannerArt } from '../../ui/BannerArt';
import { editionImageUrl } from '../catalog-browser/format';
import { elementAccent } from '../stats/element-colors';
import { foilTier, type FoilTier } from '../../ui/foil';

/** Destinos dos links do índice de recursos (`m.home.groups[].items[].link`). */
const LINKS: Readonly<Record<string, Route>> = {
  catalog: { name: 'catalog' },
  decks: { name: 'decks' },
  import: { name: 'import' },
  wantlists: { name: 'wantlists' },
  tierlists: { name: 'tierlists' },
  counter: { name: 'counter' },
};

/** Champions em leque no topo. */
const HERO_CARDS = 3;
/** Total sorteado: o leque, uma arte por grupo do índice (4) e a do convite final. */
const SHOWCASE = HERO_CARDS + 4 + 1;

interface Showcased {
  readonly name: string;
  readonly imageUrl: string;
  readonly elements: readonly string[];
  /** Brilho foil ao passar o mouse, pela raridade da edição mostrada (como no catálogo). */
  readonly foil: FoilTier;
}

/**
 * Apresentação para quem chega pela primeira vez (nada salvo): o que o site é, com
 * Champions de verdade do catálogo (sorteados a cada visita) no topo, nos grupos e no
 * convite final; os números do catálogo; um índice de tudo o que o site faz, agrupado
 * pelo momento de uso; e um convite para o primeiro deck.
 */
export function HomeIntro(props: { readonly actions: ReactNode; readonly closing: ReactNode }) {
  const { m } = useI18n();
  const t = m.home;
  const { data } = useCatalogContext();
  // Sorteio fixo durante a visita (nada muda a cada renderização).
  const [seed] = useState(() => Math.random());
  const showcase = useMemo(() => pickChampions(data, seed, SHOWCASE), [data, seed]);
  const hero = showcase.slice(0, HERO_CARDS);
  const closingArt = showcase[HERO_CARDS + 4];

  return (
    <>
      <section className="home__hero intro-hero" aria-labelledby="home-title">
        <div className="intro-hero__text">
          <p className="intro-hero__eyebrow">{t.eyebrow}</p>
          <h2 id="home-title" className="intro-hero__title">
            {t.title}
          </h2>
          <p className="intro-hero__lead">{t.lead}</p>
          <div className="home__actions intro-hero__actions">{props.actions}</div>
          <ul className="intro-hero__facts">
            {t.facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>
        <HeroCards cards={hero} />
      </section>

      <CatalogNumbers data={data} />

      <section className="intro-features" aria-labelledby="home-features">
        <h3 id="home-features" className="intro-features__title">
          {t.featuresTitle}
        </h3>
        {t.groups.map((group, i) => {
          const art = showcase[HERO_CARDS + i];
          return (
            <div key={group.title} className="intro-group">
              <div className="intro-group__head">
                <span className="intro-group__number" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h4 className="intro-group__title">{group.title}</h4>
                <p className="intro-group__intro">{group.intro}</p>
                <div className="intro-group__art" style={elementAccent(art?.elements ?? [])}>
                  <BannerArt imageUrl={art?.imageUrl} />
                </div>
              </div>
              <ul className="intro-group__items">
                {group.items.map((item) => {
                  const route = item.link ? LINKS[item.link] : undefined;
                  return (
                    <li key={item.title} className="intro-feature">
                      <h5 className="intro-feature__title">{item.title}</h5>
                      <p className="intro-feature__text">{item.text}</p>
                      {route && item.action && (
                        <a className="intro-feature__link" href={routeHref(route)}>
                          {item.action}
                          <span className="intro-feature__arrow" aria-hidden="true">
                            →
                          </span>
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>

      <section
        className="intro-closing"
        aria-labelledby="home-closing"
        style={elementAccent(closingArt?.elements ?? [])}
      >
        <div className="intro-closing__art" aria-hidden="true">
          {closingArt && <BannerArt imageUrl={closingArt.imageUrl} />}
        </div>
        <div className="intro-closing__body">
          <h3 id="home-closing" className="intro-closing__title">
            {t.closingTitle}
          </h3>
          <p className="intro-closing__text">{t.closingText}</p>
          <div className="home__actions intro-closing__actions">{props.closing}</div>
        </div>
      </section>
    </>
  );
}

const atLeastRare = (tier: FoilTier): FoilTier => (tier === 'base' ? 'rare' : tier);

/**
 * Champions (nível 2 ou mais, com imagem) sorteados do catálogo. A ordem base é fixa
 * (por id) e o sorteio só escolhe o ponto de partida; o passo primo espalha os
 * escolhidos pela lista, para não virem todos da mesma linhagem.
 */
function pickChampions(data: CatalogData | null, seed: number, count: number): Showcased[] {
  if (!data) return [];
  const champions = [...data.byId.values()]
    .filter((card) => card.types.includes('CHAMPION') && (card.level ?? 0) >= 2)
    .sort((a, b) => a.id.localeCompare(b.id));
  const picked: Showcased[] = [];
  let index = Math.floor(seed * champions.length);
  for (let tries = 0; tries < champions.length && picked.length < count; tries++) {
    const card = champions[index % champions.length];
    index += 37;
    const edition = card ? getDefaultEdition(card) : null;
    const imageUrl = data && edition ? editionImageUrl(data.imageBaseUrl, edition) : null;
    if (card && imageUrl && !picked.some((p) => p.name === card.name)) {
      picked.push({
        name: card.name,
        imageUrl,
        elements: card.elements,
        // Brilho no mínimo "rare": o comum quase não aparece e o leque é decorativo.
        foil: atLeastRare(foilTier(edition?.rarity)),
      });
    }
  }
  return picked;
}

/**
 * Três Champions em leque, "distribuídos" ao abrir a página e que se abrem um pouco ao
 * passar o mouse; atrás, um brilho na cor do elemento do Champion do meio. Sem o
 * catálogo carregado, molduras vazias no mesmo lugar, para o topo não mudar de tamanho.
 */
function HeroCards({ cards }: { readonly cards: readonly Showcased[] }) {
  const { m } = useI18n();
  const middle = cards[1];
  return (
    <figure className="intro-cards" style={elementAccent(middle?.elements ?? [])}>
      <div className="intro-cards__fan" role="img" aria-label={m.home.heroCardsLabel}>
        {Array.from({ length: HERO_CARDS }, (_, i) => {
          const card = cards[i];
          return (
            <div key={i} className="intro-cards__card" data-loaded={card ? '' : undefined}>
              {card && (
                // O mesmo brilho foil das cartas do catálogo, ao passar o mouse.
                <span className="foil" data-foil={card.foil}>
                  <img src={card.imageUrl} alt="" width={500} height={700} decoding="async" />
                </span>
              )}
            </div>
          );
        })}
      </div>
      {/* Sempre presente (vazia enquanto carrega), com altura reservada. */}
      <figcaption className="intro-cards__caption">
        {cards.length > 0 && m.home.heroCaption(cards.map((card) => card.name))}
      </figcaption>
    </figure>
  );
}

/** Números do catálogo de hoje (contados das cartas carregadas, nada fixo no código). */
function CatalogNumbers({ data }: { readonly data: CatalogData | null }) {
  const { m, number } = useI18n();
  const t = m.home;
  // Sem o catálogo ainda, a faixa já ocupa o espaço (com "—"): a página não pula.
  const stats = useMemo(() => {
    let champions = 0;
    for (const card of data?.byId.values() ?? []) {
      if (card.types.includes('CHAMPION')) champions++;
    }
    return [
      { value: data?.byId.size, label: t.statCards },
      { value: data ? champions : undefined, label: t.statChampions },
      { value: data?.facets.sets.length, label: t.statSets },
      { value: data?.facets.elements.length, label: t.statElements },
    ];
  }, [data, t]);
  return (
    <section className="intro-numbers" aria-label={t.statsLabel}>
      <dl className="intro-numbers__list">
        {stats.map((stat) => (
          <div key={stat.label} className="intro-numbers__item">
            <dt className="intro-numbers__label">{stat.label}</dt>
            <dd className="intro-numbers__value">
              {stat.value === undefined ? '—' : number(stat.value)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="intro-numbers__note">{t.statsNote}</p>
    </section>
  );
}
