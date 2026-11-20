import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '../../i18n/store';

/** Destino do menu "Adicionar em…"; `reason` preenchido = opção desativada (motivo visível). */
export interface AddToOption {
  readonly key: string;
  readonly label: string;
  readonly reason: string | null;
}

/**
 * Menu "Adicionar em…" do detalhe da carta (F06): botão que abre uma lista
 * `role="menu"`. Setas/Home/End movem o foco, Enter ou Espaço escolhem, Esc e
 * Tab fecham; ao fechar, o foco volta ao botão. Opções bloqueadas continuam
 * alcançáveis pelas setas (`aria-disabled`) e mostram o motivo.
 */
export function AddToMenu({
  options,
  onChoose,
}: {
  readonly options: readonly AddToOption[];
  readonly onChoose: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const t = useI18n().m.card;

  useEffect(() => {
    if (open) items.current[active]?.focus();
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const close = (focusToggle: boolean) => {
    setOpen(false);
    if (focusToggle) toggle.current?.focus();
  };
  const openAt = (index: number) => {
    setActive(index);
    setOpen(true);
  };
  const choose = (option: AddToOption) => {
    if (option.reason !== null) return;
    onChoose(option.key);
    close(true);
  };

  const onToggleKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openAt(event.key === 'ArrowDown' ? 0 : options.length - 1);
    }
  };
  const onMenuKey = (event: KeyboardEvent) => {
    const last = options.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: active === last ? 0 : active + 1,
      ArrowUp: active === 0 ? last : active - 1,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setActive(next);
    } else if (event.key === 'Escape') {
      // Não deixa o Esc fechar também o diálogo da carta.
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') {
      close(false);
    }
  };

  return (
    <div className="add-to-menu" ref={root}>
      <button
        ref={toggle}
        type="button"
        className="button button--secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => (open ? close(false) : openAt(0))}
        onKeyDown={onToggleKey}
      >
        {t.addToMenu}
      </button>
      <div
        id={menuId}
        role="menu"
        aria-label={t.addToMenuLabel}
        className="add-to-menu__panel"
        hidden={!open}
        onKeyDown={onMenuKey}
      >
        {options.map((option, index) => (
          <button
            key={option.key}
            ref={(element) => {
              items.current[index] = element;
            }}
            type="button"
            role="menuitem"
            tabIndex={index === active ? 0 : -1}
            className="add-to-menu__item"
            aria-disabled={option.reason !== null || undefined}
            onClick={() => choose(option)}
          >
            <span>{option.label}</span>
            {option.reason !== null && <span className="add-to-menu__reason">{option.reason}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
