import { CatalogProvider } from './catalog/CatalogContext';
import { CatalogStatus } from './catalog/CatalogStatus';
import { CatalogBrowser } from './features/catalog-browser/CatalogBrowser';

export function App() {
  return (
    <CatalogProvider>
      <a className="skip-link" href="#main">
        Pular para o conteúdo
      </a>
      <header className="app-header">
        <h1 className="brand">
          Grand Archive <span>Deckbuilder</span>
        </h1>
        <CatalogStatus />
      </header>
      <main id="main" className="app-main">
        <CatalogBrowser />
      </main>
      <footer className="app-footer muted small">
        <p>Dados de cartas e imagens: API oficial de Grand Archive (api.gatcg.com).</p>
        <p>Projeto de fã, não oficial.</p>
      </footer>
    </CatalogProvider>
  );
}
