import { useLayoutEffect, useRef, useState } from 'react';
import {
  getDefaultEdition,
  getFormatLimit,
  resolveImageUrl,
  type CardEdition,
  type CatalogCard,
  type EditionId,
} from '@ga-deckbuilder/core';
import type { CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { CardImage } from '../../ui/CardImage';
import { usePointerLight } from '../../ui/pointer-light';
import { elementAccent } from '../stats/element-colors';
import type { DeckAddOptions } from './CatalogBrowser';
import { AddToMenu } from './AddToMenu';
import { AddToWantlist, type WantAddMode } from '../wantlists/AddToWantlist';
import { AddToBinder, useBinderCount, type BinderAddMode } from '../binders/AddToBinder';
import { PriceBlock } from '../prices/PriceBlock';
import { ownCloseHandler } from '../../ui/dialog-events';
import {
  editionImageUrl,
  formatCost,
  formatDate,
  formatList,
  formatSpeed,
  formatSubtype,
  rarityLabel,
} from './format';

interface CardDetailDialogProps {
  readonly card: CatalogCard | null;
  readonly data: CatalogData;
  readonly onClose: () => void;
  readonly deck?: DeckAddOptions | undefined;
  /** Presente quando o diálogo foi aberto a partir de uma entrada do deck. */
  readonly entry?: DeckEntryEdition | undefined;
  /**
   * Edição em que o detalhe abre quando não vem de uma entrada do deck (ex.: a
   * edição exibida na grade do catálogo com filtro de coleção/raridade).
   */
  readonly initialEditionId?: EditionId | null | undefined;
  /** Formulário "Adicionar à wantlist" (catálogo, editores de deck e de wantlist). */
  readonly want?: WantAddMode | undefined;
  /** Formulário "Adicionar ao Binder" (catálogo, editores de deck e de binder). */
  readonly binder?: BinderAddMode | undefined;
}

/** Edição (versão/arte) usada por uma entrada do deck e como trocá-la. */
export interface DeckEntryEdition {
  readonly zoneLabel: string;
  /** `null` = edição padrão do catálogo. */
  readonly editionId: EditionId | null;
  readonly readOnly: boolean;
  readonly onChoose: (editionId: EditionId) => void;
}

/** Diálogo modal nativo (`<dialog>`): foco preso, Esc fecha, clique fora fecha. */
export function CardDetailDialog({
  card,
  data,
  onClose,
  deck,
  entry,
  want,
  binder,
  initialEditionId = null,
}: CardDetailDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  // Layout effect: abre no mesmo commit, para a foto "depois" da carta voando (ui/card-morph.ts)
  // já pegar o diálogo aberto.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (card && !element.open) element.showModal();
    if (!card && element.open) element.close();
  }, [card]);

  return (
    <dialog
      ref={dialog}
      className="card-dialog"
      aria-labelledby="card-detail-title"
      onClose={ownCloseHandler(onClose)}
      onClick={(event) => {
        // Clique no fundo (fora do conteúdo) fecha o diálogo.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      {card && (
        <CardDetail
          key={`${card.id}:${entry?.zoneLabel ?? ''}:${initialEditionId ?? ''}`}
          card={card}
          data={data}
          deck={deck}
          entry={entry}
          want={want}
          binder={binder}
          initialEditionId={initialEditionId}
        />
      )}
    </dialog>
  );
}

