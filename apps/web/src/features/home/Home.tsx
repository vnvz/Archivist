import { useState, type ReactNode } from 'react';
import type { Deck } from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { routeHref } from '../../routing';
import { BrandMark } from '../../ui/BrandMark';
import { CatalogIcon, WantlistIcon } from '../../ui/icons';
import { CreateDeckDialog } from '../decks/DeckList';
import { useDeckList } from '../decks/useDeckList';
import { installApp, usePwa } from '../../pwa/register';

/** Quantos decks recentes mostrar no atalho "Continue de onde parou". */
const RECENT = 3;

/**
 * Página inicial: apresenta o Archivist em poucas linhas, com os caminhos
 * principais (montar um deck, explorar o catálogo), um atalho para os decks
 * alterados por último (quando existem) e o que o site oferece. Para quem já
 * tem decks, a apresentação encolhe e os decks recentes vêm logo no início.
 */
export function Home() {
  const { m, dateTime } = useI18n();
  const t = m.home;
  const { phase, records } = useDeckList();
  const { canInstall } = usePwa();
  const [creating, setCreating] = useState(false);
  // Sem nenhum deck, o caminho é criar o primeiro; com decks, ir para a lista.
  const noDecks = phase === 'ready' && records.length === 0;
  const recent = records
    .flatMap((record): Deck[] => (record.kind === 'deck' ? [record.deck] : []))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    .slice(0, RECENT);

  // Quem já tem decks: apresentação compacta, decks recentes à vista e a lista do que o
  // site oferece recolhida (ela é para quem chega pela primeira vez).
  const returning = recent.length > 0;
  const features = (
    <ul className="home__features">
      {t.features.map((feature, i) => (
        <li key={feature.title} className="home__feature">
          <span className="home__feature-icon" aria-hidden="true">
            {FEATURE_ICONS[i]}
          </span>
          <h4>{feature.title}</h4>
          <p>{feature.text}</p>
        </li>
      ))}
    </ul>
  );

  return (
    <div className={returning ? 'home home--returning' : 'home'}>
      <section className="home__hero" aria-labelledby="home-title">
        <BrandMark className="home__mark" />
        <h2 id="home-title" className="home__title">
          {t.title}
        </h2>
        <p className="home__tagline">{t.tagline}</p>
        {!returning && <p className="home__lead">{t.lead}</p>}
        <div className="home__actions">
          {noDecks ? (
            <button type="button" className="button home__cta" onClick={() => setCreating(true)}>
              {m.deckList.newDeck}
            </button>
          ) : (
            <a className="button home__cta" href={routeHref({ name: 'decks' })}>
              {t.yourDecks}
            </a>
          )}
          <a className="button button--secondary home__cta" href={routeHref({ name: 'catalog' })}>
            {t.browseCatalog}
          </a>
          <a className="button button--secondary home__cta" href={routeHref({ name: 'tierlists' })}>
            {t.tierlists}
          </a>
          {canInstall && (
            <button
              type="button"
              className="button button--secondary home__cta"
              onClick={() => void installApp()}
            >
              {m.pwa.install}
            </button>
          )}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="home__recent" aria-labelledby="home-recent">
          <h3 id="home-recent" className="home__recent-title">
            {t.recentTitle}
          </h3>
          <ul className="home__recent-list">
            {recent.map((deck) => (
              <li key={deck.id}>
                <a className="home__recent-item" href={routeHref({ name: 'deck', id: deck.id })}>
                  <span className="home__recent-name">{deck.name}</span>
                  <span className="muted small">{t.updated(dateTime(deck.updatedAt))}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {returning ? (
        <details className="home__more">
          <summary className="home__features-title">{t.featuresTitle}</summary>
          {features}
        </details>
      ) : (
        <section aria-labelledby="home-features">
          <h3 id="home-features" className="home__features-title">
            {t.featuresTitle}
          </h3>
          {features}
        </section>
      )}

      <p className="home__fan muted small">{t.fanNote}</p>
      <CreateDeckDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function Icon({ children }: { readonly children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Na ordem de `m.home.features`. */
const FEATURE_ICONS: readonly ReactNode[] = [
  <CatalogIcon key="catalog" />,
  <Icon key="validate">
    <path d="M12 3l7 3v5c0 4.4-3 8.2-7 10-4-1.8-7-5.6-7-10V6l7-3z" />
    <path d="M8.8 12.2l2.2 2.2 4.4-4.6" />
  </Icon>,
  <Icon key="exchange">
    <path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" />
  </Icon>,
  <Icon key="stats">
    <path d="M5 20V12M10 20V6M15 20v-9M20 20V9M3 20h18" />
  </Icon>,
  <WantlistIcon key="wantlist" />,
  <Icon key="sync">
    <path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 7.97" />
    <path d="M12 12v8M9 17l3 3 3-3" />
  </Icon>,
];
