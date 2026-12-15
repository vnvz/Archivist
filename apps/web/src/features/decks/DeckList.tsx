import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  DECK_NAME_MAX_LENGTH,
  PANTHEON_FORMAT,
  FOLDER_MAX_LENGTH,
  ZONES,
  checkName,
  collectOrganization,
  countZone,
  encodeDeckBackup,
  matchesOrganization,
  visibleZones,
  type Deck,
  type DeckId,
  type FormatId,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { navigate, routeHref } from '../../routing';
import { BannerArt } from '../../ui/BannerArt';
import { BrandMark } from '../../ui/BrandMark';
import { CopyIcon, FolderIcon, PencilIcon, TrashIcon } from '../../ui/icons';
import { callNumber } from './call-number';
import { deckChampion } from './deck-champion';
import { elementAccent } from '../stats/element-colors';
import { useDeckValidation } from '../deck-editor/validation';
import { ChipGroup } from '../../ui/ChipGroup';
import { Modal } from '../../ui/Modal';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import {
  createNewDeck,
  deleteDeck,
  describeDeckError,
  duplicateExistingDeck,
  organizeDeck,
  renameExistingDeck,
  toggleFavorite,
} from './deck-actions';
import { useAccount } from '../../account/account';
import { useFormatOptions } from './formats';
import { useDeckList } from './useDeckList';
import { Bump } from '../../ui/Bump';
import { requestDeletion, useHiddenByDeletion } from '../../ui/pending-deletion';

type DialogState =
  | { readonly kind: 'none' }
  | { readonly kind: 'create' }
  | { readonly kind: 'rename'; readonly deck: Deck }
  | { readonly kind: 'organize'; readonly deck: Deck };

