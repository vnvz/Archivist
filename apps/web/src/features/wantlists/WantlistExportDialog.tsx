import { useId, useMemo, useState } from 'react';
import {
  checkName,
  countWantLines,
  exportWantlistText,
  wantDisplayEntries,
  wantLines,
  wantlistSets,
  zoneStats,
  WANT_SECTION_FORMAT,
  ZONES,
  groupWantSections,
  type CardSet,
  type DeckRuleset,
  type Locale,
  type WantLine,
  type Wantlist,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import type { Messages } from '../../i18n/en';
import { formattersFor, useI18n } from '../../i18n/store';
import { Modal } from '../../ui/Modal';
import { ShareBlocked } from '../../ui/NameProblem';
import { editionImageUrl } from '../catalog-browser/format';
import type { DeckImageInput, ImageSummary } from '../export/deck-image';
import { CopyButton, ImageExportView, download, fileBase } from '../export/export-ui';

type Tab = 'image' | 'text';

interface WantlistExportDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly wantlist: Wantlist;
}

/**
 * Exportação da wantlist: imagem (mesmo visual da do deck) e texto para copiar.
 * O filtro de coleção vale para as duas abas e não altera a wantlist salva.
 */
export function WantlistExportDialog({ open, onClose, wantlist }: WantlistExportDialogProps) {
  const [tab, setTab] = useState<Tab>('image');
  const [set, setSet] = useState<CardSet | null>(null);
  const { m } = useI18n();
  const t = m.exporter;
  return (
    <Modal open={open} title={m.wantExport.title} onClose={onClose} className="modal--wide">
      {!checkName(wantlist.name).ok ? (
        <ShareBlocked onClose={onClose} />
      ) : (
        <>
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
          {open && <ExportBody wantlist={wantlist} tab={tab} set={set} onSetChange={setSet} />}
        </>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onClose}>
          {m.common.close}
        </button>
      </div>
    </Modal>
  );
}

function ExportBody(props: {
  readonly wantlist: Wantlist;
  readonly tab: Tab;
  readonly set: CardSet | null;
  readonly onSetChange: (set: CardSet | null) => void;
}) {
  const { wantlist, tab, set } = props;
  const { data } = useCatalogContext();
  const { m, locale } = useI18n();
  const lines = useMemo(
    () => wantLines(wantlist, (id) => data?.byId.get(id), locale, set),
    [wantlist, data, locale, set],
  );
  return (
    <>
      <SetFilter {...props} data={data} />
      {set && lines.length === 0 ? (
        <p className="empty-state" role="status">
          {m.wantExport.setEmpty(m.wantExport.setOption(set.name, set.prefix))}
        </p>
      ) : tab === 'image' ? (
        <WantlistImage wantlist={wantlist} lines={lines} set={set} />
      ) : (
        <WantlistText wantlist={wantlist} set={set} />
      )}
    </>
  );
}

/** Dropdown "Coleção": todas, ou só as coleções que atendem alguma carta da lista. */
function SetFilter({
  wantlist,
  set,
  onSetChange,
  data,
}: {
  readonly wantlist: Wantlist;
  readonly set: CardSet | null;
  readonly onSetChange: (set: CardSet | null) => void;
  readonly data: CatalogData | null;
}) {
  const t = useI18n().m.wantExport;
  const hintId = useId();
  const available = useMemo(
    () => wantlistSets(wantlist, (id) => data?.byId.get(id)),
    [wantlist, data],
  );
  // A coleção escolhida continua na lista mesmo se a wantlist mudou e ela não atende
  // mais nada: o estado vazio explica, em vez de trocar o filtro sem avisar.
  const options = set && !available.some((s) => s.id === set.id) ? [set, ...available] : available;
  return (
    <div className="want-set-filter">
      <label className="field">
        <span className="field__label">{t.setLabel}</span>
        <select
          value={set?.id ?? ''}
          aria-describedby={hintId}
          onChange={(event) =>
            onSetChange(options.find((s) => s.id === event.target.value) ?? null)
          }
        >
          <option value="">{t.setAll}</option>
          {options.map((s) => (
            <option key={s.id} value={s.id}>
              {t.setOption(s.name, s.prefix)}
            </option>
          ))}
        </select>
      </label>
      <p id={hintId} className="muted small">
        {t.setHint}
      </p>
    </div>
  );
}

function WantlistText({
  wantlist,
  set,
}: {
  readonly wantlist: Wantlist;
  readonly set: CardSet | null;
}) {
  const { data, snapshot } = useCatalogContext();
  const { m, locale } = useI18n();
  const t = m.wantExport;
  const ruleset = data ? (snapshot?.rulesets[WANT_SECTION_FORMAT] ?? null) : null;
  const text = exportWantlistText(wantlist, (id) => data?.byId.get(id), locale, set, ruleset);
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
              `${fileBase(set ? `${wantlist.name} ${set.prefix}` : wantlist.name, 'wantlist')}.txt`,
            )
          }
        >
          {m.exporter.downloadTxt}
        </button>
      </div>
    </div>
  );
}

