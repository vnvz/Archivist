import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { getDefaultEdition } from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import type { Messages } from '../../i18n/en';
import { useI18n } from '../../i18n/store';
import { routeHref, type Route } from '../../routing';
import { BannerArt } from '../../ui/BannerArt';
import { CatalogIcon, DevicesIcon, RulesIcon, ShareIcon } from '../../ui/icons';
import { Frame, Orrery, Rubric } from '../../ui/Ornaments';
import { usePointerLight } from '../../ui/pointer-light';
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
 * Apresentação para quem chega pela primeira vez (nada salvo): o nome grande com
 * Champions de verdade do catálogo (sorteados a cada visita) na frente, os números do
 * catálogo, uma declaração do que o site é, quatro pilares em moldura dupla, um índice de
 * tudo o que o site faz em abas (um grupo por momento de uso) e um convite final.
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
        <h2 id="home-title" className="intro-hero__title">
          {t.title}
        </h2>
        <HeroCards cards={hero} />
        <div className="intro-hero__text">
          <p className="intro-hero__tagline">{t.eyebrow}</p>
          <div className="home__actions intro-hero__actions">{props.actions}</div>
          <ul className="intro-hero__facts">
            {t.facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>
      </section>

      <CatalogNumbers data={data} />

      <section className="intro-statement">
        <Rubric numeral="II" className="intro-statement__rubric">
          {t.rubrics[1]}
        </Rubric>
        <p className="intro-statement__text">
          {t.statement.map((part, i) =>
            part.ink ? (
              <span key={i} className="ink">
                {part.text}
              </span>
            ) : (
              part.text
            ),
          )}
        </p>
        <p className="intro-statement__lead">{t.lead}</p>
      </section>

      <section className="intro-pillars" aria-labelledby="home-pillars">
        <h3 id="home-pillars" className="visually-hidden">
          {t.pillarsLabel}
        </h3>
        <Rubric numeral="III" className="intro-pillars__rubric">
          {t.rubrics[2]}
        </Rubric>
        <ul className="intro-pillars__list">
          {t.pillars.map((pillar, i) => (
            <Frame key={pillar.title} as="li" icon={PILLAR_ICONS[i]} className="intro-pillar">
              <h4 className="intro-pillar__title">{pillar.title}</h4>
              <p className="intro-pillar__text">{pillar.text}</p>
            </Frame>
          ))}
        </ul>
      </section>

      <section className="intro-features" aria-labelledby="home-features">
        <Rubric numeral="IV" className="intro-features__rubric">
          {t.rubrics[3]}
        </Rubric>
        <h3 id="home-features" className="intro-features__title">
          {t.featuresTitle}
        </h3>
        <FeatureTabs groups={t.groups} arts={showcase.slice(HERO_CARDS, HERO_CARDS + 4)} />
      </section>

      <section className="intro-closing">
        <div className="intro-closing__art" style={elementAccent(closingArt?.elements ?? [])}>
          {closingArt && (
            <>
              <BannerArt imageUrl={closingArt.imageUrl} />
              <span className="art-caption">{t.artCaption(closingArt.name)}</span>
            </>
          )}
        </div>
        <div className="intro-closing__body">
          <Rubric numeral="V">{t.rubrics[4]}</Rubric>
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

/** Ícones dos pilares, na ordem de `m.home.pillars`. */
const PILLAR_ICONS = [
  <CatalogIcon key="c" />,
  <RulesIcon key="r" />,
  <ShareIcon key="s" />,
  <DevicesIcon key="d" />,
];

type Group = Messages['home']['groups'][number];

/**
 * Índice de recursos em abas: à esquerda os quatro grupos (número, nome e resumo), com
 * filete dourado no ativo; à direita, numa moldura, a arte de um Champion e os recursos do
 * grupo. Os painéis inativos ficam no documento, ocultos (`hidden`). Setas, Home e End
 * trocam de aba (padrão de abas da WAI-ARIA, ativação automática).
 */
function FeatureTabs({
  groups,
  arts,
}: {
  readonly groups: readonly Group[];
  readonly arts: readonly (Showcased | undefined)[];
}) {
  const { m } = useI18n();
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (index: number) => {
    const next = (index + groups.length) % groups.length;
    setActive(next);
    tabs.current[next]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const moves: Record<string, number> = {
      ArrowDown: active + 1,
      ArrowRight: active + 1,
      ArrowUp: active - 1,
      ArrowLeft: active - 1,
      Home: 0,
      End: groups.length - 1,
    };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  };

  return (
    <div className="intro-tabs">
      <div className="intro-tabs__list" role="tablist" aria-labelledby="home-features">
        {groups.map((group, i) => (
          <button
            key={group.title}
            ref={(element) => {
              tabs.current[i] = element;
            }}
            type="button"
            role="tab"
            id={`home-tab-${i}`}
            className="intro-tab"
            aria-selected={i === active}
            aria-controls={`home-panel-${i}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={onKeyDown}
          >
            <span className="intro-tab__number" aria-hidden="true">
              {String(i + 1).padStart(2, '0')}
            </span>
            <span className="intro-tab__title">{group.title}</span>
            <span className="intro-tab__intro">{group.intro}</span>
          </button>
        ))}
      </div>
      <Frame className="intro-tabs__frame" panelClassName="intro-tabs__panel">
        {groups.map((group, i) => {
          const art = arts[i];
          return (
            <div
              key={group.title}
              id={`home-panel-${i}`}
              className="intro-group"
              role="tabpanel"
              aria-labelledby={`home-tab-${i}`}
              hidden={i !== active}
            >
              <div className="intro-group__art" style={elementAccent(art?.elements ?? [])}>
                <BannerArt imageUrl={art?.imageUrl} />
                <span className="intro-group__name" aria-hidden="true">
                  {group.title}
                </span>
                {art && <span className="art-caption">{m.home.artCaption(art.name)}</span>}
              </div>
              <ul className="intro-group__items">
                {group.items.map((item) => {
                  const route = item.link ? LINKS[item.link] : undefined;
                  return (
                    <li key={item.title} className="intro-feature">
                      <h4 className="intro-feature__title">{item.title}</h4>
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
      </Frame>
    </div>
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
  const fan = useRef<HTMLDivElement>(null);
  usePointerLight(fan, { selector: '.intro-cards__card', maxTilt: 7 });
  return (
    <figure className="intro-cards" style={elementAccent(middle?.elements ?? [])}>
      <Orrery className="intro-cards__orrery" />
      <div className="intro-cards__fan" role="img" aria-label={m.home.heroCardsLabel} ref={fan}>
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
      <Rubric numeral="I" className="intro-numbers__rubric">
        {t.rubrics[0]}
      </Rubric>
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
