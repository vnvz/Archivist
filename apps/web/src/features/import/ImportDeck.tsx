import { useDeferredValue, useId, useMemo, useState, type ChangeEvent } from 'react';
import {
  DECK_NAME_MAX_LENGTH,
  ZONES,
  buildImportedDeck,
  canChangeFormat,
  checkName,
  cardZoneEligibility,
  countZone,
  createCardLookup,
  getDefaultEdition,
  omnidexSections,
  isDeckCode,
  parseDeckCode,
  splitDeckCodes,
  parseOmnidexText,
  resolveCandidate,
  suggestedImportFormat,
  zonesMissingInFormat,
  type CardId,
  type CatalogCard,
  type Deck,
  type DeckId,
  type FormatId,
  type ImportCandidate,
  type ImportPreview,
  type Locale,
  type ZoneId,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import type { Messages } from '../../i18n/en';
import { navigate, routeHref } from '../../routing';
import { newDeckId, nowIso } from '../../services';
import { formatList } from '../catalog-browser/format';
import { describeDeckError, replaceDeckWithImport, saveNewDeck } from '../decks/deck-actions';
import { track } from '../../usage/usage';
import { useFormatOptions } from '../decks/formats';
import { useDeckList } from '../decks/useDeckList';
import { Modal } from '../../ui/Modal';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import { Bump } from '../../ui/Bump';

const DISPLAY_ORDER: readonly ZoneId[] = [
  'material',
  'main',
  'pantheon',
  'sideboard',
  'song',
  'tokens',
  'maybeboard',
];
const MAX_FILE_BYTES = 200_000;

const EXAMPLE = `# Material Deck
1 Spirit of Fire
1 Silvie, Wilds Whisperer

# Main Deck
4 Slime Eruption
3 Baby Gray Slime

# Sideboard
2 Creative Tinder`;

/**
 * Tela de importação de decklists (texto do Omnidex ou código do deck).
 * `into`: deck cujo conteúdo será substituído (rota `#/import/:id`).
 */
export function ImportDeck({ into = null }: { readonly into?: DeckId | null }) {
  const { data, snapshot, phase, message, reload } = useCatalogContext();
  const { m } = useI18n();
  const t = m.importer;

  return (
    <section className="import-page" aria-labelledby="import-title">
      <div className="page-header">
        <h2 id="import-title">{t.title}</h2>
        {/* Os dois links juntos à direita (soltos, o do meio flutuava no centro da linha). */}
        <div className="page-header__actions">
          <a className="button button--ghost button--compact" href={routeHref({ name: 'backup' })}>
            {m.backup.restoreLink}
          </a>
          <a className="button button--ghost button--compact" href={routeHref({ name: 'decks' })}>
            {t.myDecks}
          </a>
        </div>
      </div>
      {data && snapshot ? (
        <Importer data={data} rulesets={snapshot.rulesets} into={into} />
      ) : (
        <div className="panel" aria-busy={phase === 'loading'}>
          <p>{phase === 'error' ? t.catalogNeeded : t.catalogLoading}</p>
          {message && <p className="muted small">{message}</p>}
          {phase === 'error' && (
            <button type="button" className="button" onClick={reload}>
              {m.common.retry}
            </button>
          )}
          {phase === 'error' && <ReportProblemButton />}
        </div>
      )}
    </section>
  );
}

/** Resumo do conteúdo atual de um deck ("12 Material Deck · 60 Main Deck"). */
function deckContents(deck: Deck, t: Messages['importer']): string {
  const parts = DISPLAY_ORDER.filter((z) => countZone(deck, z) > 0).map(
    (z) => `${countZone(deck, z)} ${ZONES[z].label}`,
  );
  return parts.length > 0 ? parts.join(' · ') : t.empty;
}

/** Importa de uma vez um backup (um código de deck por linha) como decks novos. */
function BackupImport({
  codes,
  lookup,
  locale,
}: {
  readonly codes: readonly string[];
  readonly lookup: ReturnType<typeof createCardLookup>;
  readonly locale: Locale;
}) {
  const { m } = useI18n();
  const t = m.importer;
  const [state, setState] = useState<
    | { readonly phase: 'idle' | 'running' }
    | {
        readonly phase: 'done';
        readonly imported: number;
        readonly failed: number;
        readonly left: number;
      }
  >({ phase: 'idle' });

  const run = async () => {
    setState({ phase: 'running' });
    let imported = 0;
    let failed = 0;
    let left = 0;
    for (const code of codes) {
      try {
        const preview = parseDeckCode(code, lookup, locale);
        if (preview.issues.some((i) => i.severity === 'error') || preview.candidates.length === 0) {
          failed += 1;
          continue;
        }
        const format = suggestedImportFormat(preview, 'STANDARD');
        if (zonesMissingInFormat(preview, format).length > 0) {
          failed += 1;
          continue;
        }
        const wanted = preview.deckName && checkName(preview.deckName).ok ? preview.deckName : null;
        const { deck } = buildImportedDeck({
          preview,
          choices: new Map(),
          id: newDeckId(),
          name: wanted ?? m.importer.defaultName,
          format,
          now: nowIso(),
        });
        left += preview.candidates.filter((c) => !resolveCandidate(c, new Map())).length;
        await saveNewDeck(deck);
        imported += 1;
      } catch {
        failed += 1;
      }
    }
    setState({ phase: 'done', imported, failed, left });
  };

  if (state.phase === 'done') {
    return (
      <div className="import-summary" role="status" aria-live="polite">
        <p>
          <strong>{t.bulkDone(state.imported)}</strong>
          {state.left > 0 && <> {t.bulkSkipped(state.left)}</>}
          {state.failed > 0 && <> {t.bulkFailed(state.failed)}</>}
        </p>
        <a className="button" href={routeHref({ name: 'decks' })}>
          {t.bulkGoToDecks}
        </a>
      </div>
    );
  }
  return (
    <div className="import-summary" role="status" aria-live="polite">
      <p>{t.bulkFound(codes.length)}</p>
      <button
        type="button"
        className="button"
        disabled={state.phase === 'running'}
        onClick={() => void run()}
      >
        {state.phase === 'running' ? t.bulkImporting : t.bulkImport(codes.length)}
      </button>
    </div>
  );
}

function Importer({
  data,
  rulesets,
  into,
}: {
  readonly data: CatalogData;
  readonly rulesets: Parameters<typeof omnidexSections>[0];
  readonly into: DeckId | null;
}) {
  const { options, labelOf } = useFormatOptions();
  const { m, locale } = useI18n();
  const t = m.importer;
  const deckList = useDeckList();
  const savedDecks = deckList.records.flatMap((r) => (r.kind === 'deck' ? [r.deck] : []));
  const [destination, setDestination] = useState<'new' | 'replace'>(into ? 'replace' : 'new');
  const [targetId, setTargetId] = useState<DeckId | null>(into);
  const [confirming, setConfirming] = useState(false);
  const lookup = useMemo(() => createCardLookup([...data.byId.values()]), [data]);
  const sections = useMemo(() => omnidexSections(rulesets), [rulesets]);

  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [chosenFormat, setChosenFormat] = useState<FormatId | null>(null);
  const [choices, setChoices] = useState<ReadonlyMap<number, CardId | null>>(new Map());
  const [fileError, setFileError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const deferredText = useDeferredValue(text);
  // Mesmo limite dos arquivos: um texto colado enorme travaria a aba.
  const tooLong = text.length > MAX_FILE_BYTES;
  // Backup de todos os decks (um código por linha): importação em lote, sem prévia individual.
  const backupCodes = useMemo(
    () => (deferredText.length > MAX_FILE_BYTES ? [] : splitDeckCodes(deferredText)),
    [deferredText],
  );
  const isBackup = backupCodes.length > 1;
  const preview = useMemo(
    () =>
      !deferredText.trim() || deferredText.length > MAX_FILE_BYTES || isBackup
        ? null
        : isDeckCode(deferredText)
          ? parseDeckCode(deferredText, lookup, locale)
          : parseOmnidexText(deferredText, lookup, sections, locale),
    [deferredText, lookup, sections, locale, isBackup],
  );

  const format =
    chosenFormat ?? (preview ? suggestedImportFormat(preview, 'STANDARD') : 'STANDARD');
  const missingZones = preview ? zonesMissingInFormat(preview, format) : [];
  const resolved = preview?.candidates.filter((c) => resolveCandidate(c, choices)) ?? [];
  const skipped = preview?.candidates.filter((c) => !resolveCandidate(c, choices)) ?? [];
  const lineErrors = preview?.issues.filter((i) => i.severity === 'error') ?? [];
  const totalCards = resolved.reduce((sum, c) => sum + c.quantity, 0);
  const replacing = destination === 'replace';
  const target = replacing ? (savedDecks.find((d) => d.id === targetId) ?? null) : null;
  const targetMissing =
    replacing && deckList.phase === 'ready' && targetId !== null && target === null;
  const formatBlocked = target !== null && !canChangeFormat(target.format, format);
  const canCreate =
    preview !== null &&
    resolved.length > 0 &&
    missingZones.length === 0 &&
    !saving &&
    (!replacing || (target !== null && !formatBlocked));
  const finalName = (fallback: string) => name.trim() || fallback;
  // Nome trazido pela lista (código do deck): se o filtro recusar, o deck não é descartado;
  // o nome padrão entra no lugar e a pessoa pode digitar outro.
  const importedNameBlocked = !target && !!preview?.deckName && !checkName(preview.deckName).ok;
  const suggestedName =
    target?.name ?? (preview?.deckName && !importedNameBlocked ? preview.deckName : t.defaultName);
  const nameProblemId = useId();
  const nameProblem = useNameProblem(name, 'deck', target?.name);

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setFileError(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError(t.fileTooLarge);
      return;
    }
    try {
      setText(await file.text());
      if (!name) setName(file.name.replace(/\.[^.]+$/, '').slice(0, DECK_NAME_MAX_LENGTH));
    } catch {
      setFileError(t.fileUnreadable);
    }
  };

  const create = async () => {
    if (!preview) return;
    setSaving(true);
    setSaveError(null);
    setConfirming(false);
    try {
      const { deck } = buildImportedDeck({
        preview,
        choices,
        id: target?.id ?? newDeckId(),
        name: finalName(suggestedName),
        format,
        now: nowIso(),
      });
      const saved = target
        ? await replaceDeckWithImport(target, deck, deck.name)
        : await saveNewDeck(deck);
      track('feature', 'deck-import');
      navigate({ name: 'deck', id: saved.id });
    } catch (error) {
      setSaveError(describeDeckError(error));
      setSaving(false);
    }
  };

  return (
    <div className="import-layout">
      <div className="import-input panel">
        <label className="field">
          <span className="field__label">{t.inputLabel}</span>
          <textarea
            className="import-textarea"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={16}
            spellCheck={false}
            placeholder={EXAMPLE}
          />
        </label>
        <div className="import-file">
          <label className="button button--secondary">
            {t.openFile}
            <input
              type="file"
              accept=".txt,text/plain"
              className="visually-hidden"
              onChange={(e) => void onFile(e)}
            />
          </label>
          {text && (
            <button type="button" className="button button--ghost" onClick={() => setText('')}>
              {m.common.clear}
            </button>
          )}
        </div>
        {fileError && (
          <p className="alert alert--error" role="alert">
            {fileError}
          </p>
        )}
        {tooLong && (
          <p className="alert alert--error" role="alert">
            {t.textTooLarge}
          </p>
        )}
        {isBackup && <BackupImport codes={backupCodes} lookup={lookup} locale={locale} />}
        {/* Ao lado da lista colada (coluna fixa no desktop): o botão fica à vista sem rolar a prévia. */}
        {preview && (
          <div className="import-summary" role="status" aria-live="polite">
            <p>
              <strong>
                <Bump value={totalCards}>{totalCards}</Bump>
              </strong>{' '}
              {t.willImport(totalCards)}
              {skipped.length > 0 && (
                <>
                  {' '}
                  · <strong>{skipped.length}</strong> {t.willSkip(skipped.length)}:{' '}
                  {skipped.map((c) => `${c.quantity} ${c.rawName}`).join(', ')}
                </>
              )}
            </p>
            {saveError && (
              <p className="alert alert--error" role="alert">
                {saveError}
              </p>
            )}
            <button
              type="button"
              className="button"
              disabled={!canCreate}
              onClick={() => (target ? setConfirming(true) : void create())}
            >
              {saving ? (target ? t.replacing : t.creating) : target ? t.replaceDeck : t.createDeck}
            </button>
          </div>
        )}
        <details className="small">
          <summary>{t.howTitle}</summary>
          <p>
            {t.howSections}
            <code>#</code> (<code># Material Deck</code>, <code># Main Deck</code>,{' '}
            <code># Sideboard</code>
            {t.howSectionsAnd}
            <code># Pantheon</code>
            {t.howLines}
            <code>{t.howLinesFormat}</code>
            {t.howOmnidex}
            <code># Tokens</code>
            {t.howSectionsAnd}
            <code># Maybeboard</code>
            {t.howAppSections}
          </p>
          <p>
            {t.howCodeLead}
            <strong>{t.howCodeStrong}</strong>
            {t.howCodeStarts}
            <code>GADB1;</code>
            {t.howCodeTail}
          </p>
          <pre className="import-example">{EXAMPLE}</pre>
        </details>
      </div>

      <div className="import-preview">
        {!preview ? (
          <p className="empty-state">{t.previewEmpty}</p>
        ) : (
          <>
            <div className="panel import-settings">
              <fieldset className="radio-group">
                <legend className="field__label">{t.destination}</legend>
                <label className="checkbox">
                  <input
                    type="radio"
                    name="import-destination"
                    checked={!replacing}
                    onChange={() => setDestination('new')}
                  />
                  {t.createNew}
                </label>
                <label className="checkbox">
                  <input
                    type="radio"
                    name="import-destination"
                    checked={replacing}
                    disabled={savedDecks.length === 0}
                    onChange={() => setDestination('replace')}
                  />
                  {t.replaceExisting}
                </label>
              </fieldset>
              {replacing && (
                <label className="field">
                  <span className="field__label">{t.deckToReplace}</span>
                  <select
                    value={targetId ?? ''}
                    onChange={(e) => setTargetId(e.target.value || null)}
                  >
                    <option value="">{t.chooseDeck}</option>
                    {savedDecks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({labelOf(d.format)}, {deckContents(d, t)})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {targetMissing && (
                <p className="alert alert--error" role="alert">
                  {t.targetMissing}
                </p>
              )}
              {target && <p className="muted small">{t.replaceNote(target.name)}</p>}
              <label className="field">
                <span className="field__label">{t.deckName}</span>
                <input
                  type="text"
                  value={name}
                  maxLength={DECK_NAME_MAX_LENGTH}
                  placeholder={suggestedName}
                  aria-invalid={nameProblem ? true : undefined}
                  aria-describedby={nameProblemId}
                  onChange={(e) => setName(e.target.value)}
                />
                <NameProblem
                  id={nameProblemId}
                  message={
                    nameProblem ??
                    (importedNameBlocked && !name.trim()
                      ? m.names.importReplaced(t.defaultName)
                      : null)
                  }
                />
              </label>
              <fieldset className="radio-group">
                <legend className="field__label">{t.format}</legend>
                {options.map((option) => (
                  <label key={option.value} className="checkbox">
                    <input
                      type="radio"
                      name="import-format"
                      value={option.value}
                      checked={format === option.value}
                      onChange={() => setChosenFormat(option.value)}
                    />
                    {option.label}
                  </label>
                ))}
              </fieldset>
              {missingZones.length > 0 && (
                <p className="alert alert--error" role="alert">
                  {t.missingZones(
                    missingZones.map((z) => ZONES[z].label).join(', '),
                    labelOf(format),
                  )}
                </p>
              )}
              {formatBlocked && target && (
                <p className="alert alert--error" role="alert">
                  {t.formatBlocked(target.name, labelOf(target.format), labelOf(format))}
                </p>
              )}
            </div>

            {lineErrors.length > 0 && (
              <div className="alert alert--error">
                <p>
                  <strong>{t.lineErrors(lineErrors.length)}</strong>
                </p>
                <ul className="import-issues">
                  {lineErrors.map((issue, i) => (
                    <li key={i}>
                      {issue.line !== undefined && (
                        <span className="muted">{t.line(issue.line)}</span>
                      )}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {skipped.length > 0 && <p className="alert small">{t.needDecision(skipped.length)}</p>}

            <PreviewSections
              preview={preview}
              data={data}
              format={format}
              rulesets={rulesets}
              choices={choices}
              onChoose={(line, cardId) =>
                setChoices((current) => new Map(current).set(line, cardId))
              }
            />
          </>
        )}
        <Modal
          open={confirming && target !== null}
          title={t.confirmTitle}
          onClose={() => setConfirming(false)}
        >
          {target && (
            <>
              <p>
                {t.confirmLead}
                <strong>{target.name}</strong>
                {t.confirmMiddle(labelOf(target.format), deckContents(target, t))}
                <strong>{totalCards}</strong>
                {t.confirmTail(totalCards, labelOf(format))}
              </p>
              <p className="muted small">{t.confirmNote}</p>
              <div className="form-actions">
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => setConfirming(false)}
                >
                  {m.common.cancel}
                </button>
                <button
                  type="button"
                  className="button button--danger"
                  onClick={() => void create()}
                >
                  {t.replace}
                </button>
              </div>
            </>
          )}
        </Modal>
      </div>
    </div>
  );
}

function cardDetail(card: CatalogCard, data: CatalogData): string {
  const parts = [
    formatList(card.classes, data.facets.classes),
    formatList(card.elements, data.facets.elements),
    getDefaultEdition(card)?.set.prefix,
  ].filter(Boolean);
  return parts.join(' · ');
}

function PreviewSections(props: {
  readonly preview: ImportPreview;
  readonly data: CatalogData;
  readonly format: FormatId;
  readonly rulesets: Parameters<typeof omnidexSections>[0];
  readonly choices: ReadonlyMap<number, CardId | null>;
  readonly onChoose: (line: number, cardId: CardId | null) => void;
}) {
  const { preview, data, format, rulesets, choices, onChoose } = props;
  const ruleset = rulesets[format];
  const zones = DISPLAY_ORDER.filter((z) => preview.candidates.some((c) => c.zone === z));

  return (
    <>
      {zones.map((zone) => {
        const rows = preview.candidates.filter((c) => c.zone === zone);
        const count = rows.reduce((sum, c) => sum + c.quantity, 0);
        return (
          <section key={zone} className="panel import-zone" aria-label={ZONES[zone].label}>
            <h3 className="deck-zone__title">
              {ZONES[zone].label}
              <span className="deck-zone__count">{count}</span>
            </h3>
            <ul className="import-rows">
              {rows.map((candidate) => (
                <ImportRow
                  key={candidate.line}
                  candidate={candidate}
                  data={data}
                  choice={choices.get(candidate.line) ?? null}
                  onChoose={onChoose}
                  wrongZone={(card) =>
                    ruleset !== undefined &&
                    cardZoneEligibility(card, zone, ruleset) === 'not-allowed'
                  }
                />
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function ImportRow(props: {
  readonly candidate: ImportCandidate;
  readonly data: CatalogData;
  readonly choice: CardId | null;
  readonly onChoose: (line: number, cardId: CardId | null) => void;
  readonly wrongZone: (card: CatalogCard) => boolean;
}) {
  const { candidate, data, choice, onChoose, wrongZone } = props;
  const { matches, suggestions, line, quantity, rawName } = candidate;
  const card = resolveCandidate(candidate, choice ? new Map([[line, choice]]) : new Map());
  const status = matches.length === 1 ? 'ok' : matches.length > 1 ? 'ambiguous' : 'missing';
  const t = useI18n().m.importer;

  return (
    <li className="import-row" data-status={card ? 'ok' : status}>
      <span className="import-row__qty">{quantity}</span>
      <span className="import-row__name">
        {status === 'ok' ? (
          <>
            <span aria-hidden="true">✓ </span>
            {card?.name}
          </>
        ) : (
          <>
            <span className="import-row__raw">{rawName}</span>
            <span className="muted small">
              {t.lineStatus(line, status === 'ambiguous' ? t.sameName(matches.length) : t.notFound)}
            </span>
          </>
        )}
        {card && wrongZone(card) && (
          <span className="badge badge--warn" title={t.wrongZoneTitle}>
            {t.wrongZone}
          </span>
        )}
      </span>
      {status !== 'ok' && (
        <select
          className="import-row__choice"
          aria-label={t.choiceLabel(rawName, line)}
          value={choice ?? ''}
          onChange={(e) => onChoose(line, e.target.value || null)}
        >
          <option value="">{status === 'ambiguous' ? t.chooseCard : t.doNotImport}</option>
          {(status === 'ambiguous' ? matches : suggestions).map((option) => (
            <option key={option.id} value={option.id}>
              {status === 'ambiguous' ? '' : t.replaceWith}
              {option.name} — {cardDetail(option, data)}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}
