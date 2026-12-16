import { useState, type DragEvent } from 'react';
import {
  DECK_NOTES_MAX_LENGTH,
  ZONES,
  addCard,
  changeQuantity,
  countZone,
  facetLabel,
  getDefaultEdition,
  groupEntries,
  moveCard,
  removeCard,
  setEdition,
  setNotes,
  sideboardPointsSummary,
  type CardEdition,
  type CatalogCard,
  type CatalogFacets,
  type Deck,
  type DeckEntry,
  type GroupLabel,
  type ZoneId,
} from '@ga-deckbuilder/core';
import type { CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { CardImage } from '../../ui/CardImage';
import { cardFoilTier } from '../../ui/foil';
import type { DeckAddOptions } from '../catalog-browser/CatalogBrowser';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';
import { editionImageUrl, rarityLabel } from '../catalog-browser/format';
import { DEFAULT_LIST_ORGANIZATION, type ListOrganization } from '../../ui/list-organization';
import type { Messages } from '../../i18n/en';
import type { ApplyOptions } from './useDeckEditor';
import type { ZoneTargeting } from './zone-targeting';
import type { WantAddMode } from '../wantlists/AddToWantlist';
import type { BinderAddMode } from '../binders/AddToBinder';
import { beginCardDrag, dragEffect, isCardDrag, type CardDrag } from './card-drag';
import { SideboardPoints } from './SideboardPoints';

import type { DeckViewMode } from '../../ui/ViewModeToggle';
import { Bump } from '../../ui/Bump';
export type { DeckViewMode };

/** Notas a partir deste tamanho (três linhas, mais ou menos) ganham a inicial capitular. */
const NOTES_INITIAL_MIN = 140;

const WANT_PICK: WantAddMode = { kind: 'pick' };
const BINDER_PICK: BinderAddMode = { kind: 'pick' };

interface DeckViewProps {
  readonly deck: Deck;
  readonly data: CatalogData | null;
  readonly mode: DeckViewMode;
  readonly targeting: ZoneTargeting;
  /** Problemas de validação por carta e zona (ex.: "banida"). */
  readonly issueBadges: (cardId: string, zone: ZoneId) => readonly string[];
  readonly deckAdd: DeckAddOptions | undefined;
  readonly apply: (operation: (deck: Deck) => Deck, options?: ApplyOptions) => boolean;
  readonly readOnly: boolean;
  /**
   * Modo Visualizar (F01): sem controles de edição (+/−, mover, remover,
   * arrastar, adicionar pelo detalhe); a lista só mostra as cartas.
   */
  readonly viewing?: boolean;
  /** Carta sendo arrastada (do catálogo ou de uma zona), se houver. */
  readonly drag?: CardDrag | null;
  readonly onDragChange?: (drag: CardDrag | null) => void;
  /** Agrupar e ordenar dentro de cada zona (spec 05); só apresentação. */
  readonly organization?: ListOrganization;
}

/** Dados de exibição de uma entrada do deck, comuns às duas visualizações. */
interface EntryView {
  readonly entry: DeckEntry;
  readonly zone: ZoneId;
  readonly cardId: string;
  readonly quantity: number;
  readonly name: string;
  readonly card: CatalogCard | null;
  /** Edição exibida (a escolhida no deck ou a padrão). */
  readonly edition: CardEdition | null;
  readonly imageUrl: string | null;
  readonly moveTargets: readonly ZoneId[];
  readonly misplaced: boolean;
  readonly issues: readonly string[];
}

/** Deck separado por zona, em imagens (padrão) ou lista compacta. */
export function DeckView({
  deck,
  data,
  mode,
  targeting,
  issueBadges,
  deckAdd,
  apply,
  readOnly,
  viewing = false,
  drag = null,
  onDragChange,
  organization = DEFAULT_LIST_ORGANIZATION,
}: DeckViewProps) {
  const [selected, setSelected] = useState<{ card: CatalogCard; zone: ZoneId } | null>(null);
  const [over, setOver] = useState<ZoneId | null>(null);
  const { m } = useI18n();
  const t = m.deckView;
  const activeDrag = readOnly || viewing ? null : drag;
  const hovered = activeDrag ? over : null;
  // Lida do deck atual, para o diálogo refletir a troca de edição enquanto está aberto.
  const selectedEntry = selected
    ? deck.zones[selected.zone].find((e) => e.cardId === selected.card.id)
    : undefined;
  // Pontos do Sideboard pela mesma soma da validação; sem limite de pontos, contagem de cartas.
  const sideboardSummary = data
    ? sideboardPointsSummary(deck, (id) => data.byId.get(id), targeting.ruleset)
    : null;

  const view = (entry: DeckEntry, zone: ZoneId): EntryView => {
    const card = data?.byId.get(entry.cardId) ?? null;
    const edition = card
      ? (card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card))
      : null;
    return {
      entry,
      zone,
      cardId: entry.cardId,
      quantity: entry.quantity,
      card,
      edition,
      name: card?.name ?? entry.nameSnapshot,
      imageUrl: data ? editionImageUrl(data.imageBaseUrl, edition) : null,
      moveTargets: targeting.moveTargets(card, zone),
      misplaced: targeting.isMisplaced(card, zone),
      issues: issueBadges(entry.cardId, zone),
    };
  };

  const startDrag = (event: DragEvent, entry: EntryView) => {
    const next: CardDrag = {
      cardId: entry.entry.cardId,
      name: entry.name,
      card: entry.card,
      from: entry.zone,
    };
    beginCardDrag(event, next);
    onDragChange?.(next);
  };
  const endDrag = () => {
    setOver(null);
    onDragChange?.(null);
  };

  /** Do catálogo: adiciona uma cópia. Entre zonas: move todas (Shift: uma). */
  const drop = (current: CardDrag, to: ZoneId, oneCopy: boolean) => {
    const label = ZONES[to].label;
    const { from, cardId, name } = current;
    if (from === null) {
      apply((d) => addCard(d, to, { cardId, name }), { notice: m.editor.added(name, label) });
      return;
    }
    const quantity = deck.zones[from].find((e) => e.cardId === cardId)?.quantity ?? 0;
    if (quantity === 0) return;
    const moved = oneCopy ? 1 : quantity;
    apply((d) => moveCard(d, from, to, cardId, moved), {
      notice: m.editor.moved(moved, name, label),
    });
  };

  /** Estado e eventos de uma zona como alvo do arraste em andamento. */
  const dropTarget = (zone: ZoneId) => {
    if (!activeDrag) return null;
    const check = targeting.dropCheck(activeDrag.card, activeDrag.from, zone);
    return {
      check,
      props: {
        'data-drop': check.ok ? 'allowed' : check.same ? 'same' : 'blocked',
        'data-over': hovered === zone ? true : undefined,
        onDragOver: (event: DragEvent) => {
          if (!isCardDrag(event)) return;
          if (check.ok) {
            event.preventDefault();
            event.dataTransfer.dropEffect = dragEffect(activeDrag);
          } else {
            event.dataTransfer.dropEffect = 'none';
          }
          if (over !== zone) setOver(zone);
        },
        onDragLeave: (event: DragEvent) => {
          const next = event.relatedTarget;
          if (next instanceof Node && event.currentTarget.contains(next)) return;
          setOver((current) => (current === zone ? null : current));
        },
        onDrop: (event: DragEvent) => {
          if (!isCardDrag(event)) return;
          event.preventDefault();
          endDrag();
          if (check.ok) drop(activeDrag, zone, event.shiftKey);
        },
      },
    };
  };

  return (
    <div className="deck-view">
      {targeting.zones.map((zone) => {
        const groups = groupEntries(
          deck.zones[zone].map((entry) => view(entry, zone)),
          organization.groupBy,
          organization.sortBy,
          { zone, facets: data?.facets ?? NO_FACETS },
        );
        const renderEntries = (entries: readonly EntryView[]) =>
          mode === 'images' ? (
            <ul className="deck-tiles">
              {entries.map((e) => (
                <ImageTile
                  key={e.entry.cardId}
                  view={e}
                  apply={apply}
                  readOnly={readOnly}
                  viewing={viewing}
                  onDragStart={startDrag}
                  onDragEnd={endDrag}
                  onOpen={(card) => setSelected({ card, zone })}
                />
              ))}
            </ul>
          ) : (
            <ul className="deck-entries">
              {entries.map((e) => (
                <ListRow
                  key={e.entry.cardId}
                  view={e}
                  catalogLoaded={data !== null}
                  apply={apply}
                  readOnly={readOnly}
                  viewing={viewing}
                  onDragStart={startDrag}
                  onDragEnd={endDrag}
                  onOpen={(card) => setSelected({ card, zone })}
                />
              ))}
            </ul>
          );
        const titleId = `zone-${zone}`;
        const note = zone === 'maybeboard' ? t.maybeNote : zone === 'tokens' ? t.tokensNote : null;
        const target = dropTarget(zone);
        const blockedReason =
          target && hovered === zone && !target.check.ok ? target.check.reason : null;
        return (
          <section
            key={zone}
            className="deck-zone"
            aria-labelledby={titleId}
            data-empty={groups.length === 0 ? true : undefined}
            {...target?.props}
          >
            <h3 id={titleId} className="deck-zone__title">
              {ZONES[zone].label}
              {zone === 'sideboard' && sideboardSummary ? (
                <SideboardPoints summary={sideboardSummary} />
              ) : (
                <span className="deck-zone__count">
                  <Bump value={countZone(deck, zone)}>{countZone(deck, zone)}</Bump>
                </span>
              )}
            </h3>
            {blockedReason && (
              <p className="deck-zone__drop-note" role="status">
                {blockedReason}
              </p>
            )}
            {/* Zona vazia: uma linha só (a nota da zona ou "Vazio"); o "0" do título já diz o resto. */}
            {note ? (
              <p className="muted small deck-zone__note">{note}</p>
            ) : (
              groups.length === 0 && <p className="muted small deck-zone__empty">{t.empty}</p>
            )}
            {groups.length === 0
              ? null
              : organization.groupBy === 'none'
                ? renderEntries(groups[0]!.entries)
                : groups.map((group) => {
                    const title = groupTitle(group.label, data?.facets ?? null, m.listOrganization);
                    return (
                      <div key={group.key} className="deck-group" data-group={group.key}>
                        <h4 className="deck-group__title">
                          <span>{title}</span>
                          <span className="deck-group__count" aria-hidden="true">
                            {group.copies}
                          </span>
                          <span className="visually-hidden">{t.copies(group.copies)}</span>
                        </h4>
                        {renderEntries(group.entries)}
                      </div>
                    );
                  })}
          </section>
        );
      })}

      {viewing ? (
        deck.notes.trim() !== '' && (
          <section className="deck-notes" aria-labelledby="deck-notes-title">
            <h3 id="deck-notes-title" className="field__label">
              {t.notes}
            </h3>
            {/* Notas longas abrem com uma inicial capitular (styles/editor.css). */}
            <p
              className={
                deck.notes.trim().length >= NOTES_INITIAL_MIN
                  ? 'deck-notes__text deck-notes__text--initial'
                  : 'deck-notes__text'
              }
            >
              {deck.notes.trim()}
            </p>
          </section>
        )
      ) : (
        <label className="field deck-notes">
          <span className="field__label">{t.notes}</span>
          <textarea
            key={`${deck.id}:${deck.notes}`}
            defaultValue={deck.notes}
            rows={3}
            maxLength={DECK_NOTES_MAX_LENGTH}
            disabled={readOnly}
            onBlur={(e) => {
              const notes = e.target.value;
              apply((d) => setNotes(d, notes));
            }}
          />
        </label>
      )}

      {data && (
        <CardDetailDialog
          card={selected?.card ?? null}
          data={data}
          onClose={() => setSelected(null)}
          deck={viewing ? undefined : deckAdd}
          want={viewing ? undefined : WANT_PICK}
          binder={viewing ? undefined : BINDER_PICK}
          entry={
            selected && selectedEntry
              ? {
                  zoneLabel: ZONES[selected.zone].label,
                  editionId: selectedEntry.editionId,
                  readOnly: readOnly || viewing,
                  onChoose: (editionId) =>
                    apply((d) => setEdition(d, selected.zone, selected.card.id, editionId)),
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/** Sem catálogo: grupos ordenados pelo próprio valor. */
const NO_FACETS: Pick<CatalogFacets, 'types' | 'elements' | 'classes'> = {
  types: [],
  elements: [],
  classes: [],
};

/** Título de um grupo: rótulos oficiais do catálogo; termos do jogo como na API. */
function groupTitle(
  label: GroupLabel,
  facets: CatalogFacets | null,
  t: Messages['listOrganization'],
): string {
  switch (label.kind) {
    case 'all':
      return '';
    case 'type':
    case 'element':
    case 'class': {
      const options =
        label.kind === 'type'
          ? facets?.types
          : label.kind === 'element'
            ? facets?.elements
            : facets?.classes;
      return label.values.map((v) => (options ? facetLabel(options, v) : v)).join(' / ');
    }
    case 'cost':
      return label.cost.kind === 'reserve'
        ? t.reserveCost(String(label.cost.value))
        : label.cost.kind === 'aria'
          ? t.ariaCost(String(label.cost.value))
          : t.memoryCost(String(label.cost.value));
    case 'rarity':
      return facets ? rarityLabel(facets, label.rarity) : String(label.rarity);
    case 'set': {
      const name = facets?.sets.find((s) => s.value === label.prefix)?.label ?? label.name;
      return name === label.prefix ? name : `${name} (${label.prefix})`;
    }
    case 'none':
      return t.none[label.of];
    case 'unknown':
      return t.unknown;
  }
}

interface EntryProps {
  readonly view: EntryView;
  readonly apply: DeckViewProps['apply'];
  readonly readOnly: boolean;
  readonly viewing: boolean;
  readonly onOpen: (card: CatalogCard) => void;
  readonly onDragStart: (event: DragEvent, view: EntryView) => void;
  readonly onDragEnd: () => void;
}

type ControlProps = Pick<EntryProps, 'view' | 'apply' | 'readOnly'>;

/** Atributos que tornam um item do deck arrastável (exceto em somente leitura e em Visualizar). */
function dragSource({ view, readOnly, viewing, onDragStart, onDragEnd }: EntryProps) {
  if (readOnly || viewing) return {};
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => onDragStart(event, view),
    onDragEnd,
  };
}

function EntryBadges({ view }: { readonly view: EntryView }) {
  return (
    <>
      {view.misplaced && <ZoneBadge view={view} />}
      {view.issues.map((issue) => (
        <span key={issue} className="badge badge--error">
          {issue}
        </span>
      ))}
    </>
  );
}

function ZoneBadge({ view }: { readonly view: EntryView }) {
  const t = useI18n().m.deckView;
  return (
    <span className="badge badge--warn" title={t.misplacedTitle(ZONES[view.zone].label)}>
      {t.misplaced}
    </span>
  );
}

function QuantityControls({ view, apply, readOnly }: ControlProps) {
  const { zone, name, entry } = view;
  const zoneLabel = ZONES[zone].label;
  const { m } = useI18n();
  const t = m.deckView;
  return (
    <>
      <button
        type="button"
        className="qty-button"
        aria-label={t.removeOne(name, zoneLabel)}
        disabled={readOnly}
        onClick={() =>
          apply(
            (d) => changeQuantity(d, zone, entry.cardId, -1),
            // A última cópia some da lista: o aviso oferece desfazer.
            entry.quantity === 1 ? { notice: m.editor.removed(name, zoneLabel) } : {},
          )
        }
      >
        −
      </button>
      <span className="deck-entry__qty" aria-label={t.copies(entry.quantity)}>
        <Bump value={entry.quantity}>{entry.quantity}</Bump>
      </span>
      <button
        type="button"
        className="qty-button"
        aria-label={t.addOne(name, zoneLabel)}
        disabled={readOnly}
        onClick={() => apply((d) => changeQuantity(d, zone, entry.cardId, 1))}
      >
        +
      </button>
    </>
  );
}

/** Mover para outra zona: só zonas que o ruleset aceita para a carta. */
function MoveSelect({ view, apply, readOnly }: ControlProps) {
  const { zone, name, entry, moveTargets } = view;
  const t = useI18n().m.deckView;
  if (moveTargets.length === 0) return null;
  return (
    <select
      className="deck-entry__move"
      aria-label={t.move(name, ZONES[zone].label)}
      title={t.moveTitle}
      value=""
      disabled={readOnly}
      onChange={(e) => {
        const [to, amount] = e.target.value.split(':') as [ZoneId, string];
        apply((d) => moveCard(d, zone, to, entry.cardId, amount === 'all' ? undefined : 1));
      }}
    >
      <option value="">{t.movePlaceholder}</option>
      {moveTargets.map((to) =>
        entry.quantity > 1 ? (
          <optgroup key={to} label={ZONES[to].label}>
            <option value={`${to}:1`}>{t.moveOne(ZONES[to].label)}</option>
            <option value={`${to}:all`}>{t.moveAll(entry.quantity, ZONES[to].label)}</option>
          </optgroup>
        ) : (
          <option key={to} value={`${to}:all`}>
            → {ZONES[to].label}
          </option>
        ),
      )}
    </select>
  );
}

function ImageTile(props: EntryProps) {
  const { view, apply, readOnly, viewing, onOpen } = props;
  const { card, name, imageUrl, entry } = view;
  // Brilho foil ao passar o mouse, pela raridade da edição usada no deck.
  // O nome aparece sobre o espaço reservado só enquanto a imagem carrega (styles/editor.css).
  const image = (
    <>
      <span className="foil" data-foil={card ? cardFoilTier(card, entry.editionId) : 'base'}>
        <CardImage src={imageUrl} alt={name} />
      </span>
      <span className="deck-tile__loading-name" aria-hidden="true">
        {name}
      </span>
    </>
  );
  const t = useI18n().m.deckView;
  return (
    <li className="deck-tile" data-copies={Math.min(entry.quantity, 4)} {...dragSource(props)}>
      <div className="deck-tile__media">
        {card ? (
          <button
            type="button"
            className="deck-tile__image"
            aria-label={t.details(name)}
            onClick={() => onOpen(card)}
          >
            {image}
          </button>
        ) : (
          <div className="deck-tile__image">{image}</div>
        )}
        <span className="deck-tile__qty" aria-hidden={viewing ? undefined : true}>
          {viewing && <span className="visually-hidden">{t.copies(entry.quantity)}</span>}
          <span aria-hidden="true">
            <Bump value={entry.quantity}>{entry.quantity}</Bump>
          </span>
        </span>
        {/* Com mouse, aparece sobre a imagem ao passar o cursor ou focar; no toque, abaixo dela. */}
        {!viewing && (
          <div className="deck-tile__controls">
            <QuantityControls view={view} apply={apply} readOnly={readOnly} />
            <MoveSelect view={view} apply={apply} readOnly={readOnly} />
          </div>
        )}
      </div>
      <EntryBadges view={view} />
    </li>
  );
}

function ListRow(props: EntryProps & { readonly catalogLoaded: boolean }) {
  const { view, catalogLoaded, apply, readOnly, viewing, onOpen } = props;
  const { card, name, zone, entry } = view;
  const { m } = useI18n();
  const t = m.deckView;
  return (
    <li className="deck-entry" {...dragSource(props)}>
      <span className="deck-entry__name">
        {card ? (
          <button type="button" className="text-button" onClick={() => onOpen(card)}>
            {name}
          </button>
        ) : (
          name
        )}
        {catalogLoaded && !card && (
          <span className="badge badge--warn" title={t.notInCatalogTitle}>
            {t.notInCatalog}
          </span>
        )}
        <EntryBadges view={view} />
      </span>
      {viewing ? (
        <span className="deck-entry__controls">
          <span className="deck-entry__qty" aria-label={t.copies(entry.quantity)}>
            <Bump value={entry.quantity}>{entry.quantity}</Bump>
          </span>
        </span>
      ) : (
        <span className="deck-entry__controls">
          <QuantityControls view={view} apply={apply} readOnly={readOnly} />
          <MoveSelect view={view} apply={apply} readOnly={readOnly} />
          <button
            type="button"
            className="icon-button icon-button--small"
            aria-label={t.remove(name, ZONES[zone].label)}
            title={t.removeTitle}
            disabled={readOnly}
            onClick={() =>
              apply((d) => removeCard(d, zone, entry.cardId), {
                notice: m.editor.removed(name, ZONES[zone].label),
              })
            }
          >
            ×
          </button>
        </span>
      )}
    </li>
  );
}
