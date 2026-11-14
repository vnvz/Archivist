import { useEffect } from 'react';
import { CatalogProvider } from './catalog/CatalogContext';
import { CatalogStatus } from './catalog/CatalogStatus';
import { CatalogBrowser } from './features/catalog-browser/CatalogBrowser';
import { DeckEditor } from './features/deck-editor/DeckEditor';
import { DeckList } from './features/decks/DeckList';
import { ImportDeck } from './features/import/ImportDeck';
import { parseRoute, routeHref, useHash, type Route } from './routing';
import { requestPersistentStorage } from './services';

export function App() {
  const route = parseRoute(useHash());

  useEffect(requestPersistentStorage, []);

  return (
    <CatalogProvider>
      <a className="skip-link" href="#main">
        Pular para o conteúdo
      </a>
      <header className="app-header">
        <h1 className="brand">
          Grand Archive <span>Deckbuilder</span>
        </h1>
        <nav className="app-nav" aria-label="Principal">
          <NavLink to={{ name: 'decks' }} active={route.name !== 'catalog'}>
            Decks
          </NavLink>
          <NavLink to={{ name: 'catalog' }} active={route.name === 'catalog'}>
            Catálogo
          </NavLink>
        </nav>
        <CatalogStatus />
      </header>
      <main id="main" className="app-main" tabIndex={-1}>
        {route.name === 'catalog' && <CatalogBrowser />}
        {route.name === 'decks' && <DeckList />}
        {route.name === 'import' && <ImportDeck key={route.into ?? ''} into={route.into ?? null} />}
        {route.name === 'deck' && <DeckEditor key={route.id} id={route.id} />}
      </main>
      <footer className="app-footer muted small">
        <p>Dados de cartas e imagens: API oficial de Grand Archive (api.gatcg.com).</p>
        <p>Projeto de fã, não oficial.</p>
      </footer>
    </CatalogProvider>
  );
}

function NavLink(props: { to: Route; active: boolean; children: string }) {
  return (
    <a
      className="app-nav__link"
      href={routeHref(props.to)}
      aria-current={props.active ? 'page' : undefined}
    >
      {props.children}
    </a>
  );
}
