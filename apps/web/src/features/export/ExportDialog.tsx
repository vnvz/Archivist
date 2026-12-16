import { useMemo, useState } from 'react';
import {
  ZONES,
  checkName,
  compareCardsInZone,
  createCardLookup,
  encodeDeckCode,
  exportOmnidexText,
  getDefaultEdition,
  sideboardHomeZone,
  omnidexDefaultZones,
  omnidexExportZones,
  zoneStats,
  type Deck,
  type DeckRuleset,
  type Locale,
  type ValidationReport,
  type ZoneId,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import type { Messages } from '../../i18n/en';
import { formattersFor, useI18n } from '../../i18n/store';
import { Modal } from '../../ui/Modal';
import { ShareBlocked } from '../../ui/NameProblem';
import { editionImageUrl, formatList } from '../catalog-browser/format';
import { displayZones } from '../deck-editor/zone-targeting';
import type { DeckImageInput, ImageTile } from './deck-image';
import { shareUrl } from '../share/share-link';
import { track } from '../../usage/usage';
import { CopyButton, ImageExportView, download, fileBase } from './export-ui';
import { ShortLinkSection } from '../share/ShortLinkSection';
import { callNumber } from '../decks/call-number';
import { deckChampion } from '../decks/deck-champion';

type Tab = 'image' | 'omnidex' | 'code';

const TABS: readonly Tab[] = ['image', 'omnidex', 'code'];

/** Zonas pessoais: fora das exportações competitivas por padrão. */
const PERSONAL_ZONES: readonly ZoneId[] = ['tokens', 'maybeboard'];

interface ExportDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly deck: Deck;
  readonly formatLabel: string;
  readonly validation: ValidationReport;
  /** Página de impressão de proxies deste deck (Print & Play). */
  readonly printHref?: string;
  /** Deck salvo: oferece o link curto com prévia (spec 03), que precisa do id do deck. */
  readonly linkable?: boolean;
}

export function ExportDialog({
  open,
  onClose,
  deck,
  formatLabel,
  validation,
  printHref,
  linkable = false,
}: ExportDialogProps) {
  const { m } = useI18n();
  const t = m.exporter;
  return (
    <Modal open={open} title={t.title} onClose={onClose} className="modal--wide">
      {checkName(deck.name).ok ? (
        <ExportTabs
          deck={deck}
          formatLabel={formatLabel}
          validation={validation}
          linkable={linkable}
        />
      ) : (
        <ShareBlocked onClose={onClose} />
      )}
      <div className="form-actions">
        {printHref && (
          <a className="button button--secondary" href={printHref}>
            {m.print.action}
          </a>
        )}
        <button type="button" className="button button--secondary" onClick={onClose}>
          {m.common.close}
        </button>
      </div>
    </Modal>
  );
}

function ExportTabs({
  deck,
  formatLabel,
  validation,
  linkable,
}: Pick<ExportDialogProps, 'deck' | 'formatLabel' | 'validation'> & {
  readonly linkable: boolean;
}) {
  const [tab, setTab] = useState<Tab>('image');
  const { m } = useI18n();
  const t = m.exporter;
  const tabLabel: Record<Tab, string> = {
    image: t.tabImage,
    omnidex: t.tabOmnidex,
    code: t.tabCode,
  };
  return (
    <>
      <div className="segmented export-tabs" role="tablist" aria-label={t.tabsLabel}>
        {TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className="segmented__item"
            onClick={() => setTab(value)}
          >
            {tabLabel[value]}
          </button>
        ))}
      </div>
      {tab === 'image' && (
        <ImageExport deck={deck} formatLabel={formatLabel} validation={validation} />
      )}
      {tab === 'omnidex' && <OmnidexExport deck={deck} />}
      {tab === 'code' && (
        <CodeExport
          deck={deck}
          formatLabel={formatLabel}
          validation={validation}
          linkable={linkable}
        />
      )}
    </>
  );
}

