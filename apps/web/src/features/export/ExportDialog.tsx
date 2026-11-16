import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ZONES,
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
import { editionImageUrl, formatList } from '../catalog-browser/format';
import { displayZones } from '../deck-editor/zone-targeting';
import {
  IMAGE_PRESETS,
  PRESET_ORDER,
  renderDeckImage,
  type DeckImageInput,
  type ImagePreset,
  type ImageTheme,
  type ImageTile,
} from './deck-image';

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
}

export function ExportDialog({ open, onClose, deck, formatLabel, validation }: ExportDialogProps) {
  const [tab, setTab] = useState<Tab>('image');
  const { m } = useI18n();
  const t = m.exporter;
  const tabLabel: Record<Tab, string> = {
    image: t.tabImage,
    omnidex: t.tabOmnidex,
    code: t.tabCode,
  };
  return (
    <Modal open={open} title={t.title} onClose={onClose} className="modal--wide">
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
      {tab === 'code' && <CodeExport deck={deck} />}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onClose}>
          {m.common.close}
        </button>
      </div>
    </Modal>
  );
}

/** Copia o texto; mostra "Copiado" por alguns segundos. */
function CopyButton({ text, label }: { readonly text: string; readonly label: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const t = useI18n().m.exporter;
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button
      type="button"
      className="button"
      disabled={!text}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => setState('done'),
          () => setState('failed'),
        );
      }}
    >
      {state === 'done' ? t.copied : state === 'failed' ? t.copyFailed : label}
    </button>
  );
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Nome de arquivo seguro a partir do nome do deck. */
function fileBase(deck: Deck): string {
  const base = deck.name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return base || 'deck';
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
        <CopyButton text={output} label={t.copyText} />
        <button
          type="button"
          className="button button--secondary"
          disabled={!output}
          onClick={() =>
            download(
              new Blob([output], { type: 'text/plain;charset=utf-8' }),
              `${fileBase(deck)}.txt`,
            )
          }
        >
          {t.downloadTxt}
        </button>
      </div>
    </div>
  );
}

// ---------- Código do deck ----------

