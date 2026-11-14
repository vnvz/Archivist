import { useMemo, useState, type FormEvent } from 'react';
import {
  DECK_NAME_MAX_LENGTH,
  PANTHEON_FORMAT,
  FOLDER_MAX_LENGTH,
  ZONES,
  collectOrganization,
  countZone,
  matchesOrganization,
  zonesForFormat,
  type Deck,
  type DeckId,
  type FormatId,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { navigate, routeHref } from '../../routing';
import { BrandMark } from '../../ui/BrandMark';
import { deckChampion } from './deck-champion';
import { useDeckValidation } from '../deck-editor/validation';
import { ChipGroup } from '../../ui/ChipGroup';
import { Modal } from '../../ui/Modal';
import {
  createNewDeck,
  deleteDeck,
  describeDeckError,
  duplicateExistingDeck,
  organizeDeck,
  renameExistingDeck,
  toggleFavorite,
} from './deck-actions';
import { useFormatOptions } from './formats';
import { useDeckList } from './useDeckList';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

type DialogState =
  | { readonly kind: 'none' }
  | { readonly kind: 'create' }
  | { readonly kind: 'rename'; readonly deck: Deck }
  | { readonly kind: 'organize'; readonly deck: Deck }
  | { readonly kind: 'delete'; readonly id: DeckId; readonly name: string };

/** Tela inicial: decks salvos neste navegador e ações de gerenciamento. */
export function DeckList() {
  const { phase, records, message, refresh } = useDeckList();
  const { labelOf } = useFormatOptions();
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [actionError, setActionError] = useState<string | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  /** `undefined` = todas as pastas; `null` = sem pasta. */
  const [folderFilter, setFolderFilter] = useState<string | null | undefined>(undefined);
  const [tagFilter, setTagFilter] = useState<readonly string[]>([]);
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

  const run = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(describeDeckError(error));
      refresh();
    }
  };

  return (
    <section className="deck-list" aria-labelledby="deck-list-title">
      <div className="page-header">
        <h2 id="deck-list-title">Meus decks</h2>
        <div className="page-header__actions">
          <a className="button button--secondary" href={routeHref({ name: 'import' })}>
            Importar decklist
          </a>
          <button type="button" className="button" onClick={() => setDialog({ kind: 'create' })}>
            Novo deck
          </button>
        </div>
      </div>
      <p className="muted small">
        Os decks ficam salvos neste navegador e as alterações são gravadas automaticamente.
      </p>

      {actionError && (
        <p className="alert alert--error" role="alert">
          {actionError}
        </p>
      )}

      {phase === 'loading' && <p className="muted">Carregando decks…</p>}
      {phase === 'error' && (
        <div className="alert alert--error" role="alert">
          <p>{message}</p>
          <button type="button" className="button button--secondary" onClick={refresh}>
            Tentar novamente
          </button>
        </div>
      )}
      {phase === 'ready' && records.length === 0 && (
        <p className="empty-state">Nenhum deck ainda. Crie o primeiro com “Novo deck”.</p>
      )}

      {favorites > 0 && (
        <div className="segmented deck-filter" role="radiogroup" aria-label="Mostrar">
          <button
            type="button"
            role="radio"
            aria-checked={!showOnlyFavorites}
            className="segmented__item"
            onClick={() => setOnlyFavorites(false)}
          >
            Todos ({records.length})
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={showOnlyFavorites}
            className="segmented__item"
            onClick={() => setOnlyFavorites(true)}
          >
            ★ Favoritos ({favorites})
          </button>
        </div>
      )}

      {(organization.folders.length > 0 || organization.tags.length > 0) && (
        <div className="deck-filters">
          {organization.folders.length > 0 && (
            <label className="field">
              <span className="field__label">Pasta</span>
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
                <option value="">Todas as pastas</option>
                {organization.folders.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.name} ({f.count})
                  </option>
                ))}
                <option value={'\u0000'}>Sem pasta</option>
              </select>
            </label>
          )}
          {organization.tags.length > 0 && (
            <ChipGroup
              legend="Tags"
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
          Mostrando {visible.length} de {records.length} decks.{' '}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setOnlyFavorites(false);
              setFolderFilter(undefined);
              setTagFilter([]);
            }}
          >
            Limpar filtros
          </button>
          {hiddenCount === records.length && ' Nenhum deck combina com os filtros.'}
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
              onDelete={() =>
                setDialog({ kind: 'delete', id: record.deck.id, name: record.deck.name })
              }
            />
          ) : (
            <li key={record.id} className="deck-card deck-card--unreadable">
              <div className="deck-card__body">
                <p className="deck-card__name">Deck ilegível</p>
                <p className="small">
                  {record.problem === 'future-version'
                    ? 'Salvo por uma versão mais nova do app. Atualize a página ou o app para abri-lo.'
                    : 'Os dados salvos estão corrompidos ou em formato desconhecido.'}
                </p>
                <p className="muted small">{record.message}</p>
              </div>
              <div className="deck-card__actions">
                <button
                  type="button"
                  className="button button--ghost button--danger-text"
                  onClick={() =>
                    setDialog({ kind: 'delete', id: record.id, name: 'Deck ilegível' })
                  }
                >
                  Excluir
                </button>
              </div>
            </li>
          ),
        )}
      </ul>

      <Modal open={dialog.kind === 'create'} title="Novo deck" onClose={close}>
        <CreateDeckForm
          onCancel={close}
          onSubmit={async (name, format) => {
            const deck = await createNewDeck(name, format);
            close();
            navigate({ name: 'deck', id: deck.id });
          }}
        />
      </Modal>

      <Modal open={dialog.kind === 'rename'} title="Renomear deck" onClose={close}>
        {dialog.kind === 'rename' && (
          <NameForm
            initial={dialog.deck.name}
            submitLabel="Salvar"
            onCancel={close}
            onSubmit={async (name) => {
              await renameExistingDeck(dialog.deck, name);
              close();
            }}
          />
        )}
      </Modal>

      <Modal open={dialog.kind === 'organize'} title="Organizar deck" onClose={close}>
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

      <Modal open={dialog.kind === 'delete'} title="Excluir deck?" onClose={close}>
        {dialog.kind === 'delete' && (
          <>
            <p>“{dialog.name}” será excluído deste navegador. Essa ação não pode ser desfeita.</p>
            <div className="form-actions">
              <button type="button" className="button button--secondary" onClick={close}>
                Cancelar
              </button>
              <button
                type="button"
                className="button button--danger"
                onClick={() => {
                  const { id } = dialog;
                  close();
                  void run(() => deleteDeck(id));
                }}
              >
                Excluir
              </button>
            </div>
          </>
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
  const champion = useMemo(() => deckChampion(deck, data), [deck, data]);
  return (
    <li className="deck-card">
      <div className="deck-card__banner">
        {champion?.imageUrl ? (
          // Decorativa: o nome do Champion aparece em texto logo abaixo.
          <img
            className="deck-card__art"
            src={champion.imageUrl}
            alt=""
            width={500}
            height={700}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <BrandMark className="deck-card__placeholder" />
        )}
        <span className="deck-card__format">{props.formatLabel}</span>
        <button
          type="button"
          className="favorite-toggle"
          aria-pressed={deck.favorite}
          aria-label={`Favorito: ${deck.name}`}
          title={deck.favorite ? 'Remover dos favoritos' : 'Marcar como favorito'}
          onClick={props.onFavorite}
        >
          <span aria-hidden="true">{deck.favorite ? '★' : '☆'}</span>
        </button>
      </div>
      <div className="deck-card__body">
        <a className="deck-card__name" href={routeHref({ name: 'deck', id: deck.id })}>
          {deck.name}
        </a>
        <p className="deck-card__champion small">
          {champion
            ? [champion.name, champion.classes].filter(Boolean).join(' · ')
            : 'Sem Champion no Material Deck'}
        </p>
        {(deck.folder || deck.tags.length > 0) && (
          <p className="deck-card__org small">
            {deck.folder && (
              <span className="deck-folder" title="Pasta">
                <span aria-hidden="true">▣ </span>
                <span className="visually-hidden">Pasta: </span>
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
          <span className="muted small">
            alterado em {dateFormat.format(new Date(deck.updatedAt))}
          </span>
        </div>
      </div>
      <div className="deck-card__actions">
        <button type="button" className="button button--ghost" onClick={props.onRename}>
          Renomear
        </button>
        <button type="button" className="button button--ghost" onClick={props.onOrganize}>
          Organizar
        </button>
        <button type="button" className="button button--ghost" onClick={props.onDuplicate}>
          Duplicar
        </button>
        <button
          type="button"
          className="button button--ghost button--danger-text"
          onClick={props.onDelete}
        >
          Excluir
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
  const current = splitTags(tagText).map((t) => t.trim().toLowerCase());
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
        <span className="field__label">Pasta</span>
        <input
          type="text"
          list="deck-folders"
          value={folder}
          maxLength={FOLDER_MAX_LENGTH}
          placeholder="Sem pasta"
          onChange={(e) => setFolder(e.target.value)}
        />
        <datalist id="deck-folders">
          {props.folders.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <span className="muted small">
          Escolha uma pasta existente ou digite um nome novo para criá-la. Deixe vazio para tirar o
          deck da pasta.
        </span>
      </label>
      <label className="field">
        <span className="field__label">Tags</span>
        <input
          type="text"
          value={tagText}
          placeholder="ex.: Slime, Torneio, Testando"
          onChange={(e) => setTagText(e.target.value)}
        />
        <span className="muted small">Separe as tags por vírgula.</span>
      </label>
      {suggestions.length > 0 && (
        <div className="tag-suggestions small">
          <span className="muted">Tags usadas: </span>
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
          Cancelar
        </button>
        <button type="submit" className="button" disabled={busy}>
          Salvar
        </button>
      </div>
    </form>
  );
}

function ZoneCounts({ deck }: { readonly deck: Deck }) {
  return (
    <dl className="zone-counts small">
      {zonesForFormat(deck.format).map((zone) => (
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

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span className="field__label">Nome</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={DECK_NAME_MAX_LENGTH}
        required
        autoFocus
      />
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
  return (
    <form
      className="form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void submit(name);
      }}
    >
      <NameField value={name} onChange={setName} />
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={props.onCancel}>
          Cancelar
        </button>
        <button type="submit" className="button" disabled={busy}>
          {props.submitLabel}
        </button>
      </div>
    </form>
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
  return (
    <form
      className="form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void submit(name, format);
      }}
    >
      <NameField value={name} onChange={setName} />
      <fieldset className="radio-group">
        <legend className="field__label">Formato</legend>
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
      <p className="muted small">
        {format === PANTHEON_FORMAT
          ? 'Decks Pantheon têm a zona Pantheon (Boons). Esse formato não pode ser trocado depois.'
          : 'Você pode trocar entre os formatos depois, exceto para Pantheon, que é definido na criação.'}
      </p>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={props.onCancel}>
          Cancelar
        </button>
        <button type="submit" className="button" disabled={busy}>
          Criar deck
        </button>
      </div>
    </form>
  );
}

const DECK_STATUS = {
  valid: ['válido', 'deck-status--valid'],
  invalid: ['inválido', 'deck-status--invalid'],
  incomplete: ['validação incompleta', 'deck-status--incomplete'],
} as const;

/** Resultado da validação oficial (sem catálogo carregado: "validação incompleta"). */
function DeckStatus({ deck }: { readonly deck: Deck }) {
  const { status, issues } = useDeckValidation(deck);
  const [text, className] = DECK_STATUS[status];
  const errors = issues.filter((i) => i.severity === 'error').length;
  return (
    <p className={`deck-status small ${className}`}>
      {text}
      {errors > 0 && ` (${errors} ${errors === 1 ? 'erro' : 'erros'})`}
    </p>
  );
}
