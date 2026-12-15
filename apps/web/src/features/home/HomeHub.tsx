import { useMemo, type ReactNode } from 'react';
import {
  allTierItems,
  countTierItems,
  countBinderCards,
  countBinderUnique,
  countWants,
  getDefaultEdition,
  type Binder,
  type Deck,
  type Tierlist,
  type Wantlist,
} from '@ga-deckbuilder/core';
import { useAccount } from '../../account/account';
import { callNumber } from '../decks/call-number';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { routeHref, type Route } from '../../routing';
import { BannerArt } from '../../ui/BannerArt';
import { editionImageUrl } from '../catalog-browser/format';
import { deckChampion } from '../decks/deck-champion';
import { elementAccent } from '../stats/element-colors';

/** Quantos itens de cada seção o hub mostra (o resto fica a um clique, em "Todos"). */
export const HUB_DECKS = 4;
export const HUB_LISTS = 3;

/**
 * Página inicial de quem já usa o site: um painel com o que a pessoa estava
 * fazendo (decks, wantlists, binders e tierlists alterados por último) e atalhos para
 * começar algo novo. A apresentação do site fica para quem chega pela primeira vez.
 */
export function HomeHub(props: {
  readonly decks: readonly Deck[];
  readonly wantlists: readonly Wantlist[];
  readonly binders: readonly Binder[];
  readonly tierlists: readonly Tierlist[];
  readonly actions: ReactNode;
}) {
  const { m } = useI18n();
  const t = m.home;
  const account = useAccount();
  // Só o primeiro nome: a saudação é curta.
  const firstName =
    account.status === 'signed-in' ? (account.user?.name.split(/\s+/)[0] ?? '') : '';

  return (
    <>
      <section className="hub__intro" aria-labelledby="home-title">
        <div className="hub__greeting">
          <h2 id="home-title" className="hub__title">
            {firstName ? t.hubGreetingName(firstName) : t.hubGreeting}
          </h2>
          <p className="muted">{t.hubLead}</p>
        </div>
        <div className="home__actions hub__actions">{props.actions}</div>
      </section>

      <HubSection
        id="hub-decks"
        title={m.app.navDecks}
        all={{ name: 'decks' }}
        allLabel={t.seeAllDecks}
        empty={props.decks.length === 0 ? t.noDecks : null}
      >
        <ul className="hub__decks">
          {props.decks.map((deck) => (
            <HubDeck key={deck.id} deck={deck} />
          ))}
        </ul>
      </HubSection>

      <div className="hub__lists">
        <HubSection
          id="hub-wantlists"
          title={m.app.navWantlists}
          all={{ name: 'wantlists' }}
          allLabel={props.wantlists.length > 0 ? t.seeAllWantlists : t.createWantlist}
          empty={props.wantlists.length === 0 ? t.noWantlists : null}
        >
          <ul className="hub__rows">
            {props.wantlists.map((wantlist) => (
              <HubWantlist key={wantlist.id} wantlist={wantlist} />
            ))}
          </ul>
        </HubSection>
        <HubSection
          id="hub-binders"
          title={m.app.navBinders}
          all={{ name: 'binders' }}
          allLabel={props.binders.length > 0 ? t.seeAllBinders : t.createBinder}
          empty={props.binders.length === 0 ? t.noBinders : null}
        >
          <ul className="hub__rows">
            {props.binders.map((binder) => (
              <HubBinder key={binder.id} binder={binder} />
            ))}
          </ul>
        </HubSection>
        <HubSection
          id="hub-tierlists"
          title={m.app.navTierlists}
          all={{ name: 'tierlists' }}
          allLabel={props.tierlists.length > 0 ? t.seeAllTierlists : t.createTierlist}
          empty={props.tierlists.length === 0 ? t.noTierlists : null}
        >
          <ul className="hub__rows">
            {props.tierlists.map((tierlist) => (
              <HubTierlist key={tierlist.id} tierlist={tierlist} />
            ))}
          </ul>
        </HubSection>
      </div>
    </>
  );
}

function HubSection(props: {
  readonly id: string;
  readonly title: string;
  readonly all: Route;
  readonly allLabel: string;
  /** Texto da seção vazia; `null` mostra os itens. */
  readonly empty: string | null;
  readonly children: ReactNode;
}) {
  return (
    <section className="hub__section" aria-labelledby={props.id}>
      <div className="hub__section-header">
        <h3 id={props.id} className="section-title">
          {props.title}
        </h3>
        <a className="hub__all" href={routeHref(props.all)}>
          {props.allLabel}
          <span aria-hidden="true"> →</span>
        </a>
      </div>
      {props.empty === null ? props.children : <p className="muted hub__empty">{props.empty}</p>}
    </section>
  );
}