function CodeExport({ deck }: { readonly deck: Deck }) {
  const code = encodeDeckCode(deck);
  const t = useI18n().m.exporter;
  return (
    <div className="export-panel">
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
        <CopyButton text={code} label={t.copyCode} />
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

  const sections = displayZones(deck.format)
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
    format: formatLabel,
    valid,
    date: f.date.format(new Date(deck.updatedAt)),
    hero,
    sections: sections.map(({ label, count, detail, tiles }) => ({ label, count, detail, tiles })),
    stats,
    footer: t.footer,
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

/** Tema em uso no site (o mesmo critério de `ui/ThemeToggle.tsx`): padrão da imagem. */
function currentSiteTheme(): ImageTheme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === 'light' || chosen === 'dark') return chosen;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const available = displayZones(deck.format).filter((z) => deck.zones[z].length > 0);
  const [preset, setPreset] = useState<ImagePreset>('feed');
  const [zones, setZones] = useState<readonly ZoneId[]>(() =>
    available.filter((z) => !PERSONAL_ZONES.includes(z)),
  );
  const [withStats, setWithStats] = useState(true);
  const [theme, setTheme] = useState<ImageTheme>(currentSiteTheme);
  const [state, setState] = useState<
    | { phase: 'rendering' }
    | { phase: 'ready'; missing: readonly string[]; tileWidth: number }
    | { phase: 'error'; message: string }
  >({ phase: 'rendering' });
  const [shareError, setShareError] = useState<string | null>(null);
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

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let cancelled = false;
    setState({ phase: 'rendering' });
    const style = getComputedStyle(document.documentElement);
    const fonts = {
      body: getComputedStyle(document.body).fontFamily,
      display: style.getPropertyValue('--font-display').trim(),
    };
    document.fonts.ready
      .then(() => renderDeckImage(element, input, preset, fonts, theme))
      .then(
        (result) => {
          if (!cancelled) {
            setState({
              phase: 'ready',
              missing: result.missingImages,
              tileWidth: result.tileWidth,
            });
          }
        },
        (error: unknown) => {
          if (!cancelled) {
            setState({
              phase: 'error',
              message: error instanceof Error ? error.message : t.imageError,
            });
          }
        },
      );
    return () => {
      cancelled = true;
    };
  }, [input, preset, theme, t]);

  const toBlob = () =>
    new Promise<Blob>((resolve, reject) => {
      const element = canvas.current;
      if (!element) return reject(new Error(t.imageUnavailable));
      element.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error(t.pngFailed))),
        'image/png',
      );
    });
  const fileName = `${fileBase(deck)}-${IMAGE_PRESETS[preset].ratio.replace(':', 'x')}.png`;
  const canShare =
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] });

  const ready = state.phase === 'ready';
  const { width, height } = IMAGE_PRESETS[preset];

  return (
    <div className="export-image">
      <div className="export-image__preview">
        <canvas
          ref={canvas}
          className="export-canvas"
          style={{ aspectRatio: `${width} / ${height}` }}
          role="img"
          aria-label={t.previewLabel(deck.name, `${width}×${height}`)}
        />
        {state.phase === 'rendering' && <p className="muted small">{t.rendering}</p>}
      </div>
      <div className="export-image__options">
        <fieldset className="export-presets">
          <legend className="field__label">{t.imageFormat}</legend>
          {PRESET_ORDER.map((p) => (
            <label key={p} className="export-preset">
              <input
                type="radio"
                name="image-preset"
                checked={preset === p}
                onChange={() => setPreset(p)}
              />
              <span>
                {t.presets[p]}
                <span className="muted small"> {IMAGE_PRESETS[p].ratio}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="export-presets">
          <legend className="field__label">{t.imageTheme}</legend>
          {(['dark', 'light'] as const).map((value) => (
            <label key={value} className="export-preset">
              <input
                type="radio"
                name="image-theme"
                checked={theme === value}
                onChange={() => setTheme(value)}
              />
              <span>{value === 'dark' ? t.themeDark : t.themeLight}</span>
            </label>
          ))}
        </fieldset>
        <ZoneChecks zones={available} selected={zones} deck={deck} onChange={setZones} />
        <label className="checkbox">
          <input
            type="checkbox"
            checked={withStats}
            onChange={(e) => setWithStats(e.target.checked)}
          />
          {t.withStats}
        </label>
        {!data && <p className="alert small">{t.noCatalog}</p>}
        {state.phase === 'error' && (
          <p className="alert alert--error" role="alert">
            {state.message}
          </p>
        )}
        {ready && state.missing.length > 0 && (
          <p className="alert small" role="status">
            {t.missingImages(state.missing)}
          </p>
        )}
        {ready && state.tileWidth < 80 && (
          <p className="alert small" role="status">
            {t.tooSmall}
          </p>
        )}
        {validation.status !== 'valid' && <p className="muted small">{t.validOnly}</p>}
        <div className="export-actions">
          <button
            type="button"
            className="button"
            disabled={!ready}
            onClick={() => void toBlob().then((blob) => download(blob, fileName))}
          >
            {t.downloadImage}
          </button>
          {canShare && (
            <button
              type="button"
              className="button button--secondary"
              disabled={!ready}
              onClick={() => {
                setShareError(null);
                void toBlob()
                  .then((blob) =>
                    navigator.share({
                      files: [new File([blob], fileName, { type: 'image/png' })],
                      title: deck.name,
                    }),
                  )
                  .catch((error: unknown) => {
                    if (!(error instanceof DOMException && error.name === 'AbortError')) {
                      setShareError(t.shareFailed);
                    }
                  });
              }}
            >
              {t.share}
            </button>
          )}
        </div>
        {shareError && <p className="alert small">{shareError}</p>}
        <p className="muted small">{t.sizeNote(`${width}×${height}`)}</p>
      </div>
    </div>
  );
}
