import { useId, useState } from 'react';
import {
  TIERS_MAX,
  TIER_LABEL_MAX_LENGTH,
  addTier,
  assertNameAllowed,
  moveTier,
  removeTier,
  tierTextColor,
  updateTier,
  type Tier,
  type Tierlist,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { Modal } from '../../ui/Modal';

/**
 * Editar tiers (spec 04): rótulo, cor livre (seletor do navegador e campo
 * `#rrggbb`), ordem, acrescentar (até 10) e excluir (as cartas do tier vão
 * para "Sem tier"; sempre sobra um). Cada mudança passa pelo `apply` do
 * editor: entra no desfazer e é salva sozinha.
 */
export function TierEditDialog({
  open,
  onClose,
  tierlist,
  apply,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly tierlist: Tierlist;
  readonly apply: (operation: (tierlist: Tierlist) => Tierlist) => boolean;
}) {
  const t = useI18n().m.tierlists;
  return (
    <Modal open={open} title={t.tiersTitle} onClose={onClose} className="modal--wide">
      {open && (
        <>
          <p className="muted small">{t.tiersHelp(TIER_LABEL_MAX_LENGTH)}</p>
          <ol className="tier-edit-list">
            {tierlist.tiers.map((tier, index) => (
              <TierEditRow
                key={tier.id}
                tier={tier}
                index={index}
                count={tierlist.tiers.length}
                items={tierlist.placements[tier.id]?.length ?? 0}
                apply={apply}
              />
            ))}
          </ol>
          <div className="form-actions">
            <button
              type="button"
              className="button button--secondary"
              disabled={tierlist.tiers.length >= TIERS_MAX}
              onClick={() => apply((tl) => addTier(tl, t.newTierLabel, '#9aa4b8'))}
            >
              {t.addTier}
            </button>
            <span className="muted small">{t.tierCount(tierlist.tiers.length, TIERS_MAX)}</span>
            <button type="button" className="button" onClick={onClose}>
              {t.done}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function TierEditRow({
  tier,
  index,
  count,
  items,
  apply,
}: {
  readonly tier: Tier;
  readonly index: number;
  readonly count: number;
  readonly items: number;
  readonly apply: (operation: (tierlist: Tierlist) => Tierlist) => boolean;
}) {
  const t = useI18n().m.tierlists;
  const [label, setLabel] = useState(tier.label);
  const [hex, setHex] = useState(tier.color);
  const ids = { label: useId(), color: useId(), hex: useId() };
  const commitLabel = () => {
    if (label === tier.label) return;
    const ok = apply((tl) => {
      assertNameAllowed(label, 'tier');
      return updateTier(tl, tier.id, { label });
    });
    if (!ok) setLabel(tier.label);
  };
  const commitColor = (value: string) => {
    if (!apply((tl) => updateTier(tl, tier.id, { color: value }))) setHex(tier.color);
  };
  return (
    <li className="tier-edit">
      <span
        className="tier-edit__swatch"
        style={{ background: tier.color, color: tierTextColor(tier.color) }}
        aria-hidden="true"
      >
        {tier.label}
      </span>
      <div className="field">
        <label className="field__label" htmlFor={ids.label}>
          {t.tierLabel}
        </label>
        <input
          id={ids.label}
          type="text"
          value={label}
          maxLength={TIER_LABEL_MAX_LENGTH}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={commitLabel}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
      </div>
      <div className="field tier-edit__color">
        <label className="field__label" htmlFor={ids.color}>
          {t.tierColor}
        </label>
        <div className="tier-edit__color-inputs">
          <input
            id={ids.color}
            type="color"
            value={tier.color}
            onChange={(e) => {
              setHex(e.target.value);
              commitColor(e.target.value);
            }}
          />
          <input
            type="text"
            className="tier-edit__hex"
            aria-label={t.tierColorHex(tier.label)}
            value={hex}
            maxLength={7}
            spellCheck={false}
            onChange={(e) => setHex(e.target.value)}
            onBlur={() => hex !== tier.color && commitColor(hex)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </div>
      </div>
      <div className="tier-edit__actions">
        <button
          type="button"
          className="icon-button"
          aria-label={t.moveTierUp(tier.label)}
          disabled={index === 0}
          onClick={() => apply((tl) => moveTier(tl, tier.id, index - 1))}
        >
          ↑
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={t.moveTierDown(tier.label)}
          disabled={index === count - 1}
          onClick={() => apply((tl) => moveTier(tl, tier.id, index + 1))}
        >
          ↓
        </button>
        <button
          type="button"
          className="button button--ghost button--danger-text"
          disabled={count <= 1}
          title={items > 0 ? t.removeTierHint(items) : undefined}
          onClick={() => apply((tl) => removeTier(tl, tier.id))}
        >
          {t.removeTier}
          <span className="visually-hidden"> {tier.label}</span>
        </button>
      </div>
    </li>
  );
}
