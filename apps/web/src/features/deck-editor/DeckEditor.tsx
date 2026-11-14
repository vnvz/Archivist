import { useEffect, useState } from 'react';
import {
  DECK_NAME_MAX_LENGTH,
  PANTHEON_FORMAT,
  addCard,
  canChangeFormat,
  countZone,
  refreshNameSnapshots,
  renameDeck,
  setFormat,
  type Deck,
  type DeckId,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { routeHref } from '../../routing';
import { CatalogBrowser, type DeckAddOptions } from '../catalog-browser/CatalogBrowser';
import { useFormatOptions } from '../decks/formats';
import { DeckView, type DeckViewMode } from './DeckView';
import { SaveIndicator } from './SaveIndicator';
import { useDeckEditor, type DeckEditor as Editor } from './useDeckEditor';
import { ExportDialog } from '../export/ExportDialog';
import { ValidationPanel, cardIssueBadges, useDeckValidation } from './validation';
import { StatsPanel } from './stats';
import { VersionsDialog } from './VersionsDialog';
import { ADD_TARGETS, useZoneTargeting, type AddTarget } from './zone-targeting';

const VIEW_MODE_KEY = 'ga-deckbuilder:deck-view-mode';

/** Preferência de visualização (conveniência por navegador; falha silenciosa). */
function readViewMode(): DeckViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'images';
  } catch {
    return 'images';
  }
}

function saveViewMode(mode: DeckViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode);
  } catch {
    // Armazenamento indisponível (ex.: navegação privada): só não lembra a escolha.
  }
}

/** Tela de edição: catálogo à esquerda, deck (imagens por zona) à direita. */
export function DeckEditor({ id }: { readonly id: DeckId }) {
  const editor = useDeckEditor(id);
  const { state } = editor;

  if (state.phase === 'ready') return <Editor deck={state.deck} editor={editor} />;

  const back = (
    <a className="button button--secondary" href={routeHref({ name: 'decks' })}>
      Voltar para os decks
    </a>
  );
  const messages: Record<Exclude<typeof state.phase, 'ready'>, [string, string | null]> = {
    loading: ['Abrindo deck…', null],
    'not-found': ['Deck não encontrado', 'Ele pode ter sido excluído ou o endereço está errado.'],
    deleted: ['Deck excluído', 'Este deck foi excluído em outra aba ou janela.'],
    unreadable: ['Deck ilegível', 'message' in state ? state.message : null],
    error: ['Não foi possível abrir o deck', 'message' in state ? state.message : null],
  };
  const [title, detail] = messages[state.phase];
  return (
    <section className="panel" aria-busy={state.phase === 'loading'}>
      <h2>{title}</h2>
      {detail && <p className="muted">{detail}</p>}
      {state.phase === 'error' && (
        <button type="button" className="button" onClick={editor.reload}>
          Tentar novamente
        </button>
      )}
      {state.phase !== 'loading' && back}
    </section>
  );
}

