import { useDeferredValue, useMemo, useState, type ChangeEvent } from 'react';
import {
  DECK_NAME_MAX_LENGTH,
  ZONES,
  buildImportedDeck,
  canChangeFormat,
  cardZoneEligibility,
  countZone,
  createCardLookup,
  getDefaultEdition,
  omnidexSections,
  isDeckCode,
  parseDeckCode,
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
  type ZoneId,
} from '@ga-deckbuilder/core';
import { useCatalogContext, type CatalogData } from '../../catalog/CatalogContext';
import { navigate, routeHref } from '../../routing';
import { newDeckId, nowIso } from '../../services';
import { formatList } from '../catalog-browser/format';
import { describeDeckError, replaceDeckWithImport, saveNewDeck } from '../decks/deck-actions';
import { useFormatOptions } from '../decks/formats';
import { useDeckList } from '../decks/useDeckList';
import { Modal } from '../../ui/Modal';

const DISPLAY_ORDER: readonly ZoneId[] = [
  'material',
  'main',
  'pantheon',
  'sideboard',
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

  return (
    <section className="import-page" aria-labelledby="import-title">
      <div className="page-header">
        <h2 id="import-title">Importar decklist</h2>
        <a className="link-button" href={routeHref({ name: 'decks' })}>
          ← Meus decks
        </a>
      </div>
      {data && snapshot ? (
        <Importer data={data} rulesets={snapshot.rulesets} into={into} />
      ) : (
        <div className="panel" aria-busy={phase === 'loading'}>
          <p>
            {phase === 'error'
              ? 'O catálogo de cartas é necessário para reconhecer os nomes da decklist e está indisponível.'
              : 'Carregando o catálogo de cartas…'}
          </p>
          {message && <p className="muted small">{message}</p>}
          {phase === 'error' && (
            <button type="button" className="button" onClick={reload}>
              Tentar novamente
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Resumo do conteúdo atual de um deck ("12 Material Deck · 60 Main Deck"). */
function deckContents(deck: Deck): string {
  const parts = DISPLAY_ORDER.filter((z) => countZone(deck, z) > 0).map(
    (z) => `${countZone(deck, z)} ${ZONES[z].label}`,
  );
  return parts.length > 0 ? parts.join(' · ') : 'vazio';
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
  const preview = useMemo(
    () =>
      !deferredText.trim() || deferredText.length > MAX_FILE_BYTES
        ? null
        : isDeckCode(deferredText)
          ? parseDeckCode(deferredText, lookup)
          : parseOmnidexText(deferredText, lookup, sections),
    [deferredText, lookup, sections],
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

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setFileError(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError('Arquivo grande demais para uma decklist (máximo de 200 KB).');
      return;
    }
    try {
      setText(await file.text());
      if (!name) setName(file.name.replace(/\.[^.]+$/, '').slice(0, DECK_NAME_MAX_LENGTH));
    } catch {
      setFileError('Não foi possível ler o arquivo.');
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
        name: finalName(target?.name ?? (preview.deckName || 'Deck importado')),
        format,
        now: nowIso(),
      });
      const saved = target
        ? await replaceDeckWithImport(target, deck, deck.name)
        : await saveNewDeck(deck);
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
          <span className="field__label">Decklist (formato do Omnidex) ou código do deck</span>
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
            Abrir arquivo .txt
            <input
              type="file"
              accept=".txt,text/plain"
              className="visually-hidden"
              onChange={(e) => void onFile(e)}
            />
          </label>
          {text && (
            <button type="button" className="link-button" onClick={() => setText('')}>
              Limpar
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
            Texto grande demais para uma decklist (máximo de 200 KB).
          </p>
        )}
        <details className="small">
          <summary>Como deve ser o texto?</summary>
          <p>
            Uma seção por zona, com títulos começando por <code>#</code> (
            <code># Material Deck</code>, <code># Main Deck</code>, <code># Sideboard</code> e{' '}
            <code># Pantheon</code>), e uma linha por carta no formato <code>quantidade nome</code>.
            É o formato exportado e aceito pelo Omnidex. Também são aceitas as seções{' '}
            <code># Tokens</code> e <code># Maybeboard</code>, deste app.
          </p>
          <p>
            Também é possível colar um <strong>código do deck</strong> (começa com{' '}
            <code>GADB1;</code>), gerado em Exportar → Código do deck no editor. Ele traz todas as
            zonas, as edições escolhidas, o nome e o formato.
          </p>
          <pre className="import-example">{EXAMPLE}</pre>
        </details>
      </div>

      <div className="import-preview">
        {!preview ? (
          <p className="empty-state">Cole uma decklist ou abra um arquivo para ver a prévia.</p>
        ) : (
          <>
            <div className="panel import-settings">
              <fieldset className="radio-group">
                <legend className="field__label">Destino</legend>
                <label className="checkbox">
                  <input
                    type="radio"
                    name="import-destination"
                    checked={!replacing}
                    onChange={() => setDestination('new')}
                  />
                  Criar um deck novo
                </label>
                <label className="checkbox">
                  <input
                    type="radio"
                    name="import-destination"
                    checked={replacing}
                    disabled={savedDecks.length === 0}
                    onChange={() => setDestination('replace')}
                  />
                  Substituir o conteúdo de um deck existente
                </label>
              </fieldset>
              {replacing && (
                <label className="field">
                  <span className="field__label">Deck a substituir</span>
                  <select
                    value={targetId ?? ''}
                    onChange={(e) => setTargetId(e.target.value || null)}
                  >
                    <option value="">Escolha um deck…</option>
                    {savedDecks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({labelOf(d.format)}, {deckContents(d)})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {targetMissing && (
                <p className="alert alert--error" role="alert">
                  O deck escolhido não existe mais. Escolha outro ou crie um deck novo.
                </p>
              )}
              {target && (
                <p className="muted small">
                  As zonas e o formato de “{target.name}” serão trocados pela lista importada. O
                  nome (se você não digitar outro), as notas e a data de criação são mantidos.
                </p>
              )}
              <label className="field">
                <span className="field__label">Nome do deck</span>
                <input
                  type="text"
                  value={name}
                  maxLength={DECK_NAME_MAX_LENGTH}
                  placeholder={target?.name ?? (preview.deckName || 'Deck importado')}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <fieldset className="radio-group">
                <legend className="field__label">Formato</legend>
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
                  A lista tem a seção {missingZones.map((z) => ZONES[z].label).join(', ')}, que não
                  existe no formato {labelOf(format)}. Escolha o formato Pantheon.
                </p>
              )}
              {formatBlocked && target && (
                <p className="alert alert--error" role="alert">
                  “{target.name}” é {labelOf(target.format)} e a importação é {labelOf(format)}: o
                  formato Pantheon é definido na criação do deck. Importe como um deck novo.
                </p>
              )}
            </div>

            {lineErrors.length > 0 && (
              <div className="alert alert--error">
                <p>
                  <strong>
                    {lineErrors.length}{' '}
                    {lineErrors.length === 1 ? 'linha não pôde' : 'linhas não puderam'} ser lida
                    {lineErrors.length === 1 ? '' : 's'}:
                  </strong>
                </p>
                <ul className="import-issues">
                  {lineErrors.map((issue, i) => (
                    <li key={i}>
                      {issue.line !== undefined && (
                        <span className="muted">Linha {issue.line}: </span>
                      )}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {skipped.length > 0 && (
              <p className="alert small">
                {skipped.length === 1
                  ? '1 linha precisa da sua decisão'
                  : `${skipped.length} linhas precisam da sua decisão`}{' '}
                (destacadas em amarelo abaixo): escolha a carta certa ou deixe como “Não importar”.
              </p>
            )}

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

            <div className="panel import-summary" role="status" aria-live="polite">
              <p>
                <strong>{totalCards}</strong>{' '}
                {totalCards === 1 ? 'carta será importada' : 'cartas serão importadas'}
                {skipped.length > 0 && (
                  <>
                    {' '}
                    · <strong>{skipped.length}</strong>{' '}
                    {skipped.length === 1
                      ? 'linha não será importada'
                      : 'linhas não serão importadas'}
                    : {skipped.map((c) => `${c.quantity} ${c.rawName}`).join(', ')}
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
                {saving
                  ? target
                    ? 'Substituindo…'
                    : 'Criando…'
                  : target
                    ? 'Substituir deck…'
                    : 'Criar deck'}
              </button>
            </div>
          </>
        )}
        <Modal
          open={confirming && target !== null}
          title="Substituir o conteúdo do deck?"
          onClose={() => setConfirming(false)}
        >
          {target && (
            <>
              <p>
                O conteúdo atual de <strong>{target.name}</strong> ({labelOf(target.format)},{' '}
                {deckContents(target)}) será trocado por <strong>{totalCards}</strong>{' '}
                {totalCards === 1 ? 'carta importada' : 'cartas importadas'} no formato{' '}
                {labelOf(format)}.
              </p>
              <p className="muted small">
                Não é possível desfazer. Para guardar a versão atual, duplique o deck antes.
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => setConfirming(false)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="button button--danger"
                  onClick={() => void create()}
                >
                  Substituir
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
              {' '}
              (linha {line}:{' '}
              {status === 'ambiguous'
                ? `${matches.length} cartas com este nome`
                : 'não encontrada no catálogo'}
              )
            </span>
          </>
        )}
        {card && wrongZone(card) && (
          <span
            className="badge badge--warn"
            title="As regras oficiais do formato não aceitam esta carta nesta seção."
          >
            zona incorreta
          </span>
        )}
      </span>
      {status !== 'ok' && (
        <select
          className="import-row__choice"
          aria-label={`Escolha para "${rawName}" (linha ${line})`}
          value={choice ?? ''}
          onChange={(e) => onChoose(line, e.target.value || null)}
        >
          <option value="">
            {status === 'ambiguous' ? 'Escolha a carta… (não importar)' : 'Não importar'}
          </option>
          {(status === 'ambiguous' ? matches : suggestions).map((option) => (
            <option key={option.id} value={option.id}>
              {status === 'ambiguous' ? '' : 'Substituir por: '}
              {option.name} — {cardDetail(option, data)}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}
