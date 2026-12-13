import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  compareCardsInZone,
  createCardLookup,
  getDefaultEdition,
  matchRecord,
  parseDeckCode,
  ZONES,
  type CatalogCard,
  type Tournament,
  type ZoneId,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { currentTheme } from '../../ui/theme';
import { editionImageUrl } from '../catalog-browser/format';
import { download, fileBase } from '../export/export-ui';
import { IMAGE_SCALE } from '../export/deck-image';
import { useFormatOptions } from '../decks/formats';
import { elementColor } from '../stats/element-colors';
import { cardArtUrl, championsByName, resolveChampion, type ChampionRef } from './ChampionTile';
import { formatEventDate } from './tournament-actions';
import {
  TOURNAMENT_IMAGE_WIDTH,
  renderTournamentImage,
  type ImageChampion,
  type TournamentImageInput,
  type TournamentImageZone,
} from './tournament-image';

/** Zonas da decklist na imagem (as oficiais; Tokens e Maybeboard ficam fora). */
const DECK_ZONES: readonly ZoneId[] = ['material', 'main', 'sideboard', 'pantheon', 'song'];

interface Options {
  readonly name: boolean;
  readonly deck: boolean;
  readonly comments: boolean;
  readonly opponents: boolean;
}

function imageChampion(
  ref: ChampionRef | null,
  data: CatalogData | null,
  byName: Map<string, CatalogCard>,
): ImageChampion | null {
  if (!ref) return null;
  const card = resolveChampion(ref, data, byName);
  return {
    name: card?.name ?? ref.name,
    artUrl: cardArtUrl(card, data),
    colors: (card?.elements ?? []).slice(0, 2).map(elementColor),
  };
}

/** Zonas da decklist congelada no torneio (código GADB1), na ordem do editor. */
function deckZones(code: string, data: CatalogData, locale: Parameters<typeof parseDeckCode>[2]) {
  const preview = parseDeckCode(code, createCardLookup([...data.byId.values()]), locale);
  if (preview.issues.some((issue) => issue.severity === 'error')) return null;
  const zones: TournamentImageZone[] = [];
  for (const zone of DECK_ZONES) {
    const compare = compareCardsInZone(zone);
    const cards = preview.candidates
      .filter((candidate) => candidate.zone === zone)
      .map((candidate) => {
        const card = candidate.matches[0] ?? null;
        const edition = card
          ? (card.editions.find((e) => e.id === candidate.editionId) ?? getDefaultEdition(card))
          : null;
        return {
          name: card?.name ?? candidate.rawName,
          card,
          imageUrl: editionImageUrl(data.imageBaseUrl, edition),
          quantity: candidate.quantity,
        };
      })
      .sort(compare);
    if (cards.length > 0) zones.push({ label: ZONES[zone].label, cards });
  }
  return { name: preview.deckName ?? '', zones };
}

/**
 * Exportar o torneio como imagem (2026-11-28; referência em
 * `referências/ref_tournament_logger`): prévia e chaves do que entra na imagem. Nomes dos
 * oponentes ficam de fora por padrão (spec 09 §7), como no CSV e no texto.
 */