/** Deck recente: o mesmo cartão da lista de decks, sem as ações (o cartão todo abre o deck). */
function HubDeck({ deck }: { readonly deck: Deck }) {
  const { data } = useCatalogContext();
  const { m, dateTime } = useI18n();
  const champion = useMemo(() => deckChampion(deck, data), [deck, data]);
  return (
    <li className="deck-card hub-card catalog-card" style={elementAccent(champion?.elements ?? [])}>
      <div className="deck-card__banner">
        <BannerArt imageUrl={champion?.imageUrl} />
      </div>
      <div className="deck-card__body">
        <p className="catalog-card__call" aria-hidden="true">
          {callNumber(deck, champion?.name)}
        </p>
        <a className="deck-card__name" href={routeHref({ name: 'deck', id: deck.id })}>
          {deck.name}
        </a>
        <p className="deck-card__champion small">
          {champion
            ? [champion.name, champion.classes].filter(Boolean).join(' · ')
            : m.deckList.noChampion}
        </p>
        <p className="muted small hub-card__date">{m.deckList.changed(dateTime(deck.updatedAt))}</p>
        <span className="catalog-card__hole" aria-hidden="true" />
      </div>
    </li>
  );
}

function HubRow(props: {
  readonly href: string;
  readonly imageUrl: string | null;
  readonly name: string;
  readonly detail: string;
  readonly updatedAt: string;
}) {
  const { m, dateTime } = useI18n();
  return (
    <li>
      <a className="hub-row" href={props.href}>
        <span className="hub-row__art">
          <BannerArt imageUrl={props.imageUrl} />
        </span>
        <span className="hub-row__text">
          <span className="hub-row__name">{props.name}</span>
          <span className="muted small">
            {props.detail} · {m.deckList.changed(dateTime(props.updatedAt))}
          </span>
        </span>
      </a>
    </li>
  );
}

function HubWantlist({ wantlist }: { readonly wantlist: Wantlist }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const first = wantlist.entries
    .map((e) => ({ e, card: data?.byId.get(e.cardId) }))
    .find((x) => x.card);
  const imageUrl =
    first?.card && data
      ? editionImageUrl(
          data.imageBaseUrl,
          first.card.editions.find((ed) => ed.id === first.e.editionId) ??
            getDefaultEdition(first.card),
        )
      : null;
  return (
    <HubRow
      href={routeHref({ name: 'wantlist', id: wantlist.id })}
      imageUrl={imageUrl}
      name={wantlist.name}
      detail={m.wantlists.counts(countWants(wantlist), wantlist.entries.length)}
      updatedAt={wantlist.updatedAt}
    />
  );
}

function HubBinder({ binder }: { readonly binder: Binder }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const first = binder.entries
    .map((e) => ({ e, card: data?.byId.get(e.cardId) }))
    .find((x) => x.card);
  const imageUrl =
    first?.card && data
      ? editionImageUrl(
          data.imageBaseUrl,
          first.card.editions.find((ed) => ed.id === first.e.editionId) ??
            getDefaultEdition(first.card),
        )
      : null;
  return (
    <HubRow
      href={routeHref({ name: 'binder', id: binder.id })}
      imageUrl={imageUrl}
      name={binder.name}
      detail={m.binders.counts(countBinderCards(binder), countBinderUnique(binder))}
      updatedAt={binder.updatedAt}
    />
  );
}

function HubTierlist({ tierlist }: { readonly tierlist: Tierlist }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const firstCard = allTierItems(tierlist)
    .map((item) => data?.byId.get(item.cardId))
    .find(Boolean);
  const imageUrl =
    firstCard && data ? editionImageUrl(data.imageBaseUrl, getDefaultEdition(firstCard)) : null;
  const total = countTierItems(tierlist);
  return (
    <HubRow
      href={routeHref({ name: 'tierlist', id: tierlist.id })}
      imageUrl={imageUrl}
      name={tierlist.name}
      detail={m.tierlists.counts(total - tierlist.unranked.length, total)}
      updatedAt={tierlist.updatedAt}
    />
  );
}