function ZoneChecks(props: {
  readonly zones: readonly ZoneId[];
  readonly selected: readonly ZoneId[];
  readonly deck: Deck;
  readonly onChange: (zones: readonly ZoneId[]) => void;
}) {
  const t = useI18n().m.exporter;
  return (
    <fieldset className="radio-group export-zones">
      <legend className="field__label">{t.zones}</legend>
      {props.zones.map((zone) => {
        const count = props.deck.zones[zone].reduce((s, e) => s + e.quantity, 0);
        return (
          <label key={zone} className="checkbox">
            <input
              type="checkbox"
              checked={props.selected.includes(zone)}
              onChange={(e) =>
                props.onChange(
                  e.target.checked
                    ? props.zones.filter((z) => z === zone || props.selected.includes(z))
                    : props.selected.filter((z) => z !== zone),
                )
              }
            />
            {ZONES[zone].label} ({count})
          </label>
        );
      })}
    </fieldset>
  );
}

// ---------- Omnidex ----------

function OmnidexExport({ deck }: { readonly deck: Deck }) {
  const { data, snapshot } = useCatalogContext();
  const ruleset: DeckRuleset | null = snapshot?.rulesets[deck.format] ?? null;
  const lookup = useMemo(() => createCardLookup(data ? [...data.byId.values()] : []), [data]);
  const allZones = omnidexExportZones(deck, ruleset);
  const [zones, setZones] = useState<readonly ZoneId[]>(() => omnidexDefaultZones(deck, ruleset));
  const { m, locale } = useI18n();
  const t = m.exporter;
  const { output, warnings } = exportOmnidexText({ deck, lookup, ruleset, zones, locale });

  return (
    <div className="export-panel">
      <p className="muted small">
        {t.omnidexIntro}
        <code>{t.omnidexLine}</code>
        {t.omnidexIntroTail}
      </p>
      <ZoneChecks zones={allZones} selected={zones} deck={deck} onChange={setZones} />
      {warnings.length > 0 && (
        <ul className="export-warnings small">
          {warnings.map((w, i) => (
            <li key={i}>{w.message}</li>
          ))}
        </ul>
      )}
      <label className="field">
        <span className="field__label">{t.decklist}</span>
        <textarea className="export-text" readOnly value={output} rows={12} />
      </label>
      <div className="export-actions">
        <CopyButton text={output} label={t.copyText} feature="export-omnidex" />
        <button
          type="button"
          className="button button--secondary"
          disabled={!output}
          onClick={() => {
            track('feature', 'export-omnidex');
            download(
              new Blob([output], { type: 'text/plain;charset=utf-8' }),
              `${fileBase(deck.name, 'deck')}.txt`,
            );
          }}
        >
          {t.downloadTxt}
        </button>
      </div>
    </div>
  );
}

// ---------- Código do deck ----------

function CodeExport({
  deck,
  formatLabel,
  validation,
  linkable,
}: {
  readonly deck: Deck;
  readonly formatLabel: string;
  readonly validation: ValidationReport;
  readonly linkable: boolean;
}) {
  const { data, snapshot } = useCatalogContext();
  const { m, locale } = useI18n();
  const code = encodeDeckCode(deck);
  const link = shareUrl(deck);
  const t = m.exporter;
  const canShare = typeof navigator.share === 'function';
  // Imagem da prévia do link curto: zonas oficiais (sem Tokens e Maybeboard), com estatísticas.
  const previewInput = () =>
    buildImageInput(
      deck,
      data,
      displayZones(deck).filter((z) => !PERSONAL_ZONES.includes(z) && deck.zones[z].length > 0),
      true,
      formatLabel,
      validation.status === 'valid',
      snapshot?.rulesets[deck.format] ?? null,
      locale,
      m,
    );
  const longLink = (
    <>
      <p className="muted small">{t.linkIntro}</p>
      <label className="field">
        <span className="field__label">{t.linkTitle}</span>
        <textarea className="export-text export-link" readOnly value={link} rows={3} />
      </label>
      <div className="export-actions">
        <CopyButton text={link} label={t.copyLink} feature="export-link" />
        {canShare && (
          <button
            type="button"
            className="button button--secondary"
            onClick={() => {
              // Cancelar a folha de compartilhamento rejeita a promessa: não é erro.
              navigator.share({ title: deck.name, url: link }).catch(() => undefined);
            }}
          >
            {t.shareLink}
          </button>
        )}
      </div>
    </>
  );
  return (
    <div className="export-panel">
      {linkable ? (
        <ShortLinkSection
          deck={deck}
          formatLabel={formatLabel}
          previewInput={previewInput}
          longLink={longLink}
        />
      ) : (
        longLink
      )}
      <hr className="export-divider" />
      <p className="muted small">
        {t.codeIntro}
        <strong>{t.codeWhere}</strong>
        {t.codeTail}
      </p>
      <label className="field">
        <span className="field__label">{t.code}</span>
        <textarea className="export-text export-code" readOnly value={code} rows={6} />
      </label>
      <div className="export-actions">
        <CopyButton text={code} label={t.copyCode} feature="export-code" />
      </div>
    </div>
  );
}