export function TournamentImageExport({ tournament }: { readonly tournament: Tournament }) {
  const { data } = useCatalogContext();
  const { m, locale } = useI18n();
  const t = m.tournaments;
  const x = m.exporter;
  const { labelOf } = useFormatOptions();
  const hasDecklist = tournament.list?.kind === 'decklist';
  const [options, setOptions] = useState<Options>({
    name: true,
    deck: false,
    comments: true,
    opponents: false,
  });
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<
    | { phase: 'rendering' }
    | { phase: 'ready'; missing: readonly string[]; height: number }
    | { phase: 'error'; message: string }
  >({ phase: 'rendering' });
  const [actionError, setActionError] = useState<string | null>(null);
  const byName = useMemo(() => championsByName(data), [data]);
  // `labelOf` muda a cada render: a prévia depende só do texto do formato.
  const formatLabel = labelOf(tournament.format);

  const input = useMemo<TournamentImageInput>(() => {
    const record = matchRecord(tournament.rounds);
    const deck = tournament.deck;
    const list = tournament.list;
    const decklist =
      options.deck && list?.kind === 'decklist' && data ? deckZones(list.code, data, locale) : null;
    return {
      title: options.name ? tournament.name : null,
      date: formatEventDate(tournament.date, locale),
      tags: [formatLabel, tournament.location].filter(Boolean),
      placement: tournament.placement
        ? t.placementOf(tournament.placement, tournament.playerCount)
        : null,
      hero: imageChampion(
        deck?.champion ? { cardId: null, name: deck.champion } : null,
        data,
        byName,
      ),
      deckLine: [deck?.name, deck?.champion].filter(Boolean).join(' — ') || t.noDeck,
      score: `${record.wins} - ${record.losses}${record.draws ? ` - ${record.draws}` : ''}`,
      recordNote:
        record.byes > 0 || record.noShows > 0
          ? t.record(record.wins, record.losses, record.draws, record.byes, record.noShows)
          : null,
      rounds: tournament.rounds.map((round, index) => {
        const start = round.firstGameStart;
        const games = round.games
          ? `${round.games.wins}-${round.games.losses}-${round.games.draws}`
          : '';
        return {
          number: index + 1,
          champion: imageChampion(round.opponentChampion, data, byName),
          title:
            round.opponentChampion?.name ??
            (round.result === 'bye'
              ? t.results.bye
              : round.opponentDeckName || t.results[round.result]),
          chip:
            round.label ||
            (round.stage === 'playoff' && round.result !== 'bye' ? t.stages.playoff : null),
          opponentName: options.opponents && round.opponentName ? round.opponentName : null,
          details: [round.opponentChampion ? round.opponentDeckName : '', games]
            .filter(Boolean)
            .join(' · '),
          dice: start && start.decidedBy === 'random' ? (start.iStarted ? 'won' : 'lost') : null,
          start: start ? (start.iStarted ? t.startBadge.first : t.startBadge.second) : null,
          result: round.result,
          resultShort: t.resultShort[round.result],
          comment: options.comments && round.comment.trim() ? round.comment : null,
        };
      }),
      noRounds: t.noRounds,
      vs: t.imageVs,
      deck: decklist
        ? { title: [t.imageDeck, decklist.name].filter(Boolean).join(' · '), zones: decklist.zones }
        : null,
      madeWith: t.imageMadeWith,
      brand: m.home.title,
      footer: m.image.footer,
      canvasUnavailable: x.imageUnavailable,
    };
  }, [tournament, options, data, byName, locale, formatLabel, t, x, m]);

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
    const theme = currentTheme() === 'light' ? 'light' : 'dark';
    document.fonts.ready
      .then(() => renderTournamentImage(element, input, fonts, theme))
      .then(
        (result) => {
          if (!cancelled)
            setState({ phase: 'ready', missing: result.missingImages, height: result.height });
        },
        (error: unknown) => {
          if (!cancelled)
            setState({
              phase: 'error',
              message: error instanceof Error ? error.message : x.imageError,
            });
        },
      );
    return () => {
      cancelled = true;
    };
  }, [input, x]);

  const toBlob = () =>
    new Promise<Blob>((resolve, reject) => {
      const element = canvas.current;
      if (!element) return reject(new Error(x.imageUnavailable));
      element.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error(x.pngFailed))),
        'image/png',
      );
    });
  const fileName = `${fileBase(tournament.name, 'tournament')}.png`;
  const canShare =
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] });
  const ready = state.phase === 'ready';
  const width = TOURNAMENT_IMAGE_WIDTH * IMAGE_SCALE;
  const height = ready ? state.height * IMAGE_SCALE : 0;
  const set = (key: keyof Options) => (value: boolean) =>
    setOptions((current) => ({ ...current, [key]: value }));

  return (
    <div className="export-image tournament-image">
      <div className="export-image__preview">
        <canvas
          ref={canvas}
          className="export-canvas tournament-image__canvas"
          role="img"
          aria-label={t.imageTitle(tournament.name)}
        />
        {state.phase === 'rendering' && <p className="muted small">{x.rendering}</p>}
      </div>
      <div className="export-image__options">
        <fieldset className="image-switches">
          <legend className="image-switches__title">{t.imageInclude}</legend>
          <Switch
            icon={ICONS.name}
            label={t.imageName}
            checked={options.name}
            onChange={set('name')}
          />
          <Switch
            icon={ICONS.deck}
            label={t.imageDeck}
            hint={hasDecklist ? undefined : t.imageDeckHint}
            checked={hasDecklist && options.deck}
            disabled={!hasDecklist}
            onChange={set('deck')}
          />
          <Switch
            icon={ICONS.comment}
            label={t.imageComments}
            checked={options.comments}
            onChange={set('comments')}
          />
          <Switch
            icon={ICONS.at}
            label={t.imageOpponents}
            hint={t.includeOpponentsHelp}
            checked={options.opponents}
            onChange={set('opponents')}
          />
        </fieldset>
        {!data && <p className="alert small">{x.noCatalog}</p>}
        {state.phase === 'error' && (
          <p className="alert alert--error" role="alert">
            {state.message}
          </p>
        )}
        {ready && state.missing.length > 0 && (
          <p className="alert small" role="status">
            {x.missingImages(state.missing)}
          </p>
        )}
        <div className="export-actions">
          {canShare && (
            <button
              type="button"
              className="button"
              disabled={!ready}
              onClick={() => {
                setActionError(null);
                void toBlob()
                  .then((blob) =>
                    navigator.share({
                      files: [new File([blob], fileName, { type: 'image/png' })],
                      title: tournament.name,
                    }),
                  )
                  .catch((error: unknown) => {
                    if (!(error instanceof DOMException && error.name === 'AbortError'))
                      setActionError(x.shareFailed);
                  });
              }}
            >
              {x.share}
            </button>
          )}
          <button
            type="button"
            className={canShare ? 'button button--secondary' : 'button'}
            disabled={!ready}
            onClick={() => {
              setActionError(null);
              void toBlob().then(
                (blob) => download(blob, fileName),
                (error: unknown) => {
                  console.error(error);
                  setActionError(x.downloadFailed);
                },
              );
            }}
          >
            {x.downloadImage}
          </button>
        </div>
        {actionError && <p className="alert small">{actionError}</p>}
        {ready && <p className="muted small">{t.imageSize(`${width}×${height}`)}</p>}
      </div>
    </div>
  );
}

const ICONS = {
  name: 'M4 7V5h11v2M9.5 5v14M7 19h5M14 12v-1.5h7V12M17.5 10.5V19M16 19h3',
  deck: 'M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5',
  comment: 'M4 5h16v11H9l-5 4V5Z',
  at: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm0 0v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1',
} as const;

function Switch(props: {
  readonly icon: string;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange: (value: boolean) => void;
}): ReactNode {
  const id = useId();
  const hintId = useId();
  return (
    <div className="image-switch" data-disabled={props.disabled || undefined}>
      <span className="image-switch__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <path d={props.icon} />
        </svg>
      </span>
      <span className="image-switch__text">
        <label htmlFor={id}>{props.label}</label>
        {props.hint && (
          <span id={hintId} className="muted small">
            {props.hint}
          </span>
        )}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="image-switch__input"
        checked={props.checked}
        disabled={props.disabled}
        aria-describedby={props.hint ? hintId : undefined}
        onChange={(e) => props.onChange(e.target.checked)}
      />
    </div>
  );
}
