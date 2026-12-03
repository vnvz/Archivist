import { useId, useMemo, useState } from 'react';
import {
  BINDER_ENTRIES_MAX,
  BINDER_NAME_MAX_LENGTH,
  binderCsv,
  binderImportEntries,
  checkName,
  createCardLookup,
  exportBinderText,
  previewBinderImport,
  type Binder,
  type BinderEntry,
  type BinderImportPreview,
  type BinderImportRow,
  type CatalogCard,
  type CsvSeparator,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { Modal } from '../../ui/Modal';
import { ShareBlocked } from '../../ui/NameProblem';
import { routeHref } from '../../routing';
import { rarityLabel } from '../catalog-browser/format';
import { CopyButton } from '../export/copy-button';
import { download, fileBase } from '../export/export-ui';
import { addEntriesToBinder, describeBinderError } from './binder-actions';

type Tab = 'text' | 'csv' | 'import';

/**
 * Exportar (texto, CSV) e importar (texto/CSV com prévia) do binder aberto (spec 12 §8).
 * O CSV leva os ids oficiais e serve de backup do conteúdo; a importação nunca resolve
 * ambiguidade em silêncio e soma quantidades em vez de duplicar entradas.
 */
export function BinderExportDialog({
  open,
  onClose,
  binder,
  readOnly,
  onImport,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly binder: Binder;
  readonly readOnly: boolean;
  /** Junta as entradas no binder aberto (desfazível); `false` se não coube. */
  readonly onImport: (entries: readonly BinderEntry[]) => boolean;
}) {
  const [tab, setTab] = useState<Tab>('text');
  const { m } = useI18n();
  const t = m.binderExport;
  const tabs: readonly Tab[] = readOnly ? ['text', 'csv'] : ['text', 'csv', 'import'];
  const blocked = !checkName(binder.name).ok;
  return (
    <Modal open={open} title={t.title} onClose={onClose} className="modal--wide">
      <div className="segmented export-tabs" role="tablist" aria-label={m.exporter.tabsLabel}>
        {tabs.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className="segmented__item"
            onClick={() => setTab(value)}
          >
            {t.tabs[value]}
          </button>
        ))}
      </div>
      {open &&
        (tab === 'import' ? (
          <ImportPanel binder={binder} onImport={onImport} onDone={onClose} />
        ) : blocked ? (
          <ShareBlocked onClose={onClose} />
        ) : tab === 'text' ? (
          <TextPanel binder={binder} />
        ) : (
          <CsvPanel binder={binder} />
        ))}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onClose}>
          {m.common.close}
        </button>
      </div>
    </Modal>
  );
}

function TextPanel({ binder }: { readonly binder: Binder }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.binderExport;
  const text = exportBinderText(binder, (id) => data?.byId.get(id));
  return (
    <div className="export-panel">
      <p className="muted small">{t.textIntro}</p>
      {!data && <p className="alert small">{t.noCatalog}</p>}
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
              `${fileBase(binder.name, 'binder')}.txt`,
            )
          }
        >
          {m.exporter.downloadTxt}
        </button>
      </div>
    </div>
  );
}

function CsvPanel({ binder }: { readonly binder: Binder }) {
  const { data } = useCatalogContext();
  const { m, locale } = useI18n();
  const t = m.binderExport;
  const [separator, setSeparator] = useState<CsvSeparator>(locale === 'pt-BR' ? ';' : ',');
  const id = useId();
  const csv = useMemo(
    () =>
      binderCsv(binder, (cardId) => data?.byId.get(cardId), {
        separator,
        ...(data ? { rarityLabel: (r: number) => rarityLabel(data.facets, r) } : {}),
      }),
    [binder, data, separator],
  );
  return (
    <div className="export-panel">
      <p className="muted small">{t.csvIntro}</p>
      {!data && <p className="alert small">{t.noCatalog}</p>}
      <label className="field" htmlFor={id}>
        <span className="field__label">{t.separator}</span>
        <select
          id={id}
          value={separator}
          onChange={(e) => setSeparator(e.target.value as CsvSeparator)}
        >
          <option value=";">{t.separatorSemicolon}</option>
          <option value=",">{t.separatorComma}</option>
        </select>
      </label>
      <p className="muted small">{t.csvBackup}</p>
      <div className="export-actions">
        <button
          type="button"
          className="button"
          disabled={binder.entries.length === 0}
          onClick={() =>
            download(
              new Blob([csv], { type: 'text/csv;charset=utf-8' }),
              `${fileBase(binder.name, 'binder')}.csv`,
            )
          }
        >
          {t.downloadCsv}
        </button>
      </div>
    </div>
  );
}