// ---------- Imagem ----------

export function buildImageInput(
  deck: Deck,
  data: CatalogData | null,
  zones: readonly ZoneId[],
  withStats: boolean,
  formatLabel: string,
  valid: boolean,
  ruleset: DeckRuleset | null,
  locale: Locale,
  m: Messages,
): DeckImageInput {
  const t = m.image;
  const f = formattersFor(locale);
  const tileOf = (cardId: string, editionId: string | null, quantity: number, name: string) => {
    const card = data?.byId.get(cardId);
    const edition = card
      ? (card.editions.find((e) => e.id === editionId) ?? getDefaultEdition(card))
      : null;
    return {
      tile: {
        name: card?.name ?? name,
        quantity,
        imageUrl: data ? editionImageUrl(data.imageBaseUrl, edition) : null,
      } satisfies ImageTile,
      card,
    };
  };

  const sections = displayZones(deck)
    .filter((zone) => zones.includes(zone) && deck.zones[zone].length > 0)
    .map((zone) => {
      // Mesma ordem do editor (core/domain/card-order.ts).
      const compare = compareCardsInZone(zone);
      const items = deck.zones[zone]
        .map((e) => tileOf(e.cardId, e.editionId, e.quantity, e.nameSnapshot))
        .sort((a, b) =>
          compare({ name: a.tile.name, card: a.card }, { name: b.tile.name, card: b.card }),
        );
      return {
        label: ZONES[zone].label,
        count: deck.zones[zone].reduce((s, e) => s + e.quantity, 0),
        detail: zone === 'sideboard' ? sideboardPoints(deck, data, ruleset, t) : null,
        tiles: items.map((i) => i.tile),
        items,
      };
    });

  // Carta de destaque: o Champion de maior nível do Material; senão a primeira carta.
  const champions = (sections.find((s) => s.label === ZONES.material.label)?.items ?? [])
    .filter((i) => i.card?.types.includes('CHAMPION'))
    .sort((a, b) => (b.card?.level ?? 0) - (a.card?.level ?? 0));
  const hero = champions[0]?.tile ?? sections[0]?.tiles[0] ?? null;
  const champion = champions[0]?.card;
  const subtitle =
    champion && data
      ? [champion.name, formatList(champion.classes, data.facets.classes)]
          .filter(Boolean)
          .join(' · ')
      : null;

  let stats: DeckImageInput['stats'] = null;
  if (withStats && data && zones.includes('main') && deck.zones.main.length > 0) {
    const s = zoneStats(deck.zones.main, (id) => data.byId.get(id));
    const known = s.total - s.unknown;
    stats = {
      title: t.scope(ZONES.main.label, s.total),
      elementsTitle: t.elements,
      averageLabel:
        s.averageCost === null ? t.cost : t.averageCost(f.decimal.format(s.averageCost)),
      typesHidden: t.typesHidden,
      others: t.others,
      percent: (value) =>
        `${value.toLocaleString(locale, {
          minimumFractionDigits: value < 10 ? 1 : 0,
          maximumFractionDigits: value < 10 ? 1 : 0,
        })}%`,
      total: s.total,
      unknown: s.unknown,
      counts: [
        ...(s.floatingMemory.total > 0
          ? [
              {
                label: 'Floating Memory',
                count: s.floatingMemory.total,
                note:
                  s.floatingMemory.conditional > 0
                    ? t.conditional(s.floatingMemory.conditional)
                    : null,
                highlight: true,
              },
            ]
          : []),
        ...s.types.map((t) => ({
          label: formatList([t.value], data.facets.types),
          count: t.count,
          note: null,
          highlight: false,
        })),
      ],
      elements: s.elements.map((e) => ({
        id: e.value,
        label: formatList([e.value], data.facets.elements),
        count: e.count,
        percent: known > 0 ? (e.count / known) * 100 : 0,
      })),
      curve: s.costCurve,
      average: s.averageCost,
    };
  }

  return {
    title: deck.name,
    subtitle,
    // "12 Material · 60 Main · 9 Sideboard": curto o bastante para o 16:9.
    cardCount:
      sections.map((s) => `${s.count} ${s.label.replace(/ Deck$/, '')}`).join(' · ') || t.emptyDeck,
    badge: formatLabel,
    valid,
    date: f.date.format(new Date(deck.updatedAt)),
    hero,
    sections: sections.map(({ label, count, detail, tiles }) => ({ label, count, detail, tiles })),
    stats,
    footer: t.footer,
    // O mesmo número de chamada da ficha do deck, no ex-libris do rodapé.
    callNumber: callNumber(deck, deckChampion(deck, data)?.name),
    canvasUnavailable: t.canvasUnavailable,
  };
}

