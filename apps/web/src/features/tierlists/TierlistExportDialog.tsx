import { useCallback, useMemo, useState } from 'react';
import {
  checkName,
  encodeTierlistCode,
  getDefaultEdition,
  tierlistText,
  type TierItem,
  type Tierlist,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { routeHref } from '../../routing';
import { Modal } from '../../ui/Modal';
import { editionImageUrl } from '../catalog-browser/format';
import type { ImageFonts, ImagePreset, ImageTheme } from '../export/deck-image';
import { CopyButton, ImageExportView, download, fileBase } from '../export/export-ui';
import { renderTierlistImage, type TierlistImageInput } from './tierlist-image';

type Tab = 'image' | 'text' | 'code';
const TABS: readonly Tab[] = ['image', 'text', 'code'];

/** Link de uma tierlist compartilhada (código inteiro no endereço, como o do deck). */
export function tierlistShareUrl(
  tierlist: Tierlist,
  base = `${location.origin}${location.pathname}`,
): string {
  return `${base}${routeHref({ name: 'tierlist-share', code: encodeTierlistCode(tierlist) })}`;
}

/**
 * Exportar a tierlist (spec 04): imagem (formatos do site; "Sem tier" fora por
 * padrão), texto (`S: Carta A, Carta B`) e código/link `GATL1`. Nome que não
 * passa pela moderação não é compartilhado (como no deck).
 */
export function TierlistExportDialog({
  open,
  onClose,
  tierlist,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly tierlist: Tierlist;
}) {
  const { m } = useI18n();
  const t = m.tierlists;
  const [tab, setTab] = useState<Tab>('image');
  const labels: Record<Tab, string> = {
    image: m.exporter.tabImage,
    text: t.tabText,
    code: m.exporter.tabCode,
  };
  const blocked =
    !checkName(tierlist.name).ok || tierlist.tiers.some((tier) => !checkName(tier.label).ok);
  return (
    <Modal open={open} title={t.exportTitle} onClose={onClose} className="modal--wide">
      {open && blocked ? (
        <p className="alert alert--warning">{t.shareBlocked}</p>
      ) : (
        open && (
          <>
            <div className="segmented export-tabs" role="tablist" aria-label={m.exporter.tabsLabel}>
              {TABS.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  className="segmented__item"
                  onClick={() => setTab(value)}
                >
                  {labels[value]}
                </button>
              ))}
            </div>
            {tab === 'image' && <ImageTab tierlist={tierlist} />}
            {tab === 'text' && <TextTab tierlist={tierlist} />}
            {tab === 'code' && <CodeTab tierlist={tierlist} />}
          </>
        )
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onClose}>
          {m.common.close}
        </button>
      </div>
    </Modal>
  );
}

function ImageTab({ tierlist }: { readonly tierlist: Tierlist }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.tierlists;
  const [includeUnranked, setIncludeUnranked] = useState(false);

  const input = useMemo<TierlistImageInput>(() => {
    const card = (item: TierItem) => {
      const found = data?.byId.get(item.cardId);
      const edition = found
        ? (found.editions.find((e) => e.id === item.editionId) ?? getDefaultEdition(found))
        : null;
      return {
        name: found?.name ?? item.nameSnapshot,
        imageUrl: data ? editionImageUrl(data.imageBaseUrl, edition) : null,
      };
    };
    const rows = tierlist.tiers.map((tier) => ({
      label: tier.label,
      color: tier.color,
      cards: (tierlist.placements[tier.id] ?? []).map(card),
    }));
    if (includeUnranked && tierlist.unranked.length > 0)
      rows.push({ label: t.unranked, color: '#9aa4b8', cards: tierlist.unranked.map(card) });
    const ranked = tierlist.tiers.reduce(
      (sum, tier) => sum + (tierlist.placements[tier.id]?.length ?? 0),
      0,
    );
    return {
      title: tierlist.name,
      subtitle: t.imageSubtitle(
        tierlist.subject.kind === 'champions' ? t.subjectChampions : t.subjectCards,
        ranked,
      ),
      eyebrow: t.eyebrow,
      rows,
      footer: m.image.footer,
      canvasUnavailable: m.exporter.imageUnavailable,
    };
  }, [tierlist, data, includeUnranked, t, m]);

  const render = useCallback(
    (canvas: HTMLCanvasElement, preset: ImagePreset, fonts: ImageFonts, theme: ImageTheme) =>
      renderTierlistImage(canvas, input, preset, fonts, theme),
    [input],
  );

  return (
    <ImageExportView
      render={render}
      name={tierlist.name}
      fileName={fileBase(tierlist.name, 'tierlist')}
      catalogLoaded={data !== null}
      tooSmallText={t.tooSmall}
    >
      <label className="checkbox">
        <input
          type="checkbox"
          checked={includeUnranked}
          onChange={(e) => setIncludeUnranked(e.target.checked)}
        />
        {t.includeUnranked}
      </label>
    </ImageExportView>
  );
}

function TextTab({ tierlist }: { readonly tierlist: Tierlist }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.tierlists;
  const [includeUnranked, setIncludeUnranked] = useState(false);
  const text = tierlistText(
    tierlist,
    (item) => data?.byId.get(item.cardId)?.name ?? item.nameSnapshot,
    { includeUnranked, unrankedLabel: t.unranked },
  );
  return (
    <div className="export-text-block">
      <label className="checkbox">
        <input
          type="checkbox"
          checked={includeUnranked}
          onChange={(e) => setIncludeUnranked(e.target.checked)}
        />
        {t.includeUnranked}
      </label>
      <textarea className="export-text" readOnly rows={10} value={text} aria-label={t.tabText} />
      <div className="export-actions">
        <CopyButton text={text} label={m.exporter.copyText} />
        <button
          type="button"
          className="button button--secondary"
          onClick={() =>
            download(
              new Blob([text], { type: 'text/plain;charset=utf-8' }),
              `${fileBase(tierlist.name, 'tierlist')}.txt`,
            )
          }
        >
          {m.exporter.downloadTxt}
        </button>
      </div>
    </div>
  );
}

function CodeTab({ tierlist }: { readonly tierlist: Tierlist }) {
  const { m } = useI18n();
  const t = m.tierlists;
  const code = encodeTierlistCode(tierlist);
  const link = tierlistShareUrl(tierlist);
  return (
    <div className="export-text-block">
      <p className="muted small">{t.codeHelp}</p>
      <label className="field">
        <span className="field__label">{t.linkLabel}</span>
        <input className="export-link" readOnly value={link} />
      </label>
      <div className="export-actions">
        <CopyButton text={link} label={m.exporter.copyLink} />
      </div>
      <label className="field">
        <span className="field__label">{t.codeLabel}</span>
        <textarea className="export-code" readOnly rows={3} value={code} />
      </label>
      <div className="export-actions">
        <CopyButton text={code} label={m.exporter.copyCode} secondary />
      </div>
    </div>
  );
}
