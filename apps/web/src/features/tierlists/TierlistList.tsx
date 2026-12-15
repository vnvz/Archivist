import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  EMPTY_QUERY,
  TIERLIST_NAME_MAX_LENGTH,
  allTierItems,
  countTierItems,
  getDefaultEdition,
  type Tierlist,
  type TierlistFilter,
  type TierlistId,
  type TierlistSubject,
} from '@ga-deckbuilder/core';
import { useAccount } from '../../account/account';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { navigate, routeHref } from '../../routing';
import { BannerArt } from '../../ui/BannerArt';
import { BrandMark } from '../../ui/BrandMark';
import { ChipGroup } from '../../ui/ChipGroup';
import { Modal } from '../../ui/Modal';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import { editionImageUrl } from '../catalog-browser/format';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import {
  BULK_ADD_LIMIT,
  createNewTierlist,
  deleteTierlist,
  describeTierlistError,
  duplicateExistingTierlist,
  matchSubject,
  renameExistingTierlist,
} from './tierlist-actions';
import { useTierlistList } from './useTierlistList';
import { requestDeletion, useHiddenByDeletion } from '../../ui/pending-deletion';
import { SEARCH_MAX_LENGTH } from '../../ui/search';
import { CopyIcon, PencilIcon, TrashIcon } from '../../ui/icons';
import { listCallNumber } from '../decks/call-number';

type DialogState =
  | { readonly kind: 'none' }
  | { readonly kind: 'create' }
  | { readonly kind: 'rename'; readonly tierlist: Tierlist };

/** Seção Tierlists (`#/tierlists`): classificações salvas neste navegador. */
export function TierlistList() {
  const { phase, records: allRecords, message, refresh } = useTierlistList();
  // Itens com exclusão pendente (aviso com "Desfazer") já somem da lista.
  const hiddenByDeletion = useHiddenByDeletion();
  const records = allRecords.filter(
    (r) => !hiddenByDeletion.has(r.kind === 'tierlist' ? r.tierlist.id : r.id),
  );
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [actionError, setActionError] = useState<string | null>(null);
  const { m } = useI18n();
  const t = m.tierlists;
  const signedIn = useAccount().status === 'signed-in';
  const close = () => setDialog({ kind: 'none' });

  /** Excluir: some na hora, com "Desfazer" no aviso (ui/pending-deletion.ts). */
  const askDelete = (id: TierlistId, name: string) =>
    requestDeletion({
      id,
      text: t.deletedNotice(name),
      commit: () => deleteTierlist(id),
      failedText: m.common.deleteFailed(name),
    });
  const run = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(describeTierlistError(error));
      refresh();
    }
  };

  return (
    <section className="deck-list" aria-labelledby="tierlist-list-title">
      <div className="page-header">
        <h2 id="tierlist-list-title">{t.title}</h2>
        {/* Lista vazia: o convite do centro já cria a primeira (sem dois botões iguais). */}
        {!(phase === 'ready' && records.length === 0) && (
          <div className="page-header__actions">
            <button type="button" className="button" onClick={() => setDialog({ kind: 'create' })}>
              {t.newTierlist}
            </button>
          </div>
        )}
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
        <div className="welcome">
          <BrandMark className="welcome__mark" />
          <h3 className="welcome__title">{t.emptyTitle}</h3>
          <p className="muted">{t.emptyText}</p>
          <div className="welcome__options">
            <button
              type="button"
              className="welcome__option"
              onClick={() => setDialog({ kind: 'create' })}
            >
              <span className="welcome__option-title">{t.newTierlist}</span>
              <span className="muted small">{t.createHint}</span>
            </button>
          </div>
        </div>
      )}

      <ul className="deck-cards">
        {records.map((record) =>
          record.kind === 'tierlist' ? (
            <TierlistCard
              key={record.tierlist.id}
              tierlist={record.tierlist}
              onRename={() => setDialog({ kind: 'rename', tierlist: record.tierlist })}
              onDuplicate={() => run(() => duplicateExistingTierlist(record.tierlist))}
              onDelete={() => askDelete(record.tierlist.id, record.tierlist.name)}
            />
          ) : (
            <li key={record.id} className="deck-card deck-card--unreadable">
              <div className="deck-card__body">
                <p className="deck-card__name">{t.unreadable}</p>
                <p className="small">
                  {record.problem === 'future-version'
                    ? m.deckList.futureVersion
                    : m.deckList.corrupted}
                </p>
                <p className="muted small">{record.message}</p>
              </div>
              <div className="deck-card__actions">
                <button
                  type="button"
                  className="button button--ghost button--danger-text"
                  onClick={() => askDelete(record.id, t.unreadable)}
                >
                  <TrashIcon />
                  {m.common.delete}
                </button>
              </div>
            </li>
          ),
        )}
      </ul>

      <Modal
        open={dialog.kind === 'create'}
        title={t.newTierlist}
        onClose={close}
        className="modal--wide"
      >
        {dialog.kind === 'create' && <CreateForm onCancel={close} />}
      </Modal>

      <Modal open={dialog.kind === 'rename'} title={t.renameTitle} onClose={close}>
        {dialog.kind === 'rename' && (
          <RenameForm
            initial={dialog.tierlist.name}
            onCancel={close}
            onSubmit={async (name) => {
              await renameExistingTierlist(dialog.tierlist, name);
              close();
            }}
          />
        )}
      </Modal>
    </section>
  );
}

