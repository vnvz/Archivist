import { Suspense, useEffect, useRef, type ReactNode } from 'react';
import { initAccount } from './account/account';
import { AccountMenu } from './account/AccountMenu';
import { CatalogProvider } from './catalog/CatalogContext';
import { PricesProvider } from './prices/PricesContext';
import { CatalogStatus } from './catalog/CatalogStatus';
import { CatalogBrowser } from './features/catalog-browser/CatalogBrowser';
import { DeckEditor } from './features/deck-editor/DeckEditor';
import { DeckList } from './features/decks/DeckList';
import { Home } from './features/home/Home';
import { SharedDeck } from './features/share/SharedDeck';
import { FeedbackDialog } from './features/feedback/FeedbackDialog';
import { openFeedback } from './features/feedback/feedback-store';
import { MovedNotice } from './pwa/MovedNotice';
import { UpdateToast } from './pwa/UpdateToast';
import { ImportDeck } from './features/import/ImportDeck';
import type { WantAddMode } from './features/wantlists/AddToWantlist';
import type { BinderAddMode } from './features/binders/AddToBinder';
import { WantlistEditor } from './features/wantlists/WantlistEditor';
import { WantlistList } from './features/wantlists/WantlistList';
import { parseRoute, routeHref, useHash, type Route } from './routing';
import { requestPersistentStorage } from './services';
import { BrandMark } from './ui/BrandMark';
import { useNavLens } from './ui/nav-lens';
import { useRunningHeadText } from './ui/running-head';
import { Sparkle } from './ui/Ornaments';
import {
  BinderIcon,
  CatalogIcon,
  CounterIcon,
  DecksIcon,
  TierlistIcon,
  TournamentIcon,
  WantlistIcon,
} from './ui/icons';
import { lazyNamed } from './ui/lazy';
import { useI18n } from './i18n/store';
import { LanguageSelect } from './ui/LanguageSelect';
import { ThemeMenu } from './ui/ThemeMenu';
import { useDocumentTitle } from './ui/useDocumentTitle';
import { appRelease } from './version';
import { DeletionToast } from './ui/DeletionToast';
import { ShortcutsButton } from './ui/ShortcutsDialog';
import { isUsagePage, track } from './usage/usage';

// Telas pouco usadas em arquivos separados: só baixam quando a pessoa abre a rota.
const DamageCounter = lazyNamed(
  () => import('./features/damage-counter/DamageCounter'),
  'DamageCounter',
);
const PrintPage = lazyNamed(() => import('./features/print/PrintPage'), 'PrintPage');
const TournamentList = lazyNamed(
  () => import('./features/tournaments/TournamentList'),
  'TournamentList',
);
const TournamentEditor = lazyNamed(
  () => import('./features/tournaments/TournamentEditor'),
  'TournamentEditor',
);
const BinderList = lazyNamed(() => import('./features/binders/BinderList'), 'BinderList');
const BinderEditor = lazyNamed(() => import('./features/binders/BinderEditor'), 'BinderEditor');
const TierlistList = lazyNamed(() => import('./features/tierlists/TierlistList'), 'TierlistList');
const TierlistEditor = lazyNamed(
  () => import('./features/tierlists/TierlistEditor'),
  'TierlistEditor',
);
const BackupPage = lazyNamed(() => import('./features/backup/BackupPage'), 'BackupPage');
const AdminPage = lazyNamed(() => import('./features/admin/AdminPage'), 'AdminPage');
const MetagamePage = lazyNamed(() => import('./features/metagame/MetagamePage'), 'MetagamePage');
const SharedTierlist = lazyNamed(
  () => import('./features/tierlists/SharedTierlist'),
  'SharedTierlist',
);

/** No catálogo, o detalhe da carta adiciona a uma wantlist salva. */
const WANT_PICK: WantAddMode = { kind: 'pick' };
/** E a um binder salvo (coleção pessoal). */
const BINDER_PICK: BinderAddMode = { kind: 'pick' };

