import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/store';
import { IS_APPLE, isDialogOpen, isTextTarget } from './keyboard';
import { Modal } from './Modal';

/**
 * Atalhos de teclado do site (desktop): botão no cabeçalho (escondido no toque, ver
 * `styles/layout.css`) e a tecla "?" fora de campos de texto e de diálogos. A lista é a dos
 * atalhos que já existem: "/" (catálogo), desfazer/refazer (editores), Esc e 1–9 (tierlist).
 */
export function ShortcutsButton() {
  const { m } = useI18n();
  const t = m.shortcuts;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTextTarget(event.target) || isDialogOpen()) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const mod = IS_APPLE ? '⌘' : 'Ctrl';
  const rows: readonly (readonly [readonly string[], string])[] = [
    [['/'], t.search],
    [[mod, 'Z'], t.undo],
    [[mod, 'Shift', 'Z'], t.redo],
    [['Esc'], t.escape],
    [['1', '…', '9'], t.tier],
    [['?'], t.help],
  ];

  return (
    <>
      <button
        type="button"
        className="shortcuts-toggle"
        aria-label={t.open}
        title={t.open}
        aria-keyshortcuts="?"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <rect
            x="2.5"
            y="6"
            width="19"
            height="12"
            rx="2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M8 14h8"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <Modal open={open} title={t.title} onClose={() => setOpen(false)}>
        <table className="shortcuts-table">
          <tbody>
            {rows.map(([keys, label]) => (
              <tr key={label}>
                <th scope="row">
                  {keys.map((key, i) =>
                    key === '…' ? (
                      <span key={i} aria-hidden="true">
                        {' '}
                        –{' '}
                      </span>
                    ) : (
                      <kbd key={i}>{key}</kbd>
                    ),
                  )}
                </th>
                <td>{label}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">{t.note}</p>
        <div className="form-actions">
          <button type="button" className="button" onClick={() => setOpen(false)}>
            {m.common.close}
          </button>
        </div>
      </Modal>
    </>
  );
}
