import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
import {
  PRINT_COLUMNS,
  ZONES,
  countZone,
  printSheets,
  resolveImageUrl,
  type Deck,
  type PrintCard,
  type PrintOptions,
  type ZoneId,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { deckRepository } from '../../services';
import { routeHref, type PrintSource } from '../../routing';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { displayZones } from '../deck-editor/zone-targeting';
import { useSharedDeck } from '../share/SharedDeck';

/**
 * Impressão de proxies (Print & Play, spec 06; docs/ARCHITECTURE.md §5.21):
 * opções, resumo e prévia na tela; na impressão, só as folhas, em mm exatos
 * (cartas Standard de 63 × 88 mm em grade 3 × 3, com marcas de corte). O
 * navegador imprime ou salva em PDF: nenhuma biblioteca de PDF.
 */

type Paper = 'a4' | 'letter';
const PAPER_MM: Record<Paper, { readonly w: number; readonly h: number; readonly css: string }> = {
  a4: { w: 210, h: 297, css: 'A4' },
  letter: { w: 215.9, h: 279.4, css: 'letter' },
};
/** Acima disso, aviso antes de imprimir. */
const MANY_PAGES = 30;
/** Zonas marcadas ao abrir (as demais ficam desmarcadas). */
const DEFAULT_ZONES: readonly ZoneId[] = ['main', 'material'];

export function PrintPage({ source }: { readonly source: PrintSource }) {
  return source.kind === 'deck' ? (
    <SavedDeckPrint id={source.id} />
  ) : (
    <SharedDeckPrint code={source.code} />
  );
}

function SavedDeckPrint({ id }: { readonly id: string }) {
  const [state, setState] = useState<Deck | 'loading' | 'missing'>('loading');
  const t = useI18n().m.print;
  useEffect(() => {
    let active = true;
    deckRepository
      .get(id)
      .then((record) => {
        if (active) setState(record?.kind === 'deck' ? record.deck : 'missing');
      })
      .catch(() => {
        if (active) setState('missing');
      });
    return () => {
      active = false;
    };
  }, [id]);
  if (state === 'loading')
    return (
      <p className="muted" role="status">
        {t.loading}
      </p>
    );
  if (state === 'missing') return <Problem text={t.notFound} back={routeHref({ name: 'decks' })} />;
  return <PrintLoaded deck={state} back={routeHref({ name: 'deck', id })} />;
}

function SharedDeckPrint({ code }: { readonly code: string }) {
  const shared = useSharedDeck(code);
  const t = useI18n().m.print;
  if (!shared)
    return (
      <p className="muted" role="status">
        {t.loading}
      </p>
    );
  if (shared.kind === 'invalid')
    return <Problem text={t.invalidShare} back={routeHref({ name: 'import' })} />;
  return <PrintLoaded deck={shared.deck} back={routeHref({ name: 'share', code })} />;
}

function Problem({ text, back }: { readonly text: string; readonly back: string }) {
  const t = useI18n().m.print;
  return (
    <div className="panel" role="alert">
      <p>{text}</p>
      <a className="button button--secondary" href={back}>
        {t.back}
      </a>
    </div>
  );
}

function PrintLoaded({ deck, back }: { readonly deck: Deck; readonly back: string }) {
  const { data } = useCatalogContext();
  const t = useI18n().m.print;
  if (!data)
    return (
      <p className="muted" role="status">
        {t.loading}
      </p>
    );
  return <PrintView deck={deck} data={data} back={back} />;
}

/** Carrega as imagens antes de liberar a impressão; guarda as que falharam. */
function useImagePreload(urls: readonly string[]) {
  const [status, setStatus] = useState<ReadonlyMap<string, 'ok' | 'failed'>>(new Map());
  const key = urls.join('\n');
  useEffect(() => {
    let active = true;
    for (const url of new Set(urls)) {
      const image = new Image();
      const done = (result: 'ok' | 'failed') => {
        if (active) setStatus((current) => new Map(current).set(url, result));
      };
      image.onload = () => done('ok');
      image.onerror = () => done('failed');
      image.src = url;
    }
    return () => {
      active = false;
    };
    // `key` resume a lista: só recarrega quando as imagens mudam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const unique = [...new Set(urls)];
  const done = unique.filter((url) => status.has(url)).length;
  const failed = unique.filter((url) => status.get(url) === 'failed');
  return { done, total: unique.length, failed: new Set(failed) };
}

function PrintView({
  deck,
  data,
  back,
}: {
  readonly deck: Deck;
  readonly data: CatalogData;
  readonly back: string;
}) {
  const { m, locale } = useI18n();
  const t = m.print;
  useDocumentTitle(t.title(deck.name));
  const available = displayZones(deck.format);
  const [zones, setZones] = useState<readonly ZoneId[]>(() =>
    available.filter((z) => DEFAULT_ZONES.includes(z)),
  );
  const [copies, setCopies] = useState<PrintOptions['copies']>('all');
  const [vaultOnly, setVaultOnly] = useState(false);
  const [backFaces, setBackFaces] = useState(false);
  const [grayscale, setGrayscale] = useState(false);
  const [paper, setPaper] = useState<Paper>(locale === 'en' ? 'letter' : 'a4');
  const ids = { copies: useId(), paper: useId(), zones: useId() };

  // A rota marca o documento: o CSS de impressão esconde o resto do app só nesta tela.
  useEffect(() => {
    document.documentElement.classList.add('print-route');
    return () => document.documentElement.classList.remove('print-route');
  }, []);

  const sheets = useMemo(
    () =>
      printSheets(deck, (id) => data.byId.get(id), {
        zones: available.filter((z) => zones.includes(z)),
        copies,
        vaultOnly,
        backFaces,
      }),
    [deck, data, available, zones, copies, vaultOnly, backFaces],
  );
  const urlOf = (card: PrintCard) =>
    card.imagePath ? resolveImageUrl(data.imageBaseUrl, card.imagePath) : null;
  const urls = sheets.pages.flatMap((page) =>
    page.slots.flatMap((card) => {
      const url = card && urlOf(card);
      return url ? [url] : [];
    }),
  );
  const images = useImagePreload(urls);
  const ready = images.done === images.total;
  const failedCards = [
    ...new Map(
      sheets.pages
        .flatMap((page) => page.slots)
        .filter((card): card is PrintCard => {
          const url = card && urlOf(card);
          return !!url && images.failed.has(url);
        })
        .map((card) => [`${card.cardId}:${card.face}`, card] as const),
    ).values(),
  ];
  const dimensions = PAPER_MM[paper];

  const toggleZone = (zone: ZoneId) =>
    setZones((current) =>
      current.includes(zone) ? current.filter((z) => z !== zone) : [...current, zone],
    );

  return (
    <div className="print-page">
      <style>{`@page { size: ${dimensions.css}; margin: 0; }`}</style>
      <div className="print-controls">
        <header className="page-header">
          <div>
            <a className="muted small" href={back}>
              ← {t.back}
            </a>
            <h2>{t.title(deck.name)}</h2>
          </div>
        </header>
        <p className="alert alert--warning small">{t.casual}</p>
        {sheets.vaultCount > 0 && <p className="alert small">{t.vaultNote(sheets.vaultCount)}</p>}

        <fieldset className="print-options">
          <legend className="field__label">{t.options}</legend>
          <div className="print-options__group" role="group" aria-labelledby={ids.zones}>
            <span className="field__label" id={ids.zones}>
              {t.zones}
            </span>
            {available.map((zone) => (
              <label key={zone} className="checkbox">
                <input
                  type="checkbox"
                  checked={zones.includes(zone)}
                  disabled={countZone(deck, zone) === 0}
                  onChange={() => toggleZone(zone)}
                />
                {t.zoneCount(ZONES[zone].label, countZone(deck, zone))}
              </label>
            ))}
          </div>
          <div className="print-options__group" role="radiogroup" aria-labelledby={ids.copies}>
            <span className="field__label" id={ids.copies}>
              {t.copies}
            </span>
            {(['all', 'one'] as const).map((value) => (
              <label key={value} className="checkbox">
                <input
                  type="radio"
                  name="print-copies"
                  checked={copies === value}
                  onChange={() => setCopies(value)}
                />
                {value === 'all' ? t.copiesAll : t.copiesOne}
              </label>
            ))}
          </div>
          <div className="print-options__group">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={vaultOnly}
                onChange={(e) => setVaultOnly(e.target.checked)}
              />
              {t.vaultOnly}
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={backFaces}
                onChange={(e) => setBackFaces(e.target.checked)}
              />
              {t.backFaces}
            </label>
            {backFaces && <p className="muted small">{t.backFacesHint}</p>}
            {sheets.doubleFacedCount > 0 && <p className="muted small">{t.dfcNote}</p>}
            <label className="checkbox">
              <input
                type="checkbox"
                checked={grayscale}
                onChange={(e) => setGrayscale(e.target.checked)}
              />
              {t.grayscale}
            </label>
            {grayscale && sheets.vaultCount > 0 && (
              <p className="muted small">{t.grayscaleVault}</p>
            )}
          </div>
          <div className="print-options__group">
            <label className="field__label" htmlFor={ids.paper}>
              {t.paper}
            </label>
            <select
              id={ids.paper}
              value={paper}
              onChange={(e) => setPaper(e.target.value as Paper)}
            >
              <option value="a4">{t.a4}</option>
              <option value="letter">{t.letter}</option>
            </select>
            <p className="muted small">{t.sizeNote}</p>
          </div>
        </fieldset>

        <div className="print-summary" aria-live="polite">
          {sheets.cardCount === 0 ? (
            <p>{t.empty}</p>
          ) : (
            <>
              <p className="print-summary__count">
                {t.summary(sheets.cardCount, sheets.pages.length)}
              </p>
              {sheets.pages.length > MANY_PAGES && (
                <p className="alert alert--warning small">{t.manyPages(sheets.pages.length)}</p>
              )}
              <p className="muted small">
                {ready ? t.imagesReady : t.loadingImages(images.done, images.total)}
              </p>
            </>
          )}
          {sheets.missingCount > 0 && (
            <p className="alert alert--warning small">{t.notInCatalog(sheets.missingCount)}</p>
          )}
          {failedCards.length > 0 && (
            <div className="alert alert--warning small">
              <p>{t.failed(failedCards.length)}</p>
              <ul>
                {failedCards.map((card) => (
                  <li key={card.key}>{card.name}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="print-actions">
          <button
            type="button"
            className="button"
            disabled={!ready || sheets.cardCount === 0}
            onClick={() => window.print()}
          >
            {t.print}
          </button>
          <span className="muted small">{t.printHint}</span>
        </div>
        <h3 className="print-preview-title">{t.preview}</h3>
      </div>

      <div
        className="print-sheets"
        style={{ '--paper-w': dimensions.w, '--paper-h': dimensions.h } as CSSProperties}
      >
        {sheets.pages.map((page, index) => {
          const onlyVault = page.slots.every((card) => !card || card.vault);
          return (
            <section
              key={index}
              className="print-sheet"
              data-kind={page.kind}
              aria-label={t.pageLabel(index + 1, sheets.pages.length, page.kind === 'back')}
            >
              <div className="print-grid">
                <CutMarks />
                {page.slots.map((card, slot) =>
                  card ? (
                    <PrintCardView
                      key={card.key}
                      card={card}
                      url={urlOf(card)}
                      failed={images.failed}
                      grayscale={grayscale && !card.vault}
                    />
                  ) : (
                    <div key={`empty-${slot}`} className="print-card print-card--blank" />
                  ),
                )}
              </div>
              {!onlyVault && <p className="print-sheet__footer">{t.footer}</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function PrintCardView({
  card,
  url,
  failed,
  grayscale,
}: {
  readonly card: PrintCard;
  readonly url: string | null;
  readonly failed: ReadonlySet<string>;
  readonly grayscale: boolean;
}) {
  const t = useI18n().m.print;
  // Sem imagem (fora do catálogo ou falha ao carregar): nome e cópias no espaço da carta.
  if (!url || failed.has(url))
    return (
      <div className="print-card print-card--text">
        <strong>{card.name}</strong>
        <span>{t.copiesOf(card.quantity)}</span>
      </div>
    );
  return (
    <div className="print-card" data-gray={grayscale || undefined}>
      <img src={url} alt={card.name} loading="eager" decoding="sync" />
      {card.vault && <span className="print-card__badge">{t.vaultBadge}</span>}
    </div>
  );
}

/** Marcas de corte fora da grade, nas linhas entre colunas e entre linhas. */
function CutMarks() {
  const lines = Array.from({ length: PRINT_COLUMNS + 1 }, (_, i) => i);
  return (
    <>
      {lines.map((i) => (
        <span
          key={`v${i}`}
          className="print-mark print-mark--v"
          style={{ left: `${(i / PRINT_COLUMNS) * 100}%` }}
          aria-hidden="true"
        />
      ))}
      {lines.map((i) => (
        <span
          key={`h${i}`}
          className="print-mark print-mark--h"
          style={{ top: `${(i / PRINT_COLUMNS) * 100}%` }}
          aria-hidden="true"
        />
      ))}
    </>
  );
}