/** Cartão de uma tierlist: arte da primeira carta do tier de cima, contagens e ações. */
function TierlistCard(props: {
  readonly tierlist: Tierlist;
  readonly onRename: () => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
}) {
  const { tierlist } = props;
  const { data } = useCatalogContext();
  const { m, dateTime } = useI18n();
  const t = m.tierlists;
  const items = allTierItems(tierlist);
  const firstCard = items.map((i) => data?.byId.get(i.cardId)).find(Boolean);
  const imageUrl =
    firstCard && data ? editionImageUrl(data.imageBaseUrl, getDefaultEdition(firstCard)) : null;
  const total = countTierItems(tierlist);
  const ranked = total - tierlist.unranked.length;
  return (
    <li className="deck-card">
      <div className="deck-card__banner">
        <BannerArt imageUrl={imageUrl} />
        <span className="deck-card__format">
          {tierlist.subject.kind === 'champions' ? t.subjectChampions : t.subjectCards}
        </span>
      </div>
      <div className="deck-card__body">
        <p className="catalog-card__call" aria-hidden="true">
          {listCallNumber(m.deckList.callCodes.tierlist, tierlist.id, tierlist.name)}
        </p>
        <a className="deck-card__name" href={routeHref({ name: 'tierlist', id: tierlist.id })}>
          {tierlist.name}
        </a>
        <p className="deck-card__champion small">
          {tierlist.tiers.map((tier) => tier.label).join(' · ')}
        </p>
        <div className="deck-card__meta">
          <span className="small">{t.counts(ranked, total)}</span>
          <span className="muted small">{m.deckList.changed(dateTime(tierlist.updatedAt))}</span>
        </div>
      </div>
      <div className="deck-card__actions">
        <button type="button" className="button button--ghost" onClick={props.onRename}>
          <PencilIcon />
          {m.deckList.rename}
        </button>
        <button type="button" className="button button--ghost" onClick={props.onDuplicate}>
          <CopyIcon />
          {m.deckList.duplicate}
        </button>
        <button
          type="button"
          className="button button--ghost button--danger-text"
          onClick={props.onDelete}
        >
          <TrashIcon />
          {m.common.delete}
        </button>
      </div>
    </li>
  );
}