/**
 * Conteúdo da imagem: seções Material Deck e Main Deck (F04, mesma regra do
 * editor; seção vazia não aparece), com versão pedida e observação sob o nome.
 * Sem o ruleset (catálogo não carregado), uma seção única "Procuradas". Com
 * `set`, só as cartas que a coleção atende, com a arte de uma edição dela (ver
 * `wantDisplayEdition` no core), e a coleção no subtítulo.
 */
export function buildWantlistImageInput(
  wantlist: Wantlist,
  data: CatalogData | null,
  locale: Locale,
  m: Messages,
  set: CardSet | null = null,
  lines: readonly WantLine[] = wantLines(wantlist, (id) => data?.byId.get(id), locale, set),
  ruleset: DeckRuleset | null = null,
): DeckImageInput {
  const t = m.wantExport;
  const f = formattersFor(locale);
  const tileOf = ({ entry, name, versionLabel, displayEdition }: WantLine) => {
    const detail = [versionLabel, entry.note].filter(Boolean).join(' · ');
    return {
      name,
      quantity: entry.quantity,
      imageUrl: data ? editionImageUrl(data.imageBaseUrl, displayEdition) : null,
      detail: detail || null,
    };
  };
  const tiles = lines.map(tileOf);
  const total = countWantLines(lines);
  const sections = ruleset
    ? groupWantSections(lines, ruleset)
        .filter((group) => group.lines.length > 0)
        .map((group) => ({
          label: ZONES[group.section].label,
          count: group.count,
          detail: null,
          tiles: group.lines.map(tileOf),
        }))
    : tiles.length > 0
      ? [{ label: t.section, count: total, detail: null, tiles }]
      : [];
  return {
    title: wantlist.name,
    subtitle: set ? t.setSubtitle(set.name, set.prefix) : null,
    cardCount: tiles.length === 0 ? t.empty : t.counts(total, tiles.length),
    badge: t.badge,
    valid: false,
    date: f.date.format(new Date(wantlist.updatedAt)),
    hero: null,
    sections,
    stats: null,
    summary: tiles.length > 0 ? raritySummary(lines, data, m) : null,
    footer: m.image.footer,
    canvasUnavailable: m.image.canvasUnavailable,
  };
}

/**
 * Raridade das cartas pedidas, por cópia: a da edição exibida (versão pedida
 * ou, em "qualquer versão", a edição cuja arte aparece), pelas mesmas regras
 * das estatísticas do deck (`zoneStats`). Cartas fora do catálogo ficam num
 * bloco à parte.
 */
function raritySummary(
  lines: readonly WantLine[],
  data: CatalogData | null,
  m: Messages,
): ImageSummary | null {
  if (!data) return null;
  const t = m.wantExport;
  const stats = zoneStats(wantDisplayEntries(lines), (id) => data.byId.get(id));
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

function WantlistImage({
  wantlist,
  lines,
  set,
}: {
  readonly wantlist: Wantlist;
  readonly lines: readonly WantLine[];
  readonly set: CardSet | null;
}) {
  const { data, snapshot } = useCatalogContext();
  const { m, locale } = useI18n();
  const ruleset = data ? (snapshot?.rulesets[WANT_SECTION_FORMAT] ?? null) : null;
  const input = useMemo(
    () => buildWantlistImageInput(wantlist, data, locale, m, set, lines, ruleset),
    [wantlist, data, locale, m, set, lines, ruleset],
  );
  const name = set ? `${wantlist.name} ${set.prefix}` : wantlist.name;
  return (
    <ImageExportView
      input={input}
      name={name}
      fileName={fileBase(name, 'wantlist')}
      catalogLoaded={data !== null}
      tooSmallText={m.wantExport.tooSmall}
      footnote={<p className="muted small">{m.wantExport.imageNote}</p>}
    />
  );
}