type Destination = 'this' | 'new';
type Choice = { readonly card: CatalogCard; readonly editionId: string };

function ImportPanel({
  binder,
  onImport,
  onDone,
}: {
  readonly binder: Binder;
  readonly onImport: (entries: readonly BinderEntry[]) => boolean;
  readonly onDone: () => void;
}) {
  const { data } = useCatalogContext();
  const { m, number } = useI18n();
  const t = m.binderExport;
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<BinderImportPreview | null>(null);
  const [choices, setChoices] = useState<ReadonlyMap<number, Choice>>(new Map());
  const [destination, setDestination] = useState<Destination>('this');
  const [newName, setNewName] = useState('');
  const [status, setStatus] = useState<
    { kind: 'error'; text: string } | { kind: 'created'; id: string; name: string } | null
  >(null);
  const [busy, setBusy] = useState(false);
  const ids = { text: useId(), file: useId(), name: useId() };
  const lookup = useMemo(() => createCardLookup(data ? [...data.byId.values()] : []), [data]);

  if (!data) return <p className="alert small">{t.noCatalog}</p>;

  const analyze = (source: string) => {
    const next = previewBinderImport(source, lookup, (r) => rarityLabel(data.facets, r));
    setPreview(next);
    setChoices(new Map());
    setStatus(null);
    if (next.title && newName === '') setNewName(next.title.slice(0, BINDER_NAME_MAX_LENGTH));
  };
  const entries = preview ? binderImportEntries(preview, choices) : [];
  const copies = entries.reduce((sum, e) => sum + e.quantity, 0);
  const problems = preview?.rows.filter((r) => r.problem !== null) ?? [];
  const skipped = problems.filter((r) => !choices.has(r.line)).length;

  const confirm = async () => {
    setStatus(null);
    if (destination === 'this') {
      if (onImport(entries)) onDone();
      return;
    }
    setBusy(true);
    try {
      const created = await addEntriesToBinder(
        { newName: newName.trim() || t.defaultName },
        entries,
      );
      setStatus({ kind: 'created', id: created.id, name: created.name });
    } catch (error) {
      setStatus({ kind: 'error', text: describeBinderError(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="export-panel binder-import">
      <p className="muted small">{t.importIntro}</p>
      <label className="field" htmlFor={ids.text}>
        <span className="field__label">{t.importLabel}</span>
        <textarea
          id={ids.text}
          className="export-text"
          rows={8}
          value={text}
          placeholder={t.importPlaceholder}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="export-actions">
        <button
          type="button"
          className="button"
          disabled={text.trim() === ''}
          onClick={() => analyze(text)}
        >
          {t.analyze}
        </button>
        <label className="button button--secondary" htmlFor={ids.file}>
          {t.openFile}
        </label>
        <input
          id={ids.file}
          type="file"
          accept=".txt,.csv,text/plain,text/csv"
          className="visually-hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            void file.text().then((content) => {
              setText(content);
              analyze(content);
            });
          }}
        />
      </div>

      {preview && (
        <section aria-live="polite" className="binder-import__preview">
          {preview.format === 'empty' ? (
            <p className="muted small">{t.nothingFound}</p>
          ) : (
            <>
              <p className="small">
                {t.summary(
                  preview.format === 'csv' ? t.formatCsv : t.formatText,
                  copies,
                  entries.length,
                )}
                {skipped > 0 && ` · ${t.skipped(skipped)}`}
              </p>
              {preview.rows.some((r) => r.assumedEdition) && (
                <p className="price-note">{t.assumedEdition}</p>
              )}
              {problems.length > 0 && (
                <ul className="binder-import__problems">
                  {problems.map((row) => (
                    <ProblemRow
                      key={row.line}
                      row={row}
                      choice={choices.get(row.line) ?? null}
                      onChoose={(choice) => {
                        const next = new Map(choices);
                        if (choice) next.set(row.line, choice);
                        else next.delete(row.line);
                        setChoices(next);
                      }}
                    />
                  ))}
                </ul>
              )}
              <fieldset className="binder-import__destination">
                <legend className="field__label">{t.destination}</legend>
                <label>
                  <input
                    type="radio"
                    name="binder-import-destination"
                    checked={destination === 'this'}
                    onChange={() => setDestination('this')}
                  />{' '}
                  {t.destinationThis(binder.name)}
                </label>
                <label>
                  <input
                    type="radio"
                    name="binder-import-destination"
                    checked={destination === 'new'}
                    onChange={() => setDestination('new')}
                  />{' '}
                  {t.destinationNew}
                </label>
                {destination === 'new' && (
                  <label className="field" htmlFor={ids.name}>
                    <span className="visually-hidden">{t.newName}</span>
                    <input
                      id={ids.name}
                      type="text"
                      value={newName}
                      maxLength={BINDER_NAME_MAX_LENGTH}
                      placeholder={t.defaultName}
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </label>
                )}
              </fieldset>
              <p className="muted small">{t.mergeNote(number(BINDER_ENTRIES_MAX))}</p>
              <div className="export-actions">
                <button
                  type="button"
                  className="button"
                  disabled={entries.length === 0 || busy}
                  onClick={() => void confirm()}
                >
                  {t.confirm(copies)}
                </button>
              </div>
            </>
          )}
        </section>
      )}
      <div role="status" className="small">
        {status?.kind === 'created' && (
          <>
            {t.created(status.name)}{' '}
            <a
              className="button button--ghost button--compact"
              href={routeHref({ name: 'binder', id: status.id })}
            >
              {t.openCreated}
            </a>
          </>
        )}
      </div>
      {status?.kind === 'error' && (
        <p className="alert alert--error small" role="alert">
          {status.text}
        </p>
      )}
    </div>
  );
}

