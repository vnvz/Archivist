import { useId, useState, type FormEvent } from 'react';
import {
  WANT_NOTE_MAX_LENGTH,
  WANT_QUANTITY_MAX,
  countWants,
  type CardEdition,
  type CatalogCard,
  type EditionId,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { describeWantlistError } from '../../i18n/wantlist-errors';
import { routeHref } from '../../routing';
import { addCardToWantlist } from './wantlist-actions';
import {
  UNPICKED,
  WantlistPicker,
  pickerTarget,
  rememberWantlist,
  useSavedWantlists,
  type PickerValue,
} from './WantlistPicker';

/**
 * Como o detalhe da carta adiciona à wantlist:
 * - `pick`: o jogador escolhe uma wantlist salva (ou cria uma) — catálogo e
 *   editor de deck;
 * - `fixed`: a wantlist aberta no editor de wantlist.
 */
export type WantAddMode =
  | { readonly kind: 'pick' }
  | {
      readonly kind: 'fixed';
      readonly name: string;
      readonly onAdd: (
        card: CatalogCard,
        editionId: EditionId | null,
        quantity: number,
        note: string,
      ) => boolean;
    };

interface AddToWantlistProps {
  readonly card: CatalogCard;
  /** Edição em exibição no diálogo: a "esta versão" do formulário. */
  readonly edition: CardEdition | null;
  readonly mode: WantAddMode;
}

/** Formulário "Adicionar à wantlist" do detalhe da carta. */
export function AddToWantlist({ card, edition, mode }: AddToWantlistProps) {
  const { m } = useI18n();
  const t = m.wantAdd;
  const [specific, setSpecific] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [picker, setPicker] = useState<PickerValue>(UNPICKED);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<
    { kind: 'added'; text: string; id: string | null } | { kind: 'error'; text: string } | null
  >(null);
  const saved = useSavedWantlists();
  const ids = { quantity: useId(), note: useId(), version: useId() };
  const editionId = specific && edition ? edition.id : null;
  const versionLabel = edition ? `${edition.set.prefix} #${edition.collectorNumber}` : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setResult(null);
    if (mode.kind === 'fixed') {
      if (mode.onAdd(card, editionId, quantity, note)) {
        setResult({ kind: 'added', text: t.added(quantity, card.name, mode.name), id: null });
      }
      return;
    }
    setBusy(true);
    try {
      const wantlist = await addCardToWantlist(
        pickerTarget(picker, t.defaultName),
        { cardId: card.id, name: card.name, editionId },
        quantity,
        note,
      );
      rememberWantlist(wantlist.id);
      setPicker({
        id: wantlist.id,
        newName: '',
        label: t.option(wantlist.name, countWants(wantlist)),
      });
      setResult({
        kind: 'added',
        text: t.added(quantity, card.name, wantlist.name),
        id: wantlist.id,
      });
    } catch (error) {
      setResult({ kind: 'error', text: describeWantlistError(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="want-add" onSubmit={(e) => void submit(e)} aria-label={t.formLabel}>
      {mode.kind === 'pick' && (
        <WantlistPicker
          ready={saved.phase !== 'loading'}
          wantlists={saved.wantlists}
          value={picker}
          onChange={setPicker}
          newNamePlaceholder={t.defaultName}
        />
      )}
      <fieldset className="want-add__version">
        <legend className="field__label">{t.version}</legend>
        <label className="checkbox">
          <input
            type="radio"
            name={ids.version}
            checked={!specific}
            onChange={() => setSpecific(false)}
          />
          {t.anyVersion}
        </label>
        {edition && versionLabel && (
          <label className="checkbox">
            <input
              type="radio"
              name={ids.version}
              checked={specific}
              onChange={() => setSpecific(true)}
            />
            {t.thisVersion(versionLabel)}
          </label>
        )}
        {card.editions.length > 1 && <p className="muted small">{t.versionHint}</p>}
      </fieldset>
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
            max={WANT_QUANTITY_MAX}
            value={quantity}
            onChange={(e) => {
              const n = Math.trunc(Number(e.target.value));
              setQuantity(Number.isFinite(n) ? Math.min(WANT_QUANTITY_MAX, Math.max(1, n)) : 1);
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
            maxLength={WANT_NOTE_MAX_LENGTH}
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
                  href={routeHref({ name: 'wantlist', id: result.id })}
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
