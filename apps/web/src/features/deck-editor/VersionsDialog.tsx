import { useId, useState, type FormEvent } from 'react';
import {
  assertNameAllowed,
  MAX_VERSIONS,
  VERSION_LABEL_MAX_LENGTH,
  ZONES,
  deleteVersion,
  diffDeckContents,
  restoreVersion,
  saveVersion,
  type Deck,
  type DeckVersion,
  type DeckZones,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { newDeckId, nowIso } from '../../services';
import { Modal } from '../../ui/Modal';
import { NameProblem, useNameProblem } from '../../ui/NameProblem';

/**
 * Versões salvas manualmente (Fase 7): salvar o conteúdo atual com um nome,
 * comparar (com o deck atual ou entre versões), restaurar e excluir. As
 * versões ficam no próprio deck; restaurar troca só formato e zonas.
 */

const CURRENT = 'current';

const total = (zones: DeckZones) =>
  Object.values(zones).reduce((s, entries) => s + entries.reduce((n, e) => n + e.quantity, 0), 0);

export function VersionsDialog({
  open,
  onClose,
  deck,
  apply,
  readOnly,
  labelOf,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly deck: Deck;
  readonly apply: (operation: (deck: Deck) => Deck) => void;
  readonly readOnly: boolean;
  readonly labelOf: (format: string) => string;
}) {
  const [label, setLabel] = useState('');
  const { m, dateTime } = useI18n();
  const t = m.versions;
  const versionName = (version: DeckVersion, index: number) =>
    version.label || t.fallbackName(index + 1);
  const [compare, setCompare] = useState<{ from: string; to: string } | null>(null);
  const [confirm, setConfirm] = useState<{
    kind: 'restore' | 'delete';
    version: DeckVersion;
    name: string;
  } | null>(null);
  const versions = deck.versions;
  const full = versions.length >= MAX_VERSIONS;
  const newest = [...versions].reverse();

  const labelProblemId = useId();
  const labelProblem = useNameProblem(label, 'version');

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (labelProblem) return; // o aviso já está ao lado do campo
    apply((d) => {
      assertNameAllowed(label, 'version');
      return saveVersion(d, { id: newDeckId(), label, now: nowIso() });
    });
    setLabel('');
  };

  const contentOf = (id: string) => {
    if (id === CURRENT) return { format: deck.format, zones: deck.zones, name: t.currentDeck };
    const index = versions.findIndex((v) => v.id === id);
    const version = versions[index];
    return version ? { ...version, name: versionName(version, index) } : null;
  };

  return (
    <Modal open={open} title={t.title} onClose={onClose} className="modal--wide">
      <p className="muted small">{t.intro}</p>

      {!readOnly && (
        <form className="versions-save" onSubmit={save}>
          <label className="field field--grow">
            <span className="field__label">{t.nameLabel}</span>
            <input
              type="text"
              value={label}
              maxLength={VERSION_LABEL_MAX_LENGTH}
              placeholder={t.namePlaceholder}
              onChange={(e) => setLabel(e.target.value)}
              disabled={full}
              aria-invalid={labelProblem ? true : undefined}
              aria-describedby={labelProblemId}
            />
            <NameProblem id={labelProblemId} message={labelProblem} />
          </label>
          <button type="submit" className="button" disabled={full}>
            {t.saveCurrent}
          </button>
        </form>
      )}
      {full && (
        <p className="alert small" role="status">
          {t.limit(MAX_VERSIONS)}
        </p>
      )}

      {versions.length === 0 ? (
        <p className="empty-state">{t.none}</p>
      ) : (
        <ul className="versions-list">
          {newest.map((version) => {
            const index = versions.indexOf(version);
            const name = versionName(version, index);
            return (
              <li key={version.id} className="version-item">
                <div>
                  <strong>{name}</strong>
                  <p className="muted small">
                    {dateTime(version.createdAt)} · {labelOf(version.format)} ·{' '}
                    {t.cards(total(version.zones))}
                  </p>
                </div>
                <div className="version-item__actions">
                  <button
                    type="button"
                    className="button button--ghost button--compact"
                    onClick={() => setCompare({ from: version.id, to: CURRENT })}
                  >
                    {t.compare}
                  </button>
                  {!readOnly && (
                    <>
                      <button
                        type="button"
                        className="button button--ghost button--compact"
                        onClick={() => setConfirm({ kind: 'restore', version, name })}
                      >
                        {t.restore}
                      </button>
                      <button
                        type="button"
                        className="button button--ghost button--compact button--danger-text"
                        onClick={() => setConfirm({ kind: 'delete', version, name })}
                      >
                        {m.common.delete}
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {compare && (
        <Comparison
          options={[
            { id: CURRENT, name: t.currentDeck },
            ...newest.map((v) => ({ id: v.id, name: versionName(v, versions.indexOf(v)) })),
          ]}
          compare={compare}
          onChange={setCompare}
          contentOf={contentOf}
          labelOf={labelOf}
        />
      )}

      {confirm && (
        <div className="alert version-confirm" role="alert">
          {confirm.kind === 'restore' ? (
            <p>
              {t.restoreLead}
              <strong>{confirm.name}</strong>
              {t.restoreTail}
            </p>
          ) : (
            <p>
              {t.deleteLead}
              <strong>{confirm.name}</strong>
              {t.deleteTail}
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setConfirm(null)}
            >
              {m.common.cancel}
            </button>
            <button
              type="button"
              className={confirm.kind === 'delete' ? 'button button--danger' : 'button'}
              onClick={() => {
                const { kind, version } = confirm;
                apply((d) =>
                  kind === 'restore' ? restoreVersion(d, version.id) : deleteVersion(d, version.id),
                );
                if (
                  kind === 'delete' &&
                  (compare?.from === version.id || compare?.to === version.id)
                )
                  setCompare(null);
                setConfirm(null);
              }}
            >
              {confirm.kind === 'restore' ? t.restore : m.common.delete}
            </button>
          </div>
        </div>
      )}

      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={onClose}>
          {m.common.close}
        </button>
      </div>
    </Modal>
  );
}

function Comparison({
  options,
  compare,
  onChange,
  contentOf,
  labelOf,
}: {
  readonly options: readonly { id: string; name: string }[];
  readonly compare: { from: string; to: string };
  readonly onChange: (compare: { from: string; to: string }) => void;
  readonly contentOf: (id: string) => { format: string; zones: DeckZones; name: string } | null;
  readonly labelOf: (format: string) => string;
}) {
  const from = contentOf(compare.from);
  const to = contentOf(compare.to);
  const t = useI18n().m.versions;
  if (!from || !to) return null;
  const diff = diffDeckContents(from, to);
  const select = (key: 'from' | 'to', label: string) => (
    <label className="field">
      <span className="field__label">{label}</span>
      <select
        value={compare[key]}
        onChange={(e) => onChange({ ...compare, [key]: e.target.value })}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <section className="version-compare" aria-label={t.comparison}>
      <h3>{t.comparison}</h3>
      <div className="version-compare__pick">
        {select('from', t.from)}
        {select('to', t.to)}
      </div>
      {diff.formatChanged && (
        <p className="small">{t.formatChange(labelOf(from.format), labelOf(to.format))}</p>
      )}
      {diff.zones.length === 0 ? (
        <p className="muted small">{t.noDiff}</p>
      ) : (
        diff.zones.map(({ zone, lines }) => (
          <div key={zone} className="version-diff">
            <h4>{ZONES[zone].label}</h4>
            <ul>
              {lines.map((line) => {
                const delta = line.after - line.before;
                const kind = line.before === 0 ? 'added' : line.after === 0 ? 'removed' : 'changed';
                return (
                  <li key={line.cardId} data-kind={kind}>
                    <span className="version-diff__delta" data-sign={delta > 0 ? 'up' : 'down'}>
                      {delta > 0 ? `+${delta}` : `−${-delta}`}
                    </span>{' '}
                    {line.name}{' '}
                    <span className="muted small">
                      ({line.before} → {line.after}
                      {kind === 'added' ? t.added : kind === 'removed' ? t.removed : ''})
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