/** Tela inicial: decks salvos neste navegador e ações de gerenciamento. */
export function DeckList() {
  const { phase, records: allRecords, message, refresh } = useDeckList();
  // Itens com exclusão pendente (aviso com "Desfazer") já somem da lista.
  const hiddenByDeletion = useHiddenByDeletion();
  const records = allRecords.filter(
    (r) => !hiddenByDeletion.has(r.kind === 'deck' ? r.deck.id : r.id),
  );
  const { labelOf } = useFormatOptions();
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [actionError, setActionError] = useState<string | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  /** `undefined` = todas as pastas; `null` = sem pasta. */
  const [folderFilter, setFolderFilter] = useState<string | null | undefined>(undefined);
  const [tagFilter, setTagFilter] = useState<readonly string[]>([]);
  const { m } = useI18n();
  const t = m.deckList;
  const signedIn = useAccount().status === 'signed-in';
  const close = () => setDialog({ kind: 'none' });
  const decks = records.flatMap((r) => (r.kind === 'deck' ? [r.deck] : []));
  const organization = collectOrganization(decks);
  const favorites = decks.filter((d) => d.favorite).length;
  const showOnlyFavorites = onlyFavorites && favorites > 0;
  // Filtros que apontam para pastas/tags que não existem mais são ignorados.
  const folder =
    folderFilter === undefined || folderFilter === null
      ? folderFilter
      : organization.folders.find((f) => f.name === folderFilter)?.name;
  const tags = tagFilter.filter((t) => organization.tags.some((o) => o.name === t));
  const filtering = showOnlyFavorites || folder !== undefined || tags.length > 0;
  const visible = records.filter(
    (r) =>
      r.kind !== 'deck' ||
      ((!showOnlyFavorites || r.deck.favorite) && matchesOrganization(r.deck, folder, tags)),
  );
  const hiddenCount = records.length - visible.length;

  /** Excluir: some na hora, com "Desfazer" no aviso (ui/pending-deletion.ts). */
  const askDelete = (id: DeckId, name: string) =>
    requestDeletion({
      id,
      text: t.deletedNotice(name),
      commit: () => deleteDeck(id),
      failedText: m.common.deleteFailed(name),
    });
  const run = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(describeDeckError(error));
      refresh();
    }
  };

  /** Backup: um arquivo de texto com um código por deck (a importação aceita o arquivo inteiro). */
  const exportAll = async () => {
    setActionError(null);
    try {
      const { download } = await import('../export/export-ui');
      download(
        new Blob([encodeDeckBackup(decks)], { type: 'text/plain;charset=utf-8' }),
        `archivist-decks-${new Date().toISOString().slice(0, 10)}.txt`,
      );
    } catch (error) {
      setActionError(describeDeckError(error));
    }
  };

  return (
    <section className="deck-list" aria-labelledby="deck-list-title">
      <div className="page-header">
        <h2 id="deck-list-title">{t.title}</h2>
        <div className="page-header__actions">
          {decks.length > 0 && (
            <button
              type="button"
              className="button button--secondary"
              title={t.exportAllHint}
              onClick={() => void exportAll()}
            >
              {t.exportAll}
            </button>
          )}
          <a className="button button--secondary" href={routeHref({ name: 'import' })}>
            {t.importButton}
          </a>
          <button type="button" className="button" onClick={() => setDialog({ kind: 'create' })}>
            {t.newDeck}
          </button>
        </div>
      </div>
      <p className="muted small">{signedIn ? t.introSynced : t.intro}</p>

      {actionError && (
        <p className="alert alert--error" role="alert">
          {actionError}
        </p>
      )}

      {phase === 'loading' && <p className="muted">{t.loading}</p>}
      {phase === 'error' && (
        <div className="alert alert--error" role="alert">
          <p>{message}</p>
          <button type="button" className="button button--secondary" onClick={refresh}>
            {m.common.retry}
          </button>
          <ReportProblemButton />
        </div>
      )}
      {phase === 'ready' && records.length === 0 && (
        <Welcome onCreate={() => setDialog({ kind: 'create' })} />
      )}

      {/*
        Sempre à vista quando há decks: favoritar o primeiro (ou tirar o último) não faz o
        filtro surgir ou sumir e empurrar a lista. Sem favoritos, "Favoritos (0)" fica desabilitado.
      */}
      {records.length > 0 && (
        <div className="segmented deck-filter" role="radiogroup" aria-label={t.show}>
          <button
            type="button"
            role="radio"
            aria-checked={!showOnlyFavorites}
            className="segmented__item"
            onClick={() => setOnlyFavorites(false)}
          >
            {t.all(records.length)}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={showOnlyFavorites}
            className="segmented__item"
            disabled={favorites === 0}
            onClick={() => setOnlyFavorites(true)}
          >
            {t.favorites(favorites)}
          </button>
        </div>
      )}

      {(organization.folders.length > 0 || organization.tags.length > 0) && (
        <div className="deck-filters">
          {organization.folders.length > 0 && (
            <label className="field">
              <span className="field__label">{t.folder}</span>
              <select
                value={folder === undefined ? '' : folder === null ? '\u0000' : folder}
                onChange={(e) =>
                  setFolderFilter(
                    e.target.value === ''
                      ? undefined
                      : e.target.value === '\u0000'
                        ? null
                        : e.target.value,
                  )
                }
              >
                <option value="">{t.allFolders}</option>
                {organization.folders.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.name} ({f.count})
                  </option>
                ))}
                <option value={'\u0000'}>{t.noFolder}</option>
              </select>
            </label>
          )}
          {organization.tags.length > 0 && (
            <ChipGroup
              legend={t.tags}
              options={organization.tags.map((t) => ({
                value: t.name,
                label: `${t.name} (${t.count})`,
              }))}
              selected={tags}
              onChange={setTagFilter}
            />
          )}
        </div>
      )}
      {filtering && (
        <p className="muted small" role="status">
          {t.showing(visible.length, records.length)}{' '}
          <button
            type="button"
            className="button button--ghost button--compact"
            onClick={() => {
              setOnlyFavorites(false);
              setFolderFilter(undefined);
              setTagFilter([]);
            }}
          >
            {t.clearFilters}
          </button>
          {hiddenCount === records.length && t.noMatch}
        </p>
      )}

      <ul className="deck-cards">
        {visible.map((record) =>
          record.kind === 'deck' ? (
            <DeckCard
              key={record.deck.id}
              deck={record.deck}
              formatLabel={labelOf(record.deck.format)}
              onFavorite={() => run(() => toggleFavorite(record.deck))}
              onRename={() => setDialog({ kind: 'rename', deck: record.deck })}
              onOrganize={() => setDialog({ kind: 'organize', deck: record.deck })}
              onDuplicate={() => run(() => duplicateExistingDeck(record.deck))}
              onDelete={() => askDelete(record.deck.id, record.deck.name)}
            />
          ) : (
            <li key={record.id} className="deck-card deck-card--unreadable">
              <div className="deck-card__body">
                <p className="deck-card__name">{t.unreadable}</p>
                <p className="small">
                  {record.problem === 'future-version' ? t.futureVersion : t.corrupted}
                </p>
                <p className="muted small">{record.message}</p>
              </div>
              <div className="deck-card__actions">
                <button
                  type="button"
                  className="button button--ghost button--danger-text"
                  onClick={() => askDelete(record.id, t.unreadable)}
                >
                  {t.delete}
                </button>
              </div>
            </li>
          ),
        )}
      </ul>

      <CreateDeckDialog open={dialog.kind === 'create'} onClose={close} />

      <Modal open={dialog.kind === 'rename'} title={t.renameTitle} onClose={close}>
        {dialog.kind === 'rename' && (
          <NameForm
            initial={dialog.deck.name}
            submitLabel={m.common.save}
            onCancel={close}
            onSubmit={async (name) => {
              await renameExistingDeck(dialog.deck, name);
              close();
            }}
          />
        )}
      </Modal>

      <Modal open={dialog.kind === 'organize'} title={t.organizeTitle} onClose={close}>
        {dialog.kind === 'organize' && (
          <OrganizeForm
            deck={dialog.deck}
            folders={organization.folders.map((f) => f.name)}
            tags={organization.tags.map((t) => t.name)}
            onCancel={close}
            onSubmit={async (folderName, tagList) => {
              await organizeDeck(dialog.deck, folderName, tagList);
              close();
            }}
          />
        )}
      </Modal>
    </section>
  );
}

