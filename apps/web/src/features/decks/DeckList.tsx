import { useState, type FormEvent } from 'react';
import {
  DECK_NAME_MAX_LENGTH,
  PANTHEON_FORMAT,
  ZONES,
  countZone,
  zonesForFormat,
  type Deck,
  type DeckId,
  type FormatId,
} from '@ga-deckbuilder/core';
import { navigate, routeHref } from '../../routing';
import { useDeckValidation } from '../deck-editor/validation';
import { Modal } from '../../ui/Modal';
import {
  createNewDeck,
  deleteDeck,
  describeDeckError,
  duplicateExistingDeck,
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
  | { readonly kind: 'delete'; readonly id: DeckId; readonly name: string };

/** Tela inicial: decks salvos neste navegador e ações de gerenciamento. */
export function DeckList() {
  const { phase, records, message, refresh } = useDeckList();
  const { labelOf } = useFormatOptions();
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [actionError, setActionError] = useState<string | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const close = () => setDialog({ kind: 'none' });
  const favorites = records.filter((r) => r.kind === 'deck' && r.deck.favorite).length;
  const showOnlyFavorites = onlyFavorites && favorites > 0;
  const visible = showOnlyFavorites
    ? records.filter((r) => r.kind === 'deck' && r.deck.favorite)
    : records;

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

      <ul className="deck-cards">
        {visible.map((record) =>
          record.kind === 'deck' ? (
            <li key={record.deck.id} className="deck-card">
              <div className="deck-card__head">
                <a
                  className="deck-card__name"
                  href={routeHref({ name: 'deck', id: record.deck.id })}
                >
                  {record.deck.name}
                </a>
                <button
                  type="button"
                  className="favorite-toggle"
                  aria-pressed={record.deck.favorite}
                  aria-label={`Favorito: ${record.deck.name}`}
                  title={record.deck.favorite ? 'Remover dos favoritos' : 'Marcar como favorito'}
                  onClick={() => run(() => toggleFavorite(record.deck))}
                >
                  <span aria-hidden="true">{record.deck.favorite ? '★' : '☆'}</span>
                </button>
              </div>
              <p className="muted small">
                {labelOf(record.deck.format)} · alterado em{' '}
                {dateFormat.format(new Date(record.deck.updatedAt))}
              </p>
              <ZoneCounts deck={record.deck} />
              <DeckStatus deck={record.deck} />
              <div className="deck-card__actions">
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setDialog({ kind: 'rename', deck: record.deck })}
                >
                  Renomear
                </button>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => run(() => duplicateExistingDeck(record.deck))}
                >
                  Duplicar
                </button>
                <button
                  type="button"
                  className="link-button link-button--danger"
                  onClick={() =>
                    setDialog({ kind: 'delete', id: record.deck.id, name: record.deck.name })
                  }
                >
                  Excluir
                </button>
              </div>
            </li>
          ) : (
            <li key={record.id} className="deck-card deck-card--unreadable">
              <p className="deck-card__name">Deck ilegível</p>
              <p className="small">
                {record.problem === 'future-version'
                  ? 'Salvo por uma versão mais nova do app. Atualize a página ou o app para abri-lo.'
                  : 'Os dados salvos estão corrompidos ou em formato desconhecido.'}
              </p>
              <p className="muted small">{record.message}</p>
              <div className="deck-card__actions">
                <button
                  type="button"
                  className="link-button link-button--danger"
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
