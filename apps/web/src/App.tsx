import { useEffect } from 'react';
import { CatalogProvider } from './catalog/CatalogContext';
import { CatalogStatus } from './catalog/CatalogStatus';
import { CatalogBrowser } from './features/catalog-browser/CatalogBrowser';
import { DeckEditor } from './features/deck-editor/DeckEditor';
import { DeckList } from './features/decks/DeckList';
import { ImportDeck } from './features/import/ImportDeck';
import { parseRoute, routeHref, useHash, type Route } from './routing';
import { requestPersistentStorage } from './services';
import { BrandMark } from './ui/BrandMark';
import { useI18n } from './i18n/store';
import { LanguageSelect } from './ui/LanguageSelect';
import { ThemeToggle } from './ui/ThemeToggle';
import { useDocumentTitle } from './ui/useDocumentTitle';

export function App() {
  const route = parseRoute(useHash());
  const { m, locale } = useI18n();

  useEffect(requestPersistentStorage, []);
  // O editor define o próprio título (nome do deck); `undefined` deixa o título com ele.
  const titles = {
    decks: m.deckList.title,
    catalog: m.app.navCatalog,
    import: m.importer.title,
    deck: undefined,
  };
  useDocumentTitle(titles[route.name]);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <CatalogProvider>
      {/* As rotas usam o hash: seguir "#main" trocaria de tela. Move só o foco. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {m.app.skipLink}
      </a>
      <header className="app-header">
        <h1 className="brand">
          <BrandMark className="brand__mark" />
          <span className="brand__text">
            Grand Archive <span>Deckbuilder</span>
          </span>
        </h1>
        <nav className="app-nav" aria-label={m.app.navLabel}>
          <NavLink to={{ name: 'decks' }} active={route.name !== 'catalog'}>
            {m.app.navDecks}
          </NavLink>
          <NavLink to={{ name: 'catalog' }} active={route.name === 'catalog'}>
            {m.app.navCatalog}
          </NavLink>
        </nav>
        <div className="app-header__end">
          <CatalogStatus />
          <LanguageSelect />
          <ThemeToggle />
        </div>
      </header>
      <main id="main" className="app-main" tabIndex={-1}>
        {route.name === 'catalog' && <CatalogBrowser />}
        {route.name === 'decks' && <DeckList />}
        {route.name === 'import' && <ImportDeck key={route.into ?? ''} into={route.into ?? null} />}
        {route.name === 'deck' && <DeckEditor key={route.id} id={route.id} />}
      </main>
      <footer className="app-footer muted small">
        <p>{m.app.footerData}</p>
        <p>{m.app.footerFan}</p>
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