/**
 * Pontos do sideboard pelo ruleset do formato (`sideboardPoints` da zona de
 * origem de cada carta, como no validador). `null` se não der para calcular.
 */
function sideboardPoints(
  deck: Deck,
  data: CatalogData | null,
  ruleset: DeckRuleset | null,
  t: Messages['image'],
): string | null {
  if (!data || !ruleset) return null;
  let total = 0;
  for (const entry of deck.zones.sideboard) {
    const card = data.byId.get(entry.cardId);
    if (!card) return null;
    const home = sideboardHomeZone(card, ruleset);
    const points =
      home === 'none' || home === 'unknown' ? undefined : ruleset.decks[home]?.['sideboardPoints'];
    if (typeof points !== 'number') return null;
    total += points * entry.quantity;
  }
  return t.points(total);
}

function ImageExport({
  deck,
  formatLabel,
  validation,
}: {
  readonly deck: Deck;
  readonly formatLabel: string;
  readonly validation: ValidationReport;
}) {
  const { data, snapshot } = useCatalogContext();
  const ruleset = snapshot?.rulesets[deck.format] ?? null;
  const available = displayZones(deck).filter((z) => deck.zones[z].length > 0);
  const [zones, setZones] = useState<readonly ZoneId[]>(() =>
    available.filter((z) => !PERSONAL_ZONES.includes(z)),
  );
  const [withStats, setWithStats] = useState(true);
  const { m, locale } = useI18n();
  const t = m.exporter;

  const input = useMemo(
    () =>
      buildImageInput(
        deck,
        data,
        zones,
        withStats,
        formatLabel,
        validation.status === 'valid',
        ruleset,
        locale,
        m,
      ),
    [deck, data, zones, withStats, formatLabel, validation.status, ruleset, locale, m],
  );

  return (
    <ImageExportView
      input={input}
      name={deck.name}
      fileName={fileBase(deck.name, 'deck')}
      catalogLoaded={data !== null}
      footnote={validation.status !== 'valid' && <p className="muted small">{t.validOnly}</p>}
    >
      <ZoneChecks zones={available} selected={zones} deck={deck} onChange={setZones} />
      <label className="checkbox">
        <input
          type="checkbox"
          checked={withStats}
          onChange={(e) => setWithStats(e.target.checked)}
        />
        {t.withStats}
      </label>
    </ImageExportView>
  );
}