function CardDetail({
  card,
  data,
  deck,
  entry,
  want,
  binder,
  initialEditionId,
}: {
  readonly card: CatalogCard;
  readonly data: CatalogData;
  readonly deck: DeckAddOptions | undefined;
  readonly entry: DeckEntryEdition | undefined;
  readonly want: WantAddMode | undefined;
  readonly binder: BinderAddMode | undefined;
  readonly initialEditionId: EditionId | null;
}) {
  // Aberto pelo deck: começa na edição usada pela entrada (se ainda existir no catálogo).
  const entryEdition = entry
    ? (card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card))
    : null;
  // Aberto pelo catálogo: começa na edição exibida na grade (a da coleção filtrada).
  const [edition, setEdition] = useState<CardEdition | null>(
    () =>
      entryEdition ??
      card.editions.find((e) => e.id === initialEditionId) ??
      getDefaultEdition(card),
  );
  const [showBack, setShowBack] = useState(false);
  // A carta ampliada inclina e reflete a luz seguindo o ponteiro.
  const frame = useRef<HTMLDivElement>(null);
  usePointerLight(frame, { maxTilt: 6 });
  const { facets } = data;
  const { m, locale } = useI18n();
  const t = m.card;
  const date = (value: string | null) => formatDate(value, locale);
  const canSwitch = entry !== undefined && card.editions.length > 1;

  const backFace = edition?.otherFaces[0] ?? null;
  const imageUrl =
    showBack && backFace?.imagePath
      ? resolveImageUrl(data.imageBaseUrl, backFace.imagePath)
      : editionImageUrl(data.imageBaseUrl, edition);
  const speed = formatSpeed(card.speed);
  const printedText =
    edition?.effectText && edition.effectText !== card.effectText ? edition.effectText : null;

  // Seletor de edições logo abaixo da imagem: é ele que troca a arte exibida.
  const editionPicker = (
    <div className="card-detail__editions">
      <label className="field">
        <span className="field__label">{t.editions(card.editions.length)}</span>
        <select
          className="edition-select"
          value={edition?.id ?? ''}
          onChange={(event) => {
            const next = card.editions.find((e) => e.id === event.target.value);
            if (!next) return;
            setEdition(next);
            setShowBack(false);
          }}
        >
          {card.editions.map((e) => (
            // Prefixo e número primeiro: é o que sobra visível com o menu fechado.
            <option key={e.id} value={e.id}>
              {e.set.prefix} #{e.collectorNumber} · {e.set.name} · {rarityLabel(facets, e.rarity)}
              {entry && e.id === entryEdition?.id ? ` — ${t.inDeck}` : ''}
            </option>
          ))}
        </select>
      </label>
      {edition && (edition.illustrator || date(edition.set.releaseDate)) && (
        <p className="muted small edition-meta">
          {[edition.illustrator, date(edition.set.releaseDate)].filter(Boolean).join(' · ')}
        </p>
      )}
      {canSwitch && entry && <p className="muted small">{t.editionHint(entry.zoneLabel)}</p>}
      {canSwitch && entry && edition && edition.id !== entryEdition?.id && (
        <button
          type="button"
          className="button edition-use"
          disabled={entry.readOnly}
          onClick={() => entry.onChoose(edition.id)}
        >
          {t.useEdition(entry.zoneLabel)}
        </button>
      )}
    </div>
  );

  const stats: [string, string | number | null][] = [
    [t.statCost, formatCost(card.cost)],
    [t.statLevel, card.level],
    [t.statPower, card.power],
    [t.statLife, card.life],
    [t.statDurability, card.durability],
    [t.statSpeed, speed],
  ];

  return (
    <div className="card-detail" style={elementAccent(card.elements)}>
      <header className="card-detail__header">
        <h2 id="card-detail-title">{card.name}</h2>
        <form method="dialog">
          <button type="submit" className="icon-button" aria-label={m.common.close}>
            ×
          </button>
        </form>
      </header>

      {/*
       * Coluna da carta: imagem, edição e as informações curtas. No desktop fica parada
       * e centralizada; só a coluna de informações (à direita) rola.
       */}
      <div className="card-detail__media">
        <div className="card-detail__art">
          <div className="card-frame" ref={frame}>
            <CardImage
              src={imageUrl}
              alt={showBack && backFace ? backFace.name : card.name}
              loading="eager"
            />
          </div>
        </div>
        {backFace?.imagePath && (
          <button
            type="button"
            className="button button--secondary"
            aria-pressed={showBack}
            onClick={() => setShowBack((v) => !v)}
          >
            {showBack ? t.showFront : t.showBack(backFace.name)}
          </button>
        )}
        {editionPicker}
        <PriceBlock edition={edition} />

        <div className="card-detail__facts card-detail__legality">
          <section aria-labelledby="legality-title">
            <h3 id="legality-title" className="field__label">
              {t.legalityTitle}
            </h3>
            <dl className="stat-list legality-list">
              {facets.formats.map((format) => {
                const limit = getFormatLimit(card, format.value);
                const text =
                  limit === null ? t.noLimitShort : limit === 0 ? t.banned : t.limitedShort(limit);
                return (
                  <div key={format.value} data-banned={limit === 0}>
                    <dt>{format.label}</dt>
                    <dd>{text}</dd>
                  </div>
                );
              })}
            </dl>
            <p className="muted small">{t.legalitySource}</p>
          </section>
        </div>
      </div>

      <div className="card-detail__info">
        {/* Linha de tipo, elemento/classe e atributos: o que se lê primeiro, junto do nome. */}
        <div className="card-detail__facts card-detail__summary">
          <p className="card-detail__types">
            {formatList(card.types, facets.types)}
            {card.subtypes.length > 0 && ` — ${card.subtypes.map(formatSubtype).join(' ')}`}
          </p>
          <p className="muted small">
            {card.elements.length > 0 && t.element(formatList(card.elements, facets.elements))}
            {card.classes.length > 0 && ` · ${t.class(formatList(card.classes, facets.classes))}`}
          </p>

          <dl className="stat-list">
            {stats
              .filter(([, value]) => value !== null)
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
        </div>

        {/* No editor de wantlist, o formulário da wantlist substitui o "Adicionar". */}
        {deck && want?.kind !== 'fixed' && binder?.kind !== 'fixed' && (
          <AddToDeck card={card} deck={deck} />
        )}

        {card.effectText && <CardText text={card.effectText} />}
        {printedText && (
          <details className="small">
            <summary>{t.printedText}</summary>
            <CardText text={printedText} />
          </details>
        )}
        {(edition?.flavor ?? card.flavor) && (
          <p className="card-flavor">{edition?.flavor ?? card.flavor}</p>
        )}

        {/* Ação secundária: recolhida (aberta só no editor da própria wantlist). */}
        {want && (
          <details className="want-add-section" open={want.kind === 'fixed'}>
            <summary>{want.kind === 'fixed' ? t.addToThisWantlist : t.addToWantlist}</summary>
            <AddToWantlist card={card} edition={edition} mode={want} />
          </details>
        )}
        {binder && <BinderSection card={card} edition={edition} mode={binder} />}

        {card.rulings.length > 0 && (
          <section aria-labelledby="rulings-title">
            <h3 id="rulings-title">{t.rulings}</h3>
            <ul className="ruling-list">
              {card.rulings.map((ruling, i) => (
                <li key={i}>
                  {(ruling.title || ruling.dateAdded) && (
                    <p className="muted small">
                      {[ruling.title, date(ruling.dateAdded)].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  <p>{ruling.description}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function AddToDeck({ card, deck }: { readonly card: CatalogCard; readonly deck: DeckAddOptions }) {
  const destination = deck.destination(card);
  const { m } = useI18n();
  const { alternatives } = deck;
  // Outros destinos (Sideboard/Maybeboard…), mesmo quando o principal está bloqueado.
  const menu = alternatives && (
    <AddToMenu
      options={alternatives.options(card)}
      onChoose={(key) => alternatives.onAddTo(card, key)}
    />
  );
  if (destination.label === null) {
    return (
      <div className="card-detail__add">
        <p className="alert small" role="note">
          {destination.reason}
        </p>
        {menu}
      </div>
    );
  }
  return (
    <div className="card-detail__add">
      <button type="button" className="button" onClick={() => deck.onAdd(card)}>
        {m.card.addTo(destination.label)}
      </button>
      {menu}
      <span className="muted small" aria-live="polite">
        {m.card.countIn(deck.countFor(card), destination.label)}
      </span>
    </div>
  );
}

/** "Adicionar ao Binder", recolhido (aberto só no editor do próprio binder), com "No Binder: N". */
function BinderSection({
  card,
  edition,
  mode,
}: {
  readonly card: CatalogCard;
  readonly edition: CardEdition | null;
  readonly mode: BinderAddMode;
}) {
  const t = useI18n().m.card;
  const owned = useBinderCount(card.id);
  return (
    <details className="binder-add-section" open={mode.kind === 'fixed'}>
      <summary>
        {mode.kind === 'fixed' ? t.addToThisBinder : t.addToBinder}
        {owned !== null && owned > 0 && (
          <span className="binder-add-section__owned">{t.inBinders(owned)}</span>
        )}
      </summary>
      <AddToBinder card={card} edition={edition} mode={mode} />
    </details>
  );
}

/**
 * Texto de regras da carta. Com dois parágrafos ou mais, cada um ganha um ¶ pendurado na margem,
 * como o *capitulum* do rubricador (styles/card-dialog.css); com um só, fica o bloco simples.
 */
function CardText({ text }: { readonly text: string }) {
  const paragraphs = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (paragraphs.length < 2) return <p className="card-text">{text.trim()}</p>;
  return (
    <div className="card-text card-text--paragraphs">
      {paragraphs.map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
    </div>
  );
}