export function App() {
  const route = parseRoute(useHash());
  const { m, locale } = useI18n();

  useEffect(requestPersistentStorage, []);
  useEffect(initAccount, []);
  // O editor define o próprio título (nome do deck); `undefined` deixa o título com ele.
  const titles = {
    home: null, // só "Archivist"
    decks: m.deckList.title,
    catalog: m.app.navCatalog,
    import: m.importer.title,
    deck: undefined,
    wantlists: m.wantlists.title,
    binders: m.binders.title,
    binder: undefined, // a tela usa o nome do binder
    wantlist: undefined,
    share: undefined, // a tela usa o nome do deck
    feedback: null,
    admin: m.admin.title,
    metagame: m.metagame.title,
    counter: undefined, // a tela define o próprio título
    backup: m.backup.title,
    print: undefined, // a tela usa o nome do deck
    tierlists: m.tierlists.title,
    tournaments: m.tournaments.title,
    tournament: undefined, // a tela usa o nome do torneio
    tierlist: undefined, // a tela usa o nome da tierlist
    'tierlist-share': undefined,
  };
  useDocumentTitle(titles[route.name]);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Uma contagem anônima por tela aberta (docs/ADMIN.md); a administração não entra na conta.
  const screen = routeHref(route);
  useEffect(() => {
    if (isUsagePage(route.name)) track('page_view', route.name);
    // `screen` muda ao abrir outro deck; só o nome da tela é enviado (nunca o id).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  // `#/feedback` (link das páginas de privacidade e termos): abre o formulário sobre a
  // página inicial. `replace` não deixa a rota no histórico (Voltar não reabre o diálogo).
  const feedbackRoute = route.name === 'feedback';
  useEffect(() => {
    if (!feedbackRoute) return;
    openFeedback();
    window.location.replace('#/');
  }, [feedbackRoute]);

  // Altura do cabeçalho (fixo no topo no desktop) em `--header-h`, para os painéis
  // que também ficam fixos ao rolar começarem logo abaixo dele.
  const header = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  useNavLens(nav, route.name);
  const runningHead = useRunningHeadText();
  useEffect(() => {
    const element = header.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const update = () => root.style.setProperty('--header-h', `${element.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--header-h');
    };
  }, []);

  return (
    <CatalogProvider>
      <PricesProvider>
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
        <MovedNotice />
        <header className="app-header" ref={header} data-running={runningHead ? '' : undefined}>
          <h1 className="brand">
            <a
              className="brand__link"
              href={routeHref({ name: 'home' })}
              aria-current={route.name === 'home' ? 'page' : undefined}
            >
              <BrandMark className="brand__mark" />
              <span className="brand__text">Archivist</span>
            </a>
          </h1>
          {runningHead && (
            <p className="running-head" aria-hidden="true">
              {runningHead}
            </p>
          )}
          <nav className="app-nav" aria-label={m.app.navLabel} ref={nav}>
            <NavLink
              to={{ name: 'decks' }}
              active={
                route.name === 'decks' ||
                route.name === 'deck' ||
                route.name === 'import' ||
                route.name === 'print' ||
                route.name === 'backup'
              }
              icon={<DecksIcon />}
            >
              {m.app.navDecks}
            </NavLink>
            <NavLink
              to={{ name: 'catalog' }}
              active={route.name === 'catalog'}
              icon={<CatalogIcon />}
            >
              {m.app.navCatalog}
            </NavLink>
            <NavLink
              to={{ name: 'wantlists' }}
              active={route.name === 'wantlists' || route.name === 'wantlist'}
              icon={<WantlistIcon />}
            >
              {m.app.navWantlists}
            </NavLink>
            {/* Só no desktop: a barra do celular será reformulada à parte (spec 12 §2.1). */}
            <NavLink
              to={{ name: 'binders' }}
              active={route.name === 'binders' || route.name === 'binder'}
              icon={<BinderIcon />}
              className="app-nav__link--desktop"
            >
              {m.app.navBinders}
            </NavLink>
            <NavLink
              to={{ name: 'tierlists' }}
              active={
                route.name === 'tierlists' ||
                route.name === 'tierlist' ||
                route.name === 'tierlist-share'
              }
              icon={<TierlistIcon />}
              className="app-nav__link--desktop"
            >
              {m.app.navTierlists}
            </NavLink>
            {/* No celular, Torneios ocupa o lugar de Tierlists na barra de abas (mobile-nav.css). */}
            <NavLink
              to={{ name: 'tournaments' }}
              active={route.name === 'tournaments' || route.name === 'tournament'}
              icon={<TournamentIcon />}
            >
              {m.app.navTournaments}
            </NavLink>
            {/* Só no celular (styles/mobile-nav.css, mesmo breakpoint da barra de abas); a rota abre em qualquer tela. */}
            <NavLink
              to={{ name: 'counter' }}
              active={route.name === 'counter'}
              icon={<CounterIcon />}
              className="app-nav__link--phone"
            >
              {m.app.navCounter}
            </NavLink>
          </nav>
          <div className="app-header__end">
            <CatalogStatus />
            <LanguageSelect />
            <ShortcutsButton />
            <ThemeMenu />
            <AccountMenu />
          </div>
        </header>
        <main id="main" className="app-main" tabIndex={-1}>
          <Suspense
            fallback={
              <p className="muted route-loading" role="status">
                {m.common.loading}
              </p>
            }
          >
            {(route.name === 'home' || route.name === 'feedback') && <Home />}
            {route.name === 'share' && <SharedDeck key={route.code} code={route.code} />}
            {route.name === 'catalog' && <CatalogBrowser want={WANT_PICK} binder={BINDER_PICK} />}
            {route.name === 'decks' && <DeckList />}
            {route.name === 'import' && (
              <ImportDeck key={route.into ?? ''} into={route.into ?? null} />
            )}
            {route.name === 'deck' && <DeckEditor key={route.id} id={route.id} />}
            {route.name === 'wantlists' && <WantlistList />}
            {route.name === 'wantlist' && <WantlistEditor key={route.id} id={route.id} />}
            {route.name === 'binders' && <BinderList />}
            {route.name === 'binder' && <BinderEditor key={route.id} id={route.id} />}
            {route.name === 'counter' && <DamageCounter />}
            {route.name === 'backup' && <BackupPage />}
            {route.name === 'tierlists' && <TierlistList />}
            {route.name === 'tournaments' && <TournamentList />}
            {route.name === 'tournament' && <TournamentEditor key={route.id} id={route.id} />}
            {route.name === 'tierlist' && <TierlistEditor key={route.id} id={route.id} />}
            {route.name === 'tierlist-share' && (
              <SharedTierlist key={route.code} code={route.code} />
            )}
            {route.name === 'admin' && <AdminPage />}
            {route.name === 'metagame' && <MetagamePage />}
            {route.name === 'print' && <PrintPage key={routeHref(route)} source={route.source} />}
          </Suspense>
        </main>
        <UpdateToast />
        <DeletionToast />
        <FeedbackDialog route={route} />
        <footer className={route.name === 'home' ? 'app-footer app-footer--full' : 'app-footer'}>
          {/* Só na página inicial: mapa do site e o colofão; nas outras telas, a faixa fina. */}
          {route.name === 'home' && <SiteMap />}
          <div className="app-footer__inner">
            {/* Na inicial, o aviso completo de projeto de fã (antes repetido acima do rodapé). */}
            <p className="app-footer__about">
              {route.name === 'home' ? m.home.fanNote : `${m.app.footerFan} ${m.app.footerData}`}
            </p>
            <p className="app-footer__meta">
              <a href="/privacy.html">{m.app.privacy}</a>
              <span className="app-footer__sep" aria-hidden="true">
                ·
              </span>
              <a href="/terms.html">{m.app.terms}</a>
              <span className="app-footer__sep" aria-hidden="true">
                ·
              </span>
              <button type="button" className="link-button" onClick={() => openFeedback()}>
                {m.app.feedback}
              </button>
              <span className="app-footer__sep" aria-hidden="true">
                ·
              </span>
              <span className="app-footer__version">{m.app.version(appRelease())}</span>
            </p>
          </div>
          {route.name === 'home' && (
            <p className="app-footer__colophon">
              <Sparkle className="app-footer__device" />
              {m.app.colophon(romanYear(new Date().getFullYear()))}
            </p>
          )}
        </footer>
      </PricesProvider>
    </CatalogProvider>
  );
}

/** Ano em algarismos romanos, para o colofão (ex.: 2026 → MMXXVI). */
function romanYear(year: number): string {
  const numerals: readonly [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let rest = year;
  let out = '';
  for (const [value, symbol] of numerals) {
    while (rest >= value) {
      out += symbol;
      rest -= value;
    }
  }
  return out;
}

/** Mapa do site no rodapé da página inicial: a marca e as seções em três colunas. */
function SiteMap() {
  const { m } = useI18n();
  const columns: readonly { title: string; links: readonly [Route, string][] }[] = [
    {
      title: m.app.footerBuild,
      links: [
        [{ name: 'decks' }, m.app.navDecks],
        [{ name: 'catalog' }, m.app.navCatalog],
        [{ name: 'import' }, m.home.importDeck],
      ],
    },
    {
      title: m.app.footerCollect,
      links: [
        [{ name: 'wantlists' }, m.app.navWantlists],
        [{ name: 'binders' }, m.app.navBinders],
      ],
    },
    {
      title: m.app.footerPlay,
      links: [
        [{ name: 'tierlists' }, m.app.navTierlists],
        [{ name: 'tournaments' }, m.app.navTournaments],
        [{ name: 'counter' }, m.app.navCounter],
      ],
    },
  ];
  return (
    <div className="site-map">
      <p className="site-map__brand">
        <BrandMark className="site-map__mark" />
        <span className="site-map__name">Archivist</span>
        <span className="site-map__tagline">{m.home.eyebrow}</span>
      </p>
      <nav className="site-map__nav" aria-label={m.app.footerSiteMap}>
        {columns.map((column) => (
          <div key={column.title} className="site-map__column">
            <p className="site-map__title">{column.title}</p>
            <ul className="site-map__links">
              {column.links.map(([to, label]) => (
                <li key={label}>
                  <a href={routeHref(to)}>{label}</a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}

/** Link da navegação; o ícone só aparece na barra de abas do celular. */
function NavLink(props: {
  to: Route;
  active: boolean;
  icon: ReactNode;
  children: string;
  className?: string;
}) {
  return (
    <a
      className={props.className ? `app-nav__link ${props.className}` : 'app-nav__link'}
      href={routeHref(props.to)}
      aria-current={props.active ? 'page' : undefined}
    >
      <span className="app-nav__icon">{props.icon}</span>
      <span className="app-nav__label">{props.children}</span>
    </a>
  );
}
