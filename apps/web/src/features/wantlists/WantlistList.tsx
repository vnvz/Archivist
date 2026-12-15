import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  WANTLIST_NAME_MAX_LENGTH,
  countWants,
  getDefaultEdition,
  wantLines,
  type Wantlist,
  type WantlistId,
} from '@ga-deckbuilder/core';
import { useAccount } from '../../account/account';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { ReportProblemButton } from '../feedback/ReportProblemButton';
import { navigate, routeHref } from '../../routing';
import { BannerArt } from '../../ui/BannerArt';
import { BrandMark } from '../../ui/BrandMark';
import { Modal } from '../../ui/Modal';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';
import { editionImageUrl } from '../catalog-browser/format';
import {
  createNewWantlist,
  deleteWantlist,
  describeWantlistError,
  duplicateExistingWantlist,
  renameExistingWantlist,
} from './wantlist-actions';
import { useWantlistList } from './useWantlistList';
import { requestDeletion, useHiddenByDeletion } from '../../ui/pending-deletion';
import { CopyIcon, PencilIcon, TrashIcon } from '../../ui/icons';
import { listCallNumber } from '../decks/call-number';

type DialogState =
  | { readonly kind: 'none' }
  | { readonly kind: 'create' }
  | { readonly kind: 'rename'; readonly wantlist: Wantlist };

/** Seção Wantlist: listas de cartas procuradas salvas neste navegador. */
export function WantlistList() {
  const { phase, records: allRecords, message, refresh } = useWantlistList();
  // Itens com exclusão pendente (aviso com "Desfazer") já somem da lista.
  const hiddenByDeletion = useHiddenByDeletion();
  const records = allRecords.filter(
    (r) => !hiddenByDeletion.has(r.kind === 'wantlist' ? r.wantlist.id : r.id),
  );
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [actionError, setActionError] = useState<string | null>(null);
  const { m } = useI18n();
  const t = m.wantlists;
  const signedIn = useAccount().status === 'signed-in';
  const close = () => setDialog({ kind: 'none' });

  /** Excluir: some na hora, com "Desfazer" no aviso (ui/pending-deletion.ts). */
  const askDelete = (id: WantlistId, name: string) =>
    requestDeletion({
      id,
      text: t.deletedNotice(name),
      commit: () => deleteWantlist(id),
      failedText: m.common.deleteFailed(name),
    });
  const run = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(describeWantlistError(error));
      refresh();
    }
  };

  return (
    <section className="deck-list" aria-labelledby="wantlist-list-title">
      <div className="page-header">
        <h2 id="wantlist-list-title">{t.title}</h2>
        {/* Lista vazia: o convite do centro já cria a primeira (sem dois botões iguais). */}
        {!(phase === 'ready' && records.length === 0) && (
          <div className="page-header__actions">
            <button type="button" className="button" onClick={() => setDialog({ kind: 'create' })}>
              {t.newWantlist}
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
              <span className="welcome__option-title">{t.newWantlist}</span>
              <span className="muted small">{t.createHint}</span>
            </button>
            <a className="welcome__option" href={routeHref({ name: 'catalog' })}>
              <span className="welcome__option-title">{t.fromCatalog}</span>
              <span className="muted small">{t.fromCatalogHint}</span>
            </a>
          </div>
          <p className="muted small">{t.fromDeckHint}</p>
        </div>
      )}

      <ul className="deck-cards">
        {records.map((record) =>
          record.kind === 'wantlist' ? (
            <WantlistCard
              key={record.wantlist.id}
              wantlist={record.wantlist}
              onRename={() => setDialog({ kind: 'rename', wantlist: record.wantlist })}
              onDuplicate={() => run(() => duplicateExistingWantlist(record.wantlist))}
              onDelete={() => askDelete(record.wantlist.id, record.wantlist.name)}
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

      <Modal open={dialog.kind === 'create'} title={t.newWantlist} onClose={close}>
        {dialog.kind === 'create' && (
          <NameForm
            initial=""
            placeholder={t.untitled}
            submitLabel={t.create}
            onCancel={close}
            onSubmit={async (name) => {
              const wantlist = await createNewWantlist(name.trim() === '' ? t.untitled : name);
              close();
              navigate({ name: 'wantlist', id: wantlist.id });
            }}
          />
        )}
      </Modal>

      <Modal open={dialog.kind === 'rename'} title={t.renameTitle} onClose={close}>
        {dialog.kind === 'rename' && (
          <NameForm
            initial={dialog.wantlist.name}
            submitLabel={m.common.save}
            onCancel={close}
            onSubmit={async (name) => {
              await renameExistingWantlist(dialog.wantlist, name);
              close();
            }}
          />
        )}
      </Modal>
    </section>
  );
}

/** Cartão de uma wantlist: arte da primeira carta, contagens e ações. */
function WantlistCard(props: {
  readonly wantlist: Wantlist;
  readonly onRename: () => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
}) {
  const { wantlist } = props;
  const { data } = useCatalogContext();
  const { m, locale, dateTime } = useI18n();
  const t = m.wantlists;
  const lines = useMemo(
    () => wantLines(wantlist, (id) => data?.byId.get(id), locale),
    [wantlist, data, locale],
  );
  const first = lines.find((l) => l.card);
  const imageUrl =
    first?.card && data
      ? editionImageUrl(
          data.imageBaseUrl,
          first.card.editions.find((e) => e.id === first.entry.editionId) ??
            getDefaultEdition(first.card),
        )
      : null;
  // Nomes sem repetir (a mesma carta pode estar em mais de uma versão).
  const names = [...new Set(lines.map((l) => l.name))];
  const preview = names.slice(0, 3);

  return (
    <li className="deck-card">
      <div className="deck-card__banner">
        <BannerArt imageUrl={imageUrl} />
        <span className="deck-card__format">{t.badge}</span>
      </div>
      <div className="deck-card__body">
        <p className="catalog-card__call" aria-hidden="true">
          {listCallNumber(m.deckList.callCodes.wantlist, wantlist.id, wantlist.name)}
        </p>
        <a className="deck-card__name" href={routeHref({ name: 'wantlist', id: wantlist.id })}>
          {wantlist.name}
        </a>
        <p className="deck-card__champion small">
          {preview.length > 0
            ? preview.join(' · ') + (names.length > preview.length ? ' …' : '')
            : t.emptyList}
        </p>
        <div className="deck-card__meta">
          <span className="small">{t.counts(countWants(wantlist), wantlist.entries.length)}</span>
          <span className="muted small">{m.deckList.changed(dateTime(wantlist.updatedAt))}</span>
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

function NameForm(props: {
  readonly initial: string;
  readonly placeholder?: string;
  readonly submitLabel: string;
  readonly onCancel: () => void;
  readonly onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(props.initial);
  const [error, setError] = useState<string | null>(null);
  const problemId = useId();
  const problem = useNameProblem(name, 'wantlist', props.initial);
  const [busy, setBusy] = useState(false);
  const { m } = useI18n();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await props.onSubmit(name);
    } catch (e) {
      setError(describeWantlistError(e));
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
          maxLength={WANTLIST_NAME_MAX_LENGTH}
          placeholder={props.placeholder}
          required={props.placeholder === undefined}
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
          {props.submitLabel}
        </button>
      </div>
    </form>
  );
}