/** Cartão de um deck na lista: arte do Champion, dados principais e ações. */
function DeckCard(props: {
  readonly deck: Deck;
  readonly formatLabel: string;
  readonly onFavorite: () => void;
  readonly onRename: () => void;
  readonly onOrganize: () => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
}) {
  const { deck } = props;
  const { data } = useCatalogContext();
  const { m, dateTime } = useI18n();
  const t = m.deckList;
  const champion = useMemo(() => deckChampion(deck, data), [deck, data]);
  return (
    <li className="deck-card" style={elementAccent(champion?.elements ?? [])}>
      <div className="deck-card__banner">
        <BannerArt imageUrl={champion?.imageUrl} />
        <span className="deck-card__format">{props.formatLabel}</span>
        <button
          type="button"
          className="favorite-toggle"
          aria-pressed={deck.favorite}
          aria-label={t.favoriteLabel(deck.name)}
          title={deck.favorite ? t.favoriteRemove : t.favoriteAdd}
          onClick={props.onFavorite}
        >
          <span aria-hidden="true">
            <Bump value={deck.favorite} className="bump--pop">
              {deck.favorite ? '★' : '☆'}
            </Bump>
          </span>
        </button>
      </div>
      <div className="deck-card__body">
        <p className="catalog-card__call" aria-hidden="true">
          {callNumber(deck, champion?.name)}
        </p>
        <a className="deck-card__name" href={routeHref({ name: 'deck', id: deck.id })}>
          {deck.name}
        </a>
        <p className="deck-card__champion small">
          {champion ? [champion.name, champion.classes].filter(Boolean).join(' · ') : t.noChampion}
        </p>
        {(deck.folder || deck.tags.length > 0) && (
          <p className="deck-card__org small">
            {deck.folder && (
              <span className="deck-folder" title={t.folderTitle}>
                <span aria-hidden="true">▣ </span>
                <span className="visually-hidden">{t.folderLabel}</span>
                {deck.folder}
              </span>
            )}
            {deck.tags.map((tag) => (
              <span key={tag} className="tag">
                {tag}
              </span>
            ))}
          </p>
        )}
        <ZoneCounts deck={deck} />
        <div className="deck-card__meta">
          <DeckStatus deck={deck} />
          <span className="muted small">{t.changed(dateTime(deck.updatedAt))}</span>
        </div>
      </div>
      <div className="deck-card__actions">
        <button type="button" className="button button--ghost" onClick={props.onRename}>
          <PencilIcon />
          {t.rename}
        </button>
        <button type="button" className="button button--ghost" onClick={props.onOrganize}>
          <FolderIcon />
          {t.organize}
        </button>
        <button type="button" className="button button--ghost" onClick={props.onDuplicate}>
          <CopyIcon />
          {t.duplicate}
        </button>
        <button
          type="button"
          className="button button--ghost button--danger-text"
          onClick={props.onDelete}
        >
          <TrashIcon />
          {t.delete}
        </button>
      </div>
    </li>
  );
}

