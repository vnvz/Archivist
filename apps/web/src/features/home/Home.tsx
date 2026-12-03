import { useState } from 'react';
import type { Binder, Deck, Tierlist, Wantlist } from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { routeHref } from '../../routing';
import { CreateDeckDialog } from '../decks/DeckList';
import { useDeckList } from '../decks/useDeckList';
import { useTierlistList } from '../tierlists/useTierlistList';
import { useWantlistList } from '../wantlists/useWantlistList';
import { useBinderList } from '../binders/useBinderList';
import { installApp, usePwa } from '../../pwa/register';
import { HUB_DECKS, HUB_LISTS, HomeHub } from './HomeHub';
import { HomeIntro } from './HomeIntro';
import { useHiddenByDeletion } from '../../ui/pending-deletion';

const byUpdated = (a: { updatedAt: string }, b: { updatedAt: string }) =>
  b.updatedAt.localeCompare(a.updatedAt);

/**
 * Página inicial. Quem chega pela primeira vez (nada salvo) vê a apresentação do
 * Archivist: o que é, os caminhos principais e o que o site oferece. Quem já tem
 * decks, wantlists, binders ou tierlists (neste navegador ou sincronizados pela conta) vê
 * um hub com o que estava fazendo em cada seção (`HomeHub`).
 */
export function Home() {
  const { m } = useI18n();
  const t = m.home;
  const decks = useDeckList();
  const wantlists = useWantlistList();
  const tierlists = useTierlistList();
  const binders = useBinderList();
  const hiddenByDeletion = useHiddenByDeletion();
  const { canInstall } = usePwa();
  const [creating, setCreating] = useState(false);

  const recentDecks = decks.records
    .filter((r) => !hiddenByDeletion.has(r.kind === 'deck' ? r.deck.id : r.id))
    .flatMap((record): Deck[] => (record.kind === 'deck' ? [record.deck] : []))
    .sort(byUpdated)
    .slice(0, HUB_DECKS);
  const recentWantlists = wantlists.records
    .filter((r) => !hiddenByDeletion.has(r.kind === 'wantlist' ? r.wantlist.id : r.id))
    .flatMap((record): Wantlist[] => (record.kind === 'wantlist' ? [record.wantlist] : []))
    .slice(0, HUB_LISTS);
  const recentBinders = binders.records
    .filter((r) => !hiddenByDeletion.has(r.kind === 'binder' ? r.binder.id : r.id))
    .flatMap((record): Binder[] => (record.kind === 'binder' ? [record.binder] : []))
    .slice(0, HUB_LISTS);
  const recentTierlists = tierlists.records
    .filter((r) => !hiddenByDeletion.has(r.kind === 'tierlist' ? r.tierlist.id : r.id))
    .flatMap((record): Tierlist[] => (record.kind === 'tierlist' ? [record.tierlist] : []))
    .slice(0, HUB_LISTS);

  // Enquanto as listas carregam, nada: evita piscar a apresentação para quem tem decks.
  const loading = [decks, wantlists, binders, tierlists].some((list) => list.phase === 'loading');
  const hub =
    recentDecks.length + recentWantlists.length + recentBinders.length + recentTierlists.length > 0;

  const newDeck = (
    <button type="button" className="button home__cta" onClick={() => setCreating(true)}>
      {m.deckList.newDeck}
    </button>
  );
  const install = canInstall && (
    <button
      type="button"
      className="button button--secondary home__cta"
      onClick={() => void installApp()}
    >
      {m.pwa.install}
    </button>
  );

  return (
    <div className={hub ? 'home home--hub' : 'home'} aria-busy={loading || undefined}>
      {loading ? null : hub ? (
        <HomeHub
          decks={recentDecks}
          wantlists={recentWantlists}
          binders={recentBinders}
          tierlists={recentTierlists}
          actions={
            <>
              {newDeck}
              <a
                className="button button--secondary home__cta"
                href={routeHref({ name: 'import' })}
              >
                {t.importDeck}
              </a>
              <a
                className="button button--secondary home__cta"
                href={routeHref({ name: 'catalog' })}
              >
                {t.browseCatalog}
              </a>
              {install}
            </>
          }
        />
      ) : (
        <HomeIntro
          actions={
            <>
              {newDeck}
              <a
                className="button button--secondary home__cta"
                href={routeHref({ name: 'catalog' })}
              >
                {t.browseCatalog}
              </a>
              {install}
            </>
          }
          closing={
            <>
              {newDeck}
              <a
                className="button button--secondary home__cta"
                href={routeHref({ name: 'import' })}
              >
                {t.importDeck}
              </a>
            </>
          }
        />
      )}

      <p className="home__fan muted small">{t.fanNote}</p>
      <CreateDeckDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