/** Criar: nome, assunto e filtro; as cartas que atendem entram em "Sem tier". */
function CreateForm({ onCancel }: { readonly onCancel: () => void }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.tierlists;
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TierlistSubject['kind']>('champions');
  const [levels, setLevels] = useState<number[]>([]);
  const [elements, setElements] = useState<string[]>([]);
  const [classes, setClasses] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), problem: useId(), subject: useId(), text: useId() };
  const problem = useNameProblem(name, 'tierlist');

  const filter: TierlistFilter = useMemo(
    () => ({
      query: {
        ...EMPTY_QUERY,
        text,
        elements,
        classes,
        types: kind === 'cards' ? types : [],
      },
      levels: kind === 'champions' ? levels : [],
    }),
    [text, elements, classes, types, levels, kind],
  );
  const cards = useMemo(() => (data ? [...data.byId.values()] : []), [data]);
  const matches = useMemo(() => matchSubject(cards, kind, filter), [cards, kind, filter]);
  const levelOptions = useMemo(
    () =>
      [
        ...new Set(
          cards.flatMap((c) => (c.types.includes('CHAMPION') && c.level !== null ? [c.level] : [])),
        ),
      ]
        .sort((a, b) => a - b)
        .map((level) => ({ value: level, label: String(level) })),
    [cards],
  );
  const facetOptions = (list: readonly { value: string; label: string }[]) =>
    list.map((f) => ({ value: f.value, label: f.label }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await createNewTierlist(
        name.trim() === '' ? t.untitled : name,
        kind,
        filter,
        matches,
      );
      navigate({ name: 'tierlist', id: created.id });
    } catch (e) {
      setError(describeTierlistError(e));
      setBusy(false);
    }
  };

  return (
    <form className="form tierlist-create" onSubmit={(e) => void submit(e)}>
      <div className="field">
        <label className="field__label" htmlFor={ids.name}>
          {m.deckList.nameLabel}
        </label>
        <input
          id={ids.name}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={TIERLIST_NAME_MAX_LENGTH}
          placeholder={t.untitled}
          aria-invalid={problem ? true : undefined}
          aria-describedby={ids.problem}
          autoFocus
        />
        <NameProblem id={ids.problem} message={problem} />
      </div>
      <div className="field">
        <span className="field__label" id={ids.subject}>
          {t.subject}
        </span>
        <div className="segmented" role="radiogroup" aria-labelledby={ids.subject}>
          {(['champions', 'cards'] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={kind === value}
              className="segmented__item"
              onClick={() => setKind(value)}
            >
              {value === 'champions' ? t.subjectChampions : t.subjectCards}
            </button>
          ))}
        </div>
        <p className="muted small">
          {kind === 'champions' ? t.subjectChampionsHint : t.subjectCardsHint}
        </p>
      </div>
      {!data ? (
        <p className="muted small">{t.noCatalog}</p>
      ) : (
        <div className="tierlist-create__filters">
          {kind === 'champions' && (
            <ChipGroup
              legend={t.levels}
              options={levelOptions}
              selected={levels}
              onChange={setLevels}
            />
          )}
          {kind === 'cards' && (
            <ChipGroup
              legend={t.types}
              options={facetOptions(data.facets.types)}
              selected={types}
              onChange={setTypes}
            />
          )}
          <ChipGroup
            legend={t.elements}
            options={facetOptions(data.facets.elements)}
            selected={elements}
            onChange={setElements}
          />
          <ChipGroup
            legend={t.classes}
            options={facetOptions(data.facets.classes)}
            selected={classes}
            onChange={setClasses}
          />
          <div className="field">
            <label className="field__label" htmlFor={ids.text}>
              {t.search}
            </label>
            <input
              id={ids.text}
              type="search"
              value={text}
              maxLength={SEARCH_MAX_LENGTH}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
        </div>
      )}
      <p className="tierlist-create__count" aria-live="polite">
        {matches.length === 0
          ? t.noMatches
          : matches.length > BULK_ADD_LIMIT
            ? t.tooMany(matches.length, BULK_ADD_LIMIT)
            : t.matches(matches.length)}
      </p>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onCancel}>
          {m.common.cancel}
        </button>
        <button type="submit" className="button" disabled={busy || !!problem}>
          {t.create}
        </button>
      </div>
    </form>
  );
}

function RenameForm(props: {
  readonly initial: string;
  readonly onCancel: () => void;
  readonly onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(props.initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problemId = useId();
  const problem = useNameProblem(name, 'tierlist', props.initial);
  const { m } = useI18n();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await props.onSubmit(name);
    } catch (e) {
      setError(describeTierlistError(e));
      setBusy(false);
    }
  };
  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <label className="field">
        <span className="field__label">{m.deckList.nameLabel}</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={TIERLIST_NAME_MAX_LENGTH}
          required
          aria-invalid={problem ? true : undefined}
          aria-describedby={problemId}
          autoFocus
        />
        <NameProblem id={problemId} message={problem} />
      </label>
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
