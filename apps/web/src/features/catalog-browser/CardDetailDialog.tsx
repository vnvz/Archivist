import { useEffect, useRef, useState } from 'react';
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
import type { DeckAddOptions } from './CatalogBrowser';
import { AddToWantlist, type WantAddMode } from '../wantlists/AddToWantlist';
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
  /** Formulário "Adicionar à wantlist" (catálogo, editores de deck e de wantlist). */
  readonly want?: WantAddMode | undefined;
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
}: CardDetailDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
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
      onClose={onClose}
      onClick={(event) => {
        // Clique no fundo (fora do conteúdo) fecha o diálogo.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      {card && (
        <CardDetail
          key={`${card.id}:${entry?.zoneLabel ?? ''}`}
          card={card}
          data={data}
          deck={deck}
          entry={entry}
          want={want}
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
}: {
  readonly card: CatalogCard;
  readonly data: CatalogData;
  readonly deck: DeckAddOptions | undefined;
  readonly entry: DeckEntryEdition | undefined;
  readonly want: WantAddMode | undefined;
}) {
  // Aberto pelo deck: começa na edição usada pela entrada (se ainda existir no catálogo).
  const entryEdition = entry
    ? (card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card))
    : null;
  const [edition, setEdition] = useState<CardEdition | null>(
    () => entryEdition ?? getDefaultEdition(card),
  );
  const [showBack, setShowBack] = useState(false);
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

  // No deck, a lista de edições sobe para perto do topo (é onde se escolhe a versão).
  const editionsSection = (
    <section aria-labelledby="editions-title">
      <h3 id="editions-title">{t.editions(card.editions.length)}</h3>
      {canSwitch && entry && <p className="muted small">{t.editionHint(entry.zoneLabel)}</p>}
      <ul className="edition-list">
        {card.editions.map((e) => (
          <li key={e.id} className="edition-item">
            <button
              type="button"
              className="edition"
              aria-pressed={e.id === edition?.id}
              onClick={() => {
                setEdition(e);
                setShowBack(false);
              }}
            >
              <span>
                {e.set.name} <span className="muted">({e.set.prefix})</span>
                {entry && e.id === entryEdition?.id && <span className="badge">{t.inDeck}</span>}
              </span>
              <span className="muted small">
                #{e.collectorNumber} · {rarityLabel(facets, e.rarity)}
                {e.illustrator ? ` · ${e.illustrator}` : ''}
                {date(e.set.releaseDate) ? ` · ${date(e.set.releaseDate)}` : ''}
              </span>
            </button>
            {/* Junto da edição selecionada, para ficar ao alcance também no celular. */}
            {canSwitch && entry && e.id === edition?.id && e.id !== entryEdition?.id && (
              <button
                type="button"
                className="button edition-item__use"
                disabled={entry.readOnly}
                onClick={() => entry.onChoose(e.id)}
              >
                {t.useEdition(entry.zoneLabel)}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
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
    <div className="card-detail">
      <div className="card-detail__media">
        <CardImage
          src={imageUrl}
          alt={showBack && backFace ? backFace.name : card.name}
          loading="eager"
        />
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
      </div>

      <div className="card-detail__info">
        <header className="card-detail__header">
          <h2 id="card-detail-title">{card.name}</h2>
          <form method="dialog">
            <button type="submit" className="icon-button" aria-label={m.common.close}>
              ×
            </button>
          </form>
        </header>

        {/* No editor de wantlist, o formulário da wantlist substitui o "Adicionar". */}
        {deck && want?.kind !== 'fixed' && <AddToDeck card={card} deck={deck} />}

        {want && (
          <details className="want-add-section" open={!deck || want.kind === 'fixed'}>
            <summary>{want.kind === 'fixed' ? t.addToThisWantlist : t.addToWantlist}</summary>
            <AddToWantlist card={card} edition={edition} mode={want} />
          </details>
        )}

        {canSwitch && editionsSection}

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

        {card.effectText && <p className="card-text">{card.effectText}</p>}
        {printedText && (
          <details className="small">
            <summary>{t.printedText}</summary>
            <p className="card-text">{printedText}</p>
          </details>
        )}
        {(edition?.flavor ?? card.flavor) && (
          <p className="card-flavor">{edition?.flavor ?? card.flavor}</p>
        )}

        <section aria-labelledby="legality-title">
          <h3 id="legality-title">{t.legalityTitle}</h3>
          <ul className="legality-list">
            {facets.formats.map((format) => {
              const limit = getFormatLimit(card, format.value);
              const text = limit === null ? t.noLimit : limit === 0 ? t.banned : t.limited(limit);
              return (
                <li key={format.value} data-banned={limit === 0}>
                  <strong>{format.label}:</strong> {text}
                </li>
              );
            })}
          </ul>
          <p className="muted small">{t.legalitySource}</p>
        </section>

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

        {!canSwitch && editionsSection}
      </div>
    </div>
  );
}

function AddToDeck({ card, deck }: { readonly card: CatalogCard; readonly deck: DeckAddOptions }) {
  const destination = deck.destination(card);
  const { m } = useI18n();
  if (destination.label === null) {
    return (
      <p className="alert small card-detail__add" role="note">
        {destination.reason}
      </p>
    );
  }
  return (
    <div className="card-detail__add">
      <button type="button" className="button" onClick={() => deck.onAdd(card)}>
        {m.card.addTo(destination.label)}
      </button>
      <span className="muted small" aria-live="polite">
        {m.card.countIn(deck.countFor(card), destination.label)}
      </span>
    </div>
  );
}
