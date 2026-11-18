import { useMemo, useState } from 'react';
import {
  countWants,
  exportWantlistText,
  getDefaultEdition,
  wantLines,
  zoneStats,
  type Locale,
  type Wantlist,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import type { Messages } from '../../i18n/en';
import { formattersFor, useI18n } from '../../i18n/store';
import { Modal } from '../../ui/Modal';
import { editionImageUrl } from '../catalog-browser/format';
import type { DeckImageInput, ImageSummary } from '../export/deck-image';
import { CopyButton, ImageExportView, download, fileBase } from '../export/export-ui';

type Tab = 'image' | 'text';

interface WantlistExportDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly wantlist: Wantlist;
}

/** Exportação da wantlist: imagem (mesmo visual da do deck) e texto para copiar. */
export function WantlistExportDialog({ open, onClose, wantlist }: WantlistExportDialogProps) {
  const [tab, setTab] = useState<Tab>('image');
  const { m } = useI18n();
  const t = m.exporter;
  return (
    <Modal open={open} title={m.wantExport.title} onClose={onClose} className="modal--wide">
      <div className="segmented export-tabs" role="tablist" aria-label={t.tabsLabel}>
        {(['image', 'text'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className="segmented__item"
            onClick={() => setTab(value)}
          >
            {value === 'image' ? t.tabImage : m.wantExport.tabText}
          </button>
        ))}
      </div>
      {/* Só monta com o diálogo aberto: a prévia da imagem não é gerada à toa. */}
      {open && tab === 'image' && <WantlistImage wantlist={wantlist} />}
      {open && tab === 'text' && <WantlistText wantlist={wantlist} />}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onClose}>
          {m.common.close}
        </button>
      </div>
    </Modal>
  );
}

function WantlistText({ wantlist }: { readonly wantlist: Wantlist }) {
  const { data } = useCatalogContext();
  const { m, locale } = useI18n();
  const t = m.wantExport;
  const text = exportWantlistText(wantlist, (id) => data?.byId.get(id), locale);
  return (
    <div className="export-panel">
      <p className="muted small">{t.textIntro}</p>
      {!data && <p className="alert small">{t.textNoCatalog}</p>}
      <label className="field">
        <span className="field__label">{t.textLabel}</span>
        <textarea className="export-text" readOnly value={text} rows={12} />
      </label>
      <div className="export-actions">
        <CopyButton text={text} label={m.exporter.copyText} />
        <button
          type="button"
          className="button button--secondary"
          disabled={!text}
          onClick={() =>
            download(
              new Blob([text], { type: 'text/plain;charset=utf-8' }),
              `${fileBase(wantlist.name, 'wantlist')}.txt`,
            )
          }
        >
          {m.exporter.downloadTxt}
        </button>
      </div>
    </div>
  );
}

/** Conteúdo da imagem: uma seção com as cartas (versão pedida e observação sob o nome). */
export function buildWantlistImageInput(
  wantlist: Wantlist,
  data: CatalogData | null,
  locale: Locale,
  m: Messages,
): DeckImageInput {
  const t = m.wantExport;
  const f = formattersFor(locale);
  const tiles = wantLines(wantlist, (id) => data?.byId.get(id), locale).map(
    ({ entry, card, name, versionLabel }) => {
      const edition = card
        ? (card.editions.find((e) => e.id === entry.editionId) ?? getDefaultEdition(card))
        : null;
      const detail = [versionLabel, entry.note].filter(Boolean).join(' · ');
      return {
        name,
        quantity: entry.quantity,
        imageUrl: data ? editionImageUrl(data.imageBaseUrl, edition) : null,
        detail: detail || null,
      };
    },
  );
  const total = countWants(wantlist);
  return {
    title: wantlist.name,
    subtitle: null,
    cardCount: tiles.length === 0 ? t.empty : t.counts(total, tiles.length),
    badge: t.badge,
    valid: false,
    date: f.date.format(new Date(wantlist.updatedAt)),
    hero: null,
    sections: tiles.length > 0 ? [{ label: t.section, count: total, detail: null, tiles }] : [],
    stats: null,
    summary: tiles.length > 0 ? raritySummary(wantlist, data, m) : null,
    footer: m.image.footer,
    canvasUnavailable: m.image.canvasUnavailable,
  };
}

/**
 * Raridade das cartas pedidas, por cópia: a da versão pedida ou, em "qualquer
 * versão", a da edição padrão (a mesma regra das estatísticas do deck e a arte
 * que aparece na imagem). Cartas fora do catálogo ficam num bloco à parte.
 */
function raritySummary(
  wantlist: Wantlist,
  data: CatalogData | null,
  m: Messages,
): ImageSummary | null {
  if (!data) return null;
  const t = m.wantExport;
  const stats = zoneStats(wantlist.entries, (id) => data.byId.get(id));
  const items = stats.rarities.map(({ value, count }) => ({
    label:
      data.facets.rarities.find((r) => String(r.value) === value)?.label ??
      m.stats.rarityFallback(value),
    count,
    note: null,
    highlight: false,
  }));
  if (stats.unknown > 0)
    items.push({ label: t.rarityUnknown, count: stats.unknown, note: null, highlight: false });
  return { title: t.rarityTitle.toUpperCase(), items, hidden: t.rarityHidden };
}

function WantlistImage({ wantlist }: { readonly wantlist: Wantlist }) {
  const { data } = useCatalogContext();
  const { m, locale } = useI18n();
  const input = useMemo(
    () => buildWantlistImageInput(wantlist, data, locale, m),
    [wantlist, data, locale, m],
  );
  return (
    <ImageExportView
      input={input}
      name={wantlist.name}
      fileName={fileBase(wantlist.name, 'wantlist')}
      catalogLoaded={data !== null}
      tooSmallText={m.wantExport.tooSmall}
      footnote={<p className="muted small">{m.wantExport.imageNote}</p>}
    />
  );
}
