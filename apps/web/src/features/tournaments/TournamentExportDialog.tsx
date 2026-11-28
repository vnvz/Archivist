import { Suspense, lazy, useId, useMemo, useState } from 'react';
import {
  tournamentText,
  tournamentsCsv,
  type Tournament,
  type TournamentExportLabels,
} from '@ga-deckbuilder/core';
import type { Messages } from '../../i18n/en';
import { useI18n } from '../../i18n/store';
import { Modal } from '../../ui/Modal';
import { CopyButton } from '../export/copy-button';
import { useFormatOptions } from '../decks/formats';

/* A imagem carrega o desenho em canvas (e o da imagem do deck): só quando a aba abre. */
const TournamentImageExport = lazy(() =>
  import('./TournamentImageExport').then((module) => ({ default: module.TournamentImageExport })),
);

/** Rótulos do CSV e do texto no idioma atual. */
export function exportLabels(
  m: Messages,
  formatLabel: (id: string) => string,
): TournamentExportLabels {
  const t = m.tournaments;
  return {
    headers: t.csv,
    round: t.round,
    stage: t.stages,
    result: t.csvResults,
    matchType: t.matchTypes,
    started: t.csvStarted,
    decidedBy: t.csvDecidedBy,
    list: t.csvList,
    format: formatLabel,
    record: t.record,
    placement: t.placementText,
  };
}

/*
 * Baixar sem importar `export/export-ui.tsx` (que carrega o gerador de imagem dos decks).
 */
function download(text: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileName(tournaments: readonly Tournament[], fallback: string): string {
  const name = tournaments.length === 1 ? tournaments[0]!.name : fallback;
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `${base || 'tournaments'}.csv`;
}

/**
 * Exportação (spec 09 §8): CSV (uma linha por rodada) e texto; um torneio só também sai
 * como imagem (aba padrão, 2026-11-28). Os nomes dos oponentes são de outras pessoas: ficam
 * fora, a não ser que o usuário marque a opção.
 */
export function TournamentExportDialog(props: {
  readonly tournaments: readonly Tournament[];
  readonly single?: boolean;
  readonly onClose: () => void;
}) {
  const { tournaments } = props;
  const { m } = useI18n();
  const t = m.tournaments;
  const { labelOf } = useFormatOptions();
  const [includeOpponentNames, setNames] = useState(false);
  const [includeListCode, setCode] = useState(false);
  const ids = { names: useId(), namesHelp: useId(), code: useId() };
  const labels = useMemo(() => exportLabels(m, labelOf), [m, labelOf]);
  const options = { includeOpponentNames, includeListCode };
  const text = useMemo(
    () => tournaments.map((x) => tournamentText(x, labels, options)).join('\n\n'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tournaments, labels, includeOpponentNames],
  );
  const hasCode = tournaments.some((x) => x.list?.kind === 'decklist');
  const single = props.single && tournaments.length === 1 ? tournaments[0]! : null;
  const [tab, setTab] = useState<'image' | 'data'>(single ? 'image' : 'data');

  return (
    <Modal
      open
      title={single ? t.exportOne(single.name) : t.exportTitle}
      onClose={props.onClose}
      {...(single ? { className: 'modal--wide modal--sheet tournament-export-modal' } : {})}
    >
      {single && (
        <div className="segmented export-tabs" role="tablist" aria-label={t.exportTabsLabel}>
          {(['image', 'data'] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className="segmented__item"
              onClick={() => setTab(value)}
            >
              {value === 'image' ? t.tabImage : t.tabData}
            </button>
          ))}
        </div>
      )}
      {single && tab === 'image' && (
        <>
          <Suspense fallback={<p className="muted small">{m.exporter.rendering}</p>}>
            <TournamentImageExport tournament={single} />
          </Suspense>
          <div className="form-actions">
            <button type="button" className="button button--secondary" onClick={props.onClose}>
              {m.common.close}
            </button>
          </div>
        </>
      )}
      {tab === 'data' && (
        <div className="form tournament-export">
          <div className="field field--check">
            <input
              id={ids.names}
              type="checkbox"
              checked={includeOpponentNames}
              aria-describedby={ids.namesHelp}
              onChange={(e) => setNames(e.target.checked)}
            />
            <label htmlFor={ids.names}>{t.includeOpponents}</label>
            <p id={ids.namesHelp} className="muted small">
              {t.includeOpponentsHelp}
            </p>
          </div>
          {hasCode && (
            <div className="field field--check">
              <input
                id={ids.code}
                type="checkbox"
                checked={includeListCode}
                onChange={(e) => setCode(e.target.checked)}
              />
              <label htmlFor={ids.code}>{t.includeListCode}</label>
            </div>
          )}

          <h3 className="tournament-export__title">{t.exportCsv}</h3>
          <button
            type="button"
            className="button"
            onClick={() =>
              download(tournamentsCsv(tournaments, labels, options), fileName(tournaments, t.title))
            }
          >
            {t.downloadCsv}
          </button>

          <h3 className="tournament-export__title">{t.exportText}</h3>
          <textarea
            className="tournament-export__text"
            readOnly
            value={text}
            rows={8}
            aria-label={t.exportText}
          />
          <div className="form-actions">
            <CopyButton text={text} label={t.copyText} secondary />
            <button type="button" className="button button--secondary" onClick={props.onClose}>
              {m.common.close}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
