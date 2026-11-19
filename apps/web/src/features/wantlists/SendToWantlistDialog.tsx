import { useState, type FormEvent } from 'react';
import { ZONES, countWants, countZone, type Deck, type ZoneId } from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { describeWantlistError } from '../../i18n/wantlist-errors';
import { routeHref } from '../../routing';
import { Modal } from '../../ui/Modal';
import { displayZones } from '../deck-editor/zone-targeting';
import { sendDeckToWantlist } from './wantlist-actions';
import {
  UNPICKED,
  WantlistPicker,
  pickerTarget,
  rememberWantlist,
  useSavedWantlists,
  type PickerValue,
} from './WantlistPicker';

/** Zonas pessoais: fora da seleção inicial. */
const PERSONAL_ZONES: readonly ZoneId[] = ['tokens', 'maybeboard'];

interface SendToWantlistDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly deck: Deck;
}

/** Editor de deck → "Enviar à wantlist": leva as cartas (por zona) para uma wantlist. */
export function SendToWantlistDialog({ open, onClose, deck }: SendToWantlistDialogProps) {
  const t = useI18n().m.sendToWantlist;
  return (
    <Modal open={open} title={t.title} onClose={onClose}>
      {open && <SendForm deck={deck} onClose={onClose} />}
    </Modal>
  );
}

function SendForm({ deck, onClose }: { readonly deck: Deck; readonly onClose: () => void }) {
  const { m } = useI18n();
  const t = m.sendToWantlist;
  const available = displayZones(deck.format).filter((z) => deck.zones[z].length > 0);
  const [zones, setZones] = useState<readonly ZoneId[]>(() =>
    available.filter((z) => !PERSONAL_ZONES.includes(z)),
  );
  const [keepEditions, setKeepEditions] = useState(false);
  const [picker, setPicker] = useState<PickerValue>(UNPICKED);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = useSavedWantlists();
  const defaultName = t.defaultName(deck.name);
  const copies = zones.reduce((sum, zone) => sum + countZone(deck, zone), 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const { wantlist, changed } = await sendDeckToWantlist(
        pickerTarget(picker, defaultName),
        deck,
        { zones, keepEditions },
      );
      rememberWantlist(wantlist.id);
      setPicker({
        id: wantlist.id,
        newName: '',
        label: m.wantAdd.option(wantlist.name, countWants(wantlist)),
      });
      setDone({ id: wantlist.id, text: t.done(changed, wantlist.name) });
    } catch (e) {
      setError(describeWantlistError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <p className="muted small">{t.intro}</p>
      <WantlistPicker
        ready={saved.phase !== 'loading'}
        wantlists={saved.wantlists}
        value={picker}
        onChange={setPicker}
        newNamePlaceholder={defaultName}
      />
      <fieldset className="radio-group">
        <legend className="field__label">{t.zones}</legend>
        {available.map((zone) => (
          <label key={zone} className="checkbox">
            <input
              type="checkbox"
              checked={zones.includes(zone)}
              onChange={(e) =>
                setZones(
                  e.target.checked
                    ? available.filter((z) => z === zone || zones.includes(z))
                    : zones.filter((z) => z !== zone),
                )
              }
            />
            {ZONES[zone].label} ({countZone(deck, zone)})
          </label>
        ))}
      </fieldset>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={keepEditions}
          onChange={(e) => setKeepEditions(e.target.checked)}
        />
        {t.keepEditions}
      </label>
      <p className="muted small">{t.maxNote}</p>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="alert small" role="status">
          {done.text}{' '}
          <a
            className="button button--ghost button--compact"
            href={routeHref({ name: 'wantlist', id: done.id })}
          >
            {t.open}
          </a>
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onClose}>
          {m.common.close}
        </button>
        <button type="submit" className="button" disabled={busy || zones.length === 0}>
          {t.submit(copies)}
        </button>
      </div>
    </form>
  );
}
