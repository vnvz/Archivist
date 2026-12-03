import { useId, useState, type FormEvent } from 'react';
import {
  BINDER_CONDITIONS,
  BINDER_FINISHES,
  BINDER_NOTE_MAX_LENGTH,
  BINDER_QUANTITY_MAX,
  DEFAULT_BINDER_CONDITION,
  DEFAULT_BINDER_FINISH,
  countBinderCards,
  countBinderOf,
  getDefaultEdition,
  type BinderCardInput,
  type BinderCondition,
  type BinderFinish,
  type CardEdition,
  type CatalogCard,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { describeBinderError } from '../../i18n/binder-errors';
import { routeHref } from '../../routing';
import { addCardToBinder } from './binder-actions';
import {
  BinderPicker,
  UNPICKED,
  pickerTarget,
  rememberBinder,
  useSavedBinders,
  type PickerValue,
} from './BinderPicker';

/**
 * Como o detalhe da carta adiciona ao binder:
 * - `pick`: o jogador escolhe um binder salvo (ou cria um): catálogo e editor de deck;
 * - `fixed`: o binder aberto no editor de binder.
 */
export type BinderAddMode =
  | { readonly kind: 'pick' }
  | {
      readonly kind: 'fixed';
      readonly name: string;
      readonly onAdd: (card: BinderCardInput, quantity: number, note: string) => boolean;
    };

/** Cópias desta carta em todos os binders legíveis ("No Binder: N"). */
export function useBinderCount(cardId: string): number | null {
  const saved = useSavedBinders();
  if (saved.phase !== 'ready') return null;
  return saved.binders.reduce((sum, b) => sum + countBinderOf(b, cardId), 0);
}

/** Formulário "Adicionar ao Binder" do detalhe da carta. */
export function AddToBinder({
  card,
  edition,
  mode,
}: {
  readonly card: CatalogCard;
  /** Edição em exibição no diálogo: o padrão do formulário. */
  readonly edition: CardEdition | null;
  readonly mode: BinderAddMode;
}) {
  const { m } = useI18n();
  const t = m.binderAdd;
  const fallback = edition ?? getDefaultEdition(card);
  const [editionId, setEditionId] = useState(fallback?.id ?? '');
  const [finish, setFinish] = useState<BinderFinish>(DEFAULT_BINDER_FINISH);
  const [condition, setCondition] = useState<BinderCondition>(DEFAULT_BINDER_CONDITION);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [picker, setPicker] = useState<PickerValue>(UNPICKED);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<
    { kind: 'added'; text: string; id: string | null } | { kind: 'error'; text: string } | null
  >(null);
  const saved = useSavedBinders();
  const ids = {
    edition: useId(),
    finish: useId(),
    condition: useId(),
    quantity: useId(),
    note: useId(),
  };
  // Sem edição no catálogo não há como guardar a carta (a edição é obrigatória).
  if (!fallback) return <p className="muted small">{t.noEdition}</p>;

  const input: BinderCardInput = { cardId: card.id, editionId, name: card.name, finish, condition };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setResult(null);
    if (mode.kind === 'fixed') {
      if (mode.onAdd(input, quantity, note)) {
        setResult({ kind: 'added', text: t.added(quantity, card.name, mode.name), id: null });
      }
      return;
    }
    setBusy(true);
    try {
      const binder = await addCardToBinder(
        pickerTarget(picker, t.defaultName),
        input,
        quantity,
        note,
      );
      rememberBinder(binder.id);
      setPicker({
        id: binder.id,
        newName: '',
        label: t.option(binder.name, countBinderCards(binder)),
      });
      setResult({ kind: 'added', text: t.added(quantity, card.name, binder.name), id: binder.id });
    } catch (error) {
      setResult({ kind: 'error', text: describeBinderError(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="binder-add" onSubmit={(e) => void submit(e)} aria-label={t.formLabel}>
      {mode.kind === 'pick' && (
        <BinderPicker
          ready={saved.phase !== 'loading'}
          binders={saved.binders}
          value={picker}
          onChange={setPicker}
          newNamePlaceholder={t.defaultName}
        />
      )}
      <div className="field">
        <label className="field__label" htmlFor={ids.edition}>
          {t.edition}
        </label>
        <select id={ids.edition} value={editionId} onChange={(e) => setEditionId(e.target.value)}>
          {card.editions.map((e) => (
            <option key={e.id} value={e.id}>
              {t.editionOption(e.set.name, e.set.prefix, e.collectorNumber)}
            </option>
          ))}
        </select>
      </div>
      <div className="want-add__row">
        <div className="field">
          <label className="field__label" htmlFor={ids.finish}>
            {t.finish}
          </label>
          <select
            id={ids.finish}
            value={finish}
            onChange={(e) => setFinish(e.target.value as BinderFinish)}
          >
            {BINDER_FINISHES.map((f) => (
              <option key={f} value={f}>
                {m.binderFinish[f]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ids.condition}>
            {t.condition}
          </label>
          <select
            id={ids.condition}
            value={condition}
            onChange={(e) => setCondition(e.target.value as BinderCondition)}
          >
            {BINDER_CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {m.binderCondition[c]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="want-add__row">
        <div className="field want-add__qty">
          <label className="field__label" htmlFor={ids.quantity}>
            {t.quantity}
          </label>
          <input
            id={ids.quantity}
            type="number"
            inputMode="numeric"
            min={1}
            max={BINDER_QUANTITY_MAX}
            value={quantity}
            onChange={(e) => {
              const n = Math.trunc(Number(e.target.value));
              setQuantity(Number.isFinite(n) ? Math.min(BINDER_QUANTITY_MAX, Math.max(1, n)) : 1);
            }}
          />
        </div>
        <div className="field field--grow">
          <label className="field__label" htmlFor={ids.note}>
            {t.note}
          </label>
          <input
            id={ids.note}
            type="text"
            value={note}
            maxLength={BINDER_NOTE_MAX_LENGTH}
            placeholder={t.notePlaceholder}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      <div className="want-add__actions">
        <button type="submit" className="button" disabled={busy}>
          {mode.kind === 'fixed' ? t.submitFixed : t.submit}
        </button>
        <span className="small" role="status">
          {result?.kind === 'added' && (
            <>
              {result.text}{' '}
              {result.id && (
                <a
                  className="button button--ghost button--compact"
                  href={routeHref({ name: 'binder', id: result.id })}
                >
                  {t.open}
                </a>
              )}
            </>
          )}
        </span>
      </div>
      {result?.kind === 'error' && (
        <p className="alert alert--error small" role="alert">
          {result.text}
        </p>
      )}
    </form>
  );
}