/** Uma linha com problema: o motivo e, quando dá, a escolha (carta/edição) ou "pular". */
function ProblemRow({
  row,
  choice,
  onChoose,
}: {
  readonly row: BinderImportRow;
  readonly choice: Choice | null;
  readonly onChoose: (choice: Choice | null) => void;
}) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.binderExport;
  const id = useId();
  const problem = row.problem;
  if (!problem) return null;

  // Opções: pares (carta, edição) que resolvem a linha.
  const options: Choice[] = [];
  if (problem.kind === 'unknown-card' || problem.kind === 'ambiguous-card') {
    const cards = problem.kind === 'unknown-card' ? problem.suggestions : problem.candidates;
    for (const card of cards) {
      for (const edition of card.editions) options.push({ card, editionId: edition.id });
    }
  } else if (problem.kind === 'unknown-edition' || problem.kind === 'ambiguous-edition') {
    for (const edition of problem.candidates)
      options.push({ card: problem.card, editionId: edition.id });
  }
  const label = (option: Choice) => {
    const edition = option.card.editions.find((e) => e.id === option.editionId);
    return edition
      ? t.option(
          option.card.name,
          edition.set.prefix,
          edition.collectorNumber,
          data ? rarityLabel(data.facets, edition.rarity) : String(edition.rarity),
        )
      : option.card.name;
  };
  const key = (option: Choice) => `${option.card.id}:${option.editionId}`;

  return (
    <li className="binder-import__problem">
      <p className="small">
        <span className="muted">{t.line(row.line)}</span> <code>{row.source}</code>
      </p>
      <p className="small">
        {problem.kind === 'invalid' ? t.invalid[problem.reason] : t.problem[problem.kind]}
      </p>
      {options.length > 0 && (
        <label className="field" htmlFor={id}>
          <span className="visually-hidden">{t.chooseFor(row.line)}</span>
          <select
            id={id}
            value={choice ? key(choice) : ''}
            onChange={(e) => onChoose(options.find((o) => key(o) === e.target.value) ?? null)}
          >
            <option value="">{t.skip}</option>
            {options.slice(0, 60).map((option) => (
              <option key={key(option)} value={key(option)}>
                {label(option)}
              </option>
            ))}
          </select>
        </label>
      )}
    </li>
  );
}