function Editor({ deck, editor }: { readonly deck: Deck; readonly editor: Editor }) {
  const { data } = useCatalogContext();
  const { options, labelOf } = useFormatOptions();
  const { apply, saveStatus } = editor;
  const [target, setTarget] = useState<AddTarget>('deck');
  const [mode, setMode] = useState<DeckViewMode>(readViewMode);
  const [pane, setPane] = useState<'search' | 'deck'>('search');
  const [exporting, setExporting] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const targeting = useZoneTargeting(deck);
  const validation = useDeckValidation(deck);
  const readOnly = saveStatus.state === 'read-only';

  // Com o catálogo disponível, atualiza nomes salvos de cartas renomeadas.
  useEffect(() => {
    if (data) apply((d) => refreshNameSnapshots(d, (cardId) => data.byId.get(cardId)?.name));
  }, [data, apply]);

  const deckAdd: DeckAddOptions | undefined = readOnly
    ? undefined
    : {
        destination: (card) => {
          const r = targeting.resolve(card, target);
          return r.zone ? { label: r.label } : { label: null, reason: r.reason };
        },
        countFor: (card) => {
          const { zone } = targeting.resolve(card, target);
          return zone ? (deck.zones[zone].find((e) => e.cardId === card.id)?.quantity ?? 0) : 0;
        },
        onAdd: (card) => {
          const { zone } = targeting.resolve(card, target);
          if (zone) apply((d) => addCard(d, zone, { cardId: card.id, name: card.name }));
        },
      };
  const changeMode = (next: DeckViewMode) => {
    setMode(next);
    saveViewMode(next);
  };

  const total = countZone(deck, 'main') + countZone(deck, 'material');
  const formatOptions = options.filter((o) => canChangeFormat(deck.format, o.value));
  if (!formatOptions.some((o) => o.value === deck.format)) {
    formatOptions.unshift({ value: deck.format, label: labelOf(deck.format) });
  }

  return (
    <div className="deck-editor">
      <div className="editor-header">
        <a className="link-button small" href={routeHref({ name: 'decks' })}>
          ← Meus decks
        </a>
        <DeckNameInput
          key={deck.name}
          name={deck.name}
          disabled={readOnly}
          onCommit={(name) => apply((d) => renameDeck(d, name))}
        />
        <label className="field">
          <span className="visually-hidden">Formato</span>
          <select
            value={deck.format}
            disabled={readOnly || formatOptions.length < 2}
            onChange={(e) => {
              const format = e.target.value;
              apply((d) => setFormat(d, format));
            }}
          >
            {formatOptions.map((o) => (
              <option key={o.value} value={o.value}>
                Formato: {o.label}
              </option>
            ))}
          </select>
        </label>
        {!readOnly && (
          <a
            className="button button--secondary"
            href={routeHref({ name: 'import', into: deck.id })}
            title="Substituir o conteúdo deste deck por uma decklist ou código"
          >
            Importar
          </a>
        )}
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setVersionsOpen(true)}
        >
          Versões{deck.versions.length > 0 ? ` (${deck.versions.length})` : ''}
        </button>
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setExporting(true)}
        >
          Exportar
        </button>
        <SaveIndicator
          status={saveStatus}
          onRetry={editor.retrySave}
          onReload={editor.reload}
          onOverwrite={editor.overwrite}
        />
      </div>

      {/* Fora das abas: no celular a aba do deck pode estar oculta (display: none). */}
      <VersionsDialog
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        deck={deck}
        apply={apply}
        readOnly={readOnly}
        labelOf={labelOf}
      />
      <ExportDialog
        open={exporting}
        onClose={() => setExporting(false)}
        deck={deck}
        formatLabel={labelOf(deck.format)}
        validation={validation}
      />

      {editor.operationError && (
        <p className="alert alert--error" role="alert">
          {editor.operationError}
        </p>
      )}

      <div className="editor-tabs" role="tablist" aria-label="Seções do editor">
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'search'}
          className="editor-tab"
          onClick={() => setPane('search')}
        >
          Buscar cartas
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'deck'}
          className="editor-tab"
          onClick={() => setPane('deck')}
        >
          Deck ({total})
        </button>
      </div>

      <div className="editor-layout" data-pane={pane}>
        <section className="editor-catalog" aria-label="Buscar cartas">
          {!data && (
            <p className="muted small">
              Sem o catálogo não é possível adicionar cartas, mas o deck pode ser editado
              normalmente.
            </p>
          )}
          <CatalogBrowser deck={deckAdd} compact />
        </section>
        <section className="editor-deck" aria-label={`Deck: ${deck.name}`}>
          <ValidationPanel report={validation} formatLabel={labelOf(deck.format)} />
          <StatsPanel deck={deck} />
          <div className="deck-toolbar">
            <div className="deck-toolbar__group">
              <span className="field__label" id="add-target-label">
                Adicionar em
              </span>
              <div className="segmented" role="radiogroup" aria-labelledby="add-target-label">
                {ADD_TARGETS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={target === option.value}
                    className="segmented__item"
                    disabled={readOnly}
                    onClick={() => setTarget(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="deck-toolbar__group">
              <span className="field__label" id="view-mode-label">
                Exibir
              </span>
              <div className="segmented" role="radiogroup" aria-labelledby="view-mode-label">
                {(
                  [
                    ['images', 'Imagens'],
                    ['list', 'Lista'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={mode === value}
                    className="segmented__item"
                    onClick={() => changeMode(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {target === 'deck' && (
              <p className="muted small deck-toolbar__hint">
                “Deck” coloca cada carta na zona que as regras oficiais do formato aceitam:
                Champions e Regalias no Material Deck
                {deck.format === PANTHEON_FORMAT ? ', Boons na zona Pantheon' : ''}, Tokens,
                Masteries e Status em Tokens e as demais no Main Deck.
              </p>
            )}
          </div>
          <DeckView
            deck={deck}
            data={data}
            mode={mode}
            targeting={targeting}
            issueBadges={cardIssueBadges(validation)}
            deckAdd={deckAdd}
            apply={apply}
            readOnly={readOnly}
          />
        </section>
      </div>
    </div>
  );
}

function DeckNameInput(props: {
  readonly name: string;
  readonly disabled: boolean;
  readonly onCommit: (name: string) => void;
}) {
  const [value, setValue] = useState(props.name);
  const commit = () => {
    if (value.trim() === '') setValue(props.name);
    else if (value !== props.name) props.onCommit(value);
  };
  return (
    <label className="field field--grow">
      <span className="visually-hidden">Nome do deck</span>
      <input
        type="text"
        className="deck-name-input"
        value={value}
        maxLength={DECK_NAME_MAX_LENGTH}
        disabled={props.disabled}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setValue(props.name);
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}