/** Divide o texto de tags por vírgula. */
const splitTags = (text: string) => text.split(',');

function OrganizeForm(props: {
  readonly deck: Deck;
  readonly folders: readonly string[];
  readonly tags: readonly string[];
  readonly onCancel: () => void;
  readonly onSubmit: (folder: string | null, tags: readonly string[]) => Promise<void>;
}) {
  const [folder, setFolder] = useState(props.deck.folder ?? '');
  const [tagText, setTagText] = useState(props.deck.tags.join(', '));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { m } = useI18n();
  const t = m.organize;
  const current = splitTags(tagText).map((t) => t.trim().toLowerCase());
  const folderProblemId = useId();
  const tagProblemId = useId();
  const folderProblem = useNameProblem(folder, 'folder', props.deck.folder ?? '');
  // Só tags novas: as já salvas continuam valendo. Cada tag é checada sozinha.
  const blockedTag = splitTags(tagText)
    .map((tag) => tag.trim())
    .filter((tag) => tag && !props.deck.tags.some((old) => old.toLowerCase() === tag.toLowerCase()))
    .find((tag) => !checkName(tag).ok);
  const tagProblem = useNameProblem(blockedTag ?? '', 'tag');
  const suggestions = props.tags.filter((t) => !current.includes(t.toLowerCase()));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await props.onSubmit(folder, splitTags(tagText));
    } catch (e) {
      setError(describeDeckError(e));
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <label className="field">
        <span className="field__label">{t.folder}</span>
        <input
          type="text"
          list="deck-folders"
          value={folder}
          maxLength={FOLDER_MAX_LENGTH}
          placeholder={t.folderPlaceholder}
          aria-invalid={folderProblem ? true : undefined}
          aria-describedby={folderProblemId}
          onChange={(e) => setFolder(e.target.value)}
        />
        <NameProblem id={folderProblemId} message={folderProblem} />
        <datalist id="deck-folders">
          {props.folders.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <span className="muted small">{t.folderHelp}</span>
      </label>
      <label className="field">
        <span className="field__label">{t.tags}</span>
        <input
          type="text"
          value={tagText}
          placeholder={t.tagsPlaceholder}
          aria-invalid={tagProblem ? true : undefined}
          aria-describedby={tagProblemId}
          onChange={(e) => setTagText(e.target.value)}
        />
        <NameProblem id={tagProblemId} message={tagProblem} />
        <span className="muted small">{t.tagsHelp}</span>
      </label>
      {suggestions.length > 0 && (
        <div className="tag-suggestions small">
          <span className="muted">{t.usedTags}</span>
          {suggestions.map((tag) => (
            <button
              key={tag}
              type="button"
              className="chip"
              onClick={() =>
                setTagText((text) => (text.trim() ? `${text.replace(/,\s*$/, '')}, ${tag}` : tag))
              }
            >
              + {tag}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={props.onCancel}>
          {m.common.cancel}
        </button>
        <button type="submit" className="button" disabled={busy}>
          {m.common.save}
        </button>
      </div>
    </form>
  );
}

function ZoneCounts({ deck }: { readonly deck: Deck }) {
  return (
    <dl className="zone-counts small">
      {visibleZones(deck, null).map((zone) => (
        <div key={zone}>
          <dt>{ZONES[zone].label}</dt>
          <dd>{countZone(deck, zone)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Envia o formulário, mostrando erros de validação ou gravação sem fechar. */
function useSubmit<T extends unknown[]>(handler: (...args: T) => Promise<void>) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (...args: T) => {
    setBusy(true);
    setError(null);
    try {
      await handler(...args);
    } catch (e) {
      setError(describeDeckError(e));
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, submit };
}

function NameField({
  value,
  onChange,
  placeholder,
  initial,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Com placeholder, o campo pode ficar vazio (o placeholder vira o nome). */
  placeholder?: string;
  /** Nome já salvo (renomear): sem mudança, o filtro de nomes não avisa. */
  initial?: string;
}) {
  const { m } = useI18n();
  const problemId = useId();
  const problem = useNameProblem(value, 'deck', initial);
  return (
    <label className="field">
      <span className="field__label">{m.deckList.nameLabel}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={DECK_NAME_MAX_LENGTH}
        placeholder={placeholder}
        required={placeholder === undefined}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problemId}
        autoFocus
      />
      <NameProblem id={problemId} message={problem} />
    </label>
  );
}

function NameForm(props: {
  readonly initial: string;
  readonly submitLabel: string;
  readonly onCancel: () => void;
  readonly onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(props.initial);
  const { error, busy, submit } = useSubmit(props.onSubmit);
  const { m } = useI18n();
  return (
    <form
      className="form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void submit(name);
      }}
    >
      <NameField value={name} onChange={setName} initial={props.initial} />
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={props.onCancel}>
          {m.common.cancel}
        </button>
        <button type="submit" className="button" disabled={busy}>
          {props.submitLabel}
        </button>
      </div>
    </form>
  );
}

/** Primeiro acesso (nenhum deck): dois caminhos claros para começar. */
function Welcome({ onCreate }: { readonly onCreate: () => void }) {
  const t = useI18n().m.deckList;
  return (
    <div className="welcome">
      <BrandMark className="welcome__mark" />
      <h3 className="welcome__title">{t.welcomeTitle}</h3>
      <p className="muted">{t.welcomeText}</p>
      <div className="welcome__options">
        <button type="button" className="welcome__option" onClick={onCreate}>
          <span className="welcome__option-title">{t.startScratch}</span>
          <span className="muted small">{t.startScratchHint}</span>
        </button>
        <a className="welcome__option" href={routeHref({ name: 'import' })}>
          <span className="welcome__option-title">{t.startImport}</span>
          <span className="muted small">{t.startImportHint}</span>
        </a>
      </div>
      <p className="muted small">
        {t.browseFirst}{' '}
        <a className="link-button" href={routeHref({ name: 'catalog' })}>
          {t.browseLink}
        </a>
      </p>
    </div>
  );
}

/** Diálogo "Novo deck": cria o deck e abre o editor. Usado pela lista e pela página inicial. */
export function CreateDeckDialog({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const t = useI18n().m.deckList;
  return (
    <Modal open={open} title={t.newDeck} onClose={onClose}>
      <CreateDeckForm
        onCancel={onClose}
        onSubmit={async (name, format) => {
          const deck = await createNewDeck(name, format);
          onClose();
          navigate({ name: 'deck', id: deck.id });
        }}
      />
    </Modal>
  );
}

function CreateDeckForm(props: {
  readonly onCancel: () => void;
  readonly onSubmit: (name: string, format: FormatId) => Promise<void>;
}) {
  const { options } = useFormatOptions();
  const [name, setName] = useState('');
  const [format, setFormat] = useState<FormatId>(options[0]?.value ?? 'STANDARD');
  const { error, busy, submit } = useSubmit(props.onSubmit);
  const { m } = useI18n();
  const t = m.deckList;
  return (
    <form
      className="form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        // Sem nome, o deck nasce "Deck sem nome" (pode ser renomeado no editor).
        void submit(name.trim() === '' ? t.untitled : name, format);
      }}
    >
      <NameField value={name} onChange={setName} placeholder={t.untitled} />
      <fieldset className="radio-group">
        <legend className="field__label">{t.formatLabel}</legend>
        {options.map((option) => (
          <label key={option.value} className="checkbox">
            <input
              type="radio"
              name="format"
              value={option.value}
              checked={format === option.value}
              onChange={() => setFormat(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <p className="muted small">{format === PANTHEON_FORMAT ? t.pantheonNote : t.formatNote}</p>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={props.onCancel}>
          {m.common.cancel}
        </button>
        <button type="submit" className="button" disabled={busy}>
          {t.createDeck}
        </button>
      </div>
    </form>
  );
}

const DECK_STATUS_CLASS = {
  valid: 'deck-status--valid',
  invalid: 'deck-status--invalid',
  incomplete: 'deck-status--incomplete',
} as const;

/** Resultado da validação oficial (sem catálogo carregado: "validação incompleta"). */
function DeckStatus({ deck }: { readonly deck: Deck }) {
  const { status, issues } = useDeckValidation(deck);
  const t = useI18n().m.deckList;
  const errors = issues.filter((i) => i.severity === 'error').length;
  return (
    <p className={`deck-status small ${DECK_STATUS_CLASS[status]}`}>
      {t.status[status]}
      {errors > 0 && t.errorCount(errors)}
    </p>
  );
}
