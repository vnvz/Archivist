import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  UNRANKED,
  getDefaultEdition,
  tierTextColor,
  type CardId,
  type CatalogCard,
  type TierId,
  type TierItem,
  type Tierlist,
} from '@ga-deckbuilder/core';
import type { CatalogData } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { CardImage } from '../../ui/CardImage';
import { useFloatingMenu } from '../../ui/floating-menu';
import { editionImageUrl } from '../catalog-browser/format';

/**
 * Quadro da tierlist (spec 04): tiers como linhas (rótulo colorido e cartas) e
 * "Sem tier" embaixo (no celular, uma gaveta presa ao pé da tela). Editável:
 *
 * - tocar/clicar numa carta abre "Mover para…" (tiers, Sem tier, detalhes,
 *   remover);
 * - teclado: setas navegam entre as cartas; 1–9 mandam para o tier da posição,
 *   0 para "Sem tier";
 * - arrastar com Pointer Events: mouse (a partir de alguns pixels) e toque
 *   (segurando um instante, para não brigar com a rolagem), com indicador da
 *   posição de destino.
 *
 * Toda mudança é anunciada numa região `aria-live` ("Movida para A, posição 3").
 */

type Where = TierId | typeof UNRANKED;

export interface TierBoardProps {
  readonly tierlist: Tierlist;
  readonly data: CatalogData | null;
  readonly editable: boolean;
  readonly onMove?: (cardId: CardId, to: Where, index?: number) => void;
  readonly onRemove?: (cardId: CardId) => void;
  readonly onOpen: (card: CatalogCard, item: TierItem) => void;
}

interface DragState {
  readonly cardId: CardId;
  readonly name: string;
  readonly imageUrl: string | null;
  readonly x: number;
  readonly y: number;
  readonly target: { readonly where: Where; readonly index: number } | null;
}

/** Movimento mínimo (px) para o mouse começar a arrastar; o toque espera um instante parado. */
const DRAG_THRESHOLD = 6;
const TOUCH_HOLD_MS = 280;
const TOUCH_SLOP = 10;

export function TierBoard({ tierlist, data, editable, onMove, onRemove, onOpen }: TierBoardProps) {
  const { m } = useI18n();
  const t = m.tierlists;
  const board = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState('');
  const [drag, setDragState] = useState<DragState | null>(null);
  // Espelho do arraste para os eventos do documento (sem efeitos dentro de atualizadores).
  const dragRef = useRef<DragState | null>(null);
  const setDrag = (next: DragState | null) => {
    dragRef.current = next;
    setDragState(next);
  };
  const [drawerOpen, setDrawerOpen] = useState(true);
  /** Carta que deve receber o foco depois de uma mudança feita pelo teclado. */
  const focusAfter = useRef<CardId | null>(null);
  const suppressClick = useRef(false);

  const rows: { where: Where; label: string; color: string | null; items: readonly TierItem[] }[] =
    [
      ...tierlist.tiers.map((tier) => ({
        where: tier.id,
        label: tier.label,
        color: tier.color,
        items: tierlist.placements[tier.id] ?? [],
      })),
      { where: UNRANKED, label: t.unranked, color: null, items: tierlist.unranked },
    ];
  const labelOf = (where: Where) =>
    where === UNRANKED ? t.unranked : (tierlist.tiers.find((x) => x.id === where)?.label ?? '');

  const cardOf = (item: TierItem) => data?.byId.get(item.cardId);
  const nameOf = (item: TierItem) => cardOf(item)?.name ?? item.nameSnapshot;
  const imageOf = (item: TierItem) => {
    const card = cardOf(item);
    if (!card || !data) return null;
    return editionImageUrl(
      data.imageBaseUrl,
      card.editions.find((e) => e.id === item.editionId) ?? getDefaultEdition(card),
    );
  };

  /** Move e anuncia; `focus` mantém o foco na carta (teclado). */
  const move = (item: TierItem, to: Where, index?: number, focus = false) => {
    if (!onMove) return;
    const target = to === UNRANKED ? tierlist.unranked : (tierlist.placements[to] ?? []);
    const others = target.filter((i) => i.cardId !== item.cardId);
    const position = Math.min(index ?? others.length, others.length) + 1;
    if (focus) focusAfter.current = item.cardId;
    onMove(item.cardId, to, index);
    setAnnouncement(t.moved(nameOf(item), labelOf(to), position));
  };

  useLayoutEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    board.current
      ?.querySelector<HTMLButtonElement>(`[data-card-id="${CSS.escape(id)}"] .tier-item__button`)
      ?.focus();
  });

  // ---------- Teclado ----------
  const buttons = () => [
    ...(board.current?.querySelectorAll<HTMLButtonElement>('.tier-item__button') ?? []),
  ];
  const onItemKey = (event: ReactKeyboardEvent, item: TierItem, where: Where) => {
    const all = buttons();
    const current = event.currentTarget as HTMLButtonElement;
    const i = all.indexOf(current);
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      all[i + (event.key === 'ArrowRight' ? 1 : -1)]?.focus();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const rowIndex = rows.findIndex((r) => r.where === where);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      for (let r = rowIndex + step; r >= 0 && r < rows.length; r += step) {
        const first = rows[r]!.items[0];
        if (first) {
          board.current
            ?.querySelector<HTMLButtonElement>(
              `[data-card-id="${CSS.escape(first.cardId)}"] .tier-item__button`,
            )
            ?.focus();
          return;
        }
      }
      return;
    }
    if (!editable || event.altKey || event.ctrlKey || event.metaKey) return;
    if (/^[0-9]$/.test(event.key)) {
      const n = Number(event.key);
      const to = n === 0 ? UNRANKED : tierlist.tiers[n - 1]?.id;
      if (!to) return;
      event.preventDefault();
      move(item, to, undefined, true);
    }
  };

  // ---------- Arrastar (Pointer Events) ----------
  const pending = useRef<{
    item: TierItem;
    pointerId: number;
    x: number;
    y: number;
    touch: boolean;
    armed: boolean;
    timer: number;
  } | null>(null);

  /** Lista e posição sob o ponteiro (o "fantasma" não recebe eventos). */
  const targetAt = (x: number, y: number): DragState['target'] => {
    const element = document.elementFromPoint(x, y);
    const list = element?.closest<HTMLElement>('[data-drop]');
    if (!list || !board.current?.contains(list)) return null;
    const where = list.dataset['drop']!;
    const items = [...list.querySelectorAll<HTMLElement>('.tier-item')];
    let index = items.length;
    for (const [i, el] of items.entries()) {
      const rect = el.getBoundingClientRect();
      if (y < rect.top || (y <= rect.bottom && x < rect.left + rect.width / 2)) {
        index = i;
        break;
      }
    }
    return { where, index };
  };

  const startDrag = (x: number, y: number) => {
    const p = pending.current;
    if (!p) return;
    p.armed = true;
    setDrag({
      cardId: p.item.cardId,
      name: nameOf(p.item),
      imageUrl: imageOf(p.item),
      x,
      y,
      target: targetAt(x, y),
    });
  };

  useEffect(() => {
    if (!editable) return;
    const onMoveEvent = (event: globalThis.PointerEvent) => {
      const p = pending.current;
      if (!p || event.pointerId !== p.pointerId) return;
      const dx = event.clientX - p.x;
      const dy = event.clientY - p.y;
      if (!p.armed) {
        const far = Math.hypot(dx, dy);
        // Toque que se move antes do tempo é rolagem: desiste do arraste.
        if (p.touch && far > TOUCH_SLOP) {
          window.clearTimeout(p.timer);
          pending.current = null;
          return;
        }
        if (!p.touch && far > DRAG_THRESHOLD) startDrag(event.clientX, event.clientY);
        return;
      }
      const current = dragRef.current;
      if (current)
        setDrag({
          ...current,
          x: event.clientX,
          y: event.clientY,
          target: targetAt(event.clientX, event.clientY),
        });
    };
    const finish = (event: globalThis.PointerEvent, cancelled: boolean) => {
      const p = pending.current;
      if (!p || event.pointerId !== p.pointerId) return;
      window.clearTimeout(p.timer);
      pending.current = null;
      if (!p.armed) return;
      suppressClick.current = true;
      const target = cancelled
        ? null
        : (dragRef.current?.target ?? targetAt(event.clientX, event.clientY));
      setDrag(null);
      if (target) {
        // Na mesma lista, a carta sai antes de entrar: desconta a posição dela.
        const list =
          target.where === UNRANKED ? tierlist.unranked : (tierlist.placements[target.where] ?? []);
        const from = list.findIndex((i) => i.cardId === p.item.cardId);
        move(
          p.item,
          target.where,
          from >= 0 && from < target.index ? target.index - 1 : target.index,
        );
      }
    };
    const onUp = (event: globalThis.PointerEvent) => finish(event, false);
    const onCancel = (event: globalThis.PointerEvent) => finish(event, true);
    // Arrastando com o dedo, a página não rola.
    const onTouchMove = (event: TouchEvent) => {
      if (pending.current?.armed) event.preventDefault();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !pending.current?.armed) return;
      window.clearTimeout(pending.current.timer);
      pending.current = null;
      setDrag(null);
    };
    document.addEventListener('pointermove', onMoveEvent);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointermove', onMoveEvent);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('keydown', onKey);
    };
  });

  const onPointerDown = (event: PointerEvent, item: TierItem) => {
    if (!editable || event.button !== 0) return;
    const touch = event.pointerType !== 'mouse';
    const state = {
      item,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      touch,
      armed: false,
      timer: 0,
    };
    pending.current = state;
    if (touch) state.timer = window.setTimeout(() => startDrag(state.x, state.y), TOUCH_HOLD_MS);
  };

  return (
    <div className="tier-board" ref={board} data-dragging={drag ? true : undefined}>
      {rows.map((row) => {
        const isUnranked = row.where === UNRANKED;
        const dropIndex = drag?.target?.where === row.where ? drag.target.index : null;
        const list = (
          <ul
            className="tier-row__items"
            data-drop={row.where}
            data-over={dropIndex !== null || undefined}
            aria-label={t.rowLabel(row.label, row.items.length)}
          >
            {row.items.map((item, index) => (
              <TierItemView
                key={item.cardId}
                item={item}
                name={nameOf(item)}
                imageUrl={imageOf(item)}
                where={row.where}
                whereLabel={row.label}
                tierlist={tierlist}
                editable={editable}
                dropBefore={dropIndex === index}
                dragging={drag?.cardId === item.cardId}
                onPointerDown={(event) => onPointerDown(event, item)}
                onKeyDown={(event) => onItemKey(event, item, row.where)}
                onOpen={() => {
                  if (suppressClick.current) {
                    suppressClick.current = false;
                    return true;
                  }
                  const card = cardOf(item);
                  if (card && !editable) onOpen(card, item);
                  return editable;
                }}
                onDetails={() => {
                  const card = cardOf(item);
                  if (card) onOpen(card, item);
                }}
                onMove={(to) => move(item, to, undefined, true)}
                onRemove={() => {
                  onRemove?.(item.cardId);
                  setAnnouncement(t.removed(nameOf(item)));
                }}
                labelOf={labelOf}
              />
            ))}
            {dropIndex === row.items.length && row.items.length > 0 && (
              <li className="tier-drop-end" aria-hidden="true" />
            )}
            {row.items.length === 0 && (
              <li className="tier-row__empty muted small">
                {isUnranked ? t.emptyUnranked : editable ? t.emptyTier : ''}
              </li>
            )}
          </ul>
        );
        if (isUnranked) {
          if (!editable && row.items.length === 0) return null;
          return (
            <section
              key={row.where}
              className="tier-unranked"
              data-open={drawerOpen || undefined}
              aria-label={t.unranked}
            >
              <button
                type="button"
                className="tier-unranked__toggle"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((v) => !v)}
              >
                {t.unranked} <span className="tier-row__count">{row.items.length}</span>
              </button>
              <div className="tier-unranked__body" hidden={!drawerOpen}>
                {list}
              </div>
            </section>
          );
        }
        return (
          <section key={row.where} className="tier-row" aria-label={row.label}>
            <div
              className="tier-row__label"
              style={{ background: row.color!, color: tierTextColor(row.color!) }}
              aria-hidden="true"
            >
              {row.label}
            </div>
            {list}
          </section>
        );
      })}
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
      {drag && (
        <div className="tier-drag-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <CardImage src={drag.imageUrl} alt="" loading="eager" />
        </div>
      )}
    </div>
  );
}

function TierItemView(props: {
  readonly item: TierItem;
  readonly name: string;
  readonly imageUrl: string | null;
  readonly where: Where;
  readonly whereLabel: string;
  readonly tierlist: Tierlist;
  readonly editable: boolean;
  readonly dropBefore: boolean;
  readonly dragging: boolean;
  readonly onPointerDown: (event: PointerEvent) => void;
  readonly onKeyDown: (event: ReactKeyboardEvent) => void;
  /** Devolve `true` quando o clique deve abrir o menu. */
  readonly onOpen: () => boolean;
  readonly onDetails: () => void;
  readonly onMove: (to: Where) => void;
  readonly onRemove: () => void;
  readonly labelOf: (where: Where) => string;
}) {
  const { item, name, where, tierlist, editable } = props;
  const menu = useFloatingMenu<HTMLLIElement>();
  const t = useI18n().m.tierlists;
  const destinations: Where[] = [...tierlist.tiers.map((tier) => tier.id), UNRANKED];
  return (
    <li
      ref={menu.rootRef}
      className="tier-item"
      data-card-id={item.cardId}
      data-drop-before={props.dropBefore || undefined}
      data-dragging={props.dragging || undefined}
      {...menu.rootHandlers}
    >
      <button
        ref={menu.toggleRef}
        type="button"
        className="tier-item__button"
        aria-label={
          editable ? t.itemMenu(name, props.whereLabel) : t.itemDetails(name, props.whereLabel)
        }
        aria-expanded={editable ? menu.open : undefined}
        aria-controls={editable ? menu.menuId : undefined}
        onPointerDown={props.onPointerDown}
        onKeyDown={props.onKeyDown}
        onClick={() => {
          if (props.onOpen()) menu.setOpen((v) => !v);
        }}
        onContextMenu={(event) => editable && event.preventDefault()}
        // O arraste nativo da imagem cancelaria os Pointer Events: o arraste aqui é próprio.
        onDragStart={(event) => event.preventDefault()}
      >
        <CardImage src={props.imageUrl} alt={name} />
      </button>
      {editable && (
        <div
          ref={menu.menuRef}
          id={menu.menuId}
          className="play-card-menu tier-item__menu"
          hidden={!menu.open}
          style={menu.menuStyle}
        >
          <button type="button" onClick={() => menu.act(props.onDetails)}>
            {t.details}
          </button>
          {destinations
            .filter((to) => to !== where)
            .map((to) => {
              // Atalho de teclado do destino (1–9 para os tiers, 0 para "Sem tier").
              const n = to === UNRANKED ? 0 : tierlist.tiers.findIndex((x) => x.id === to) + 1;
              return (
                <button key={to} type="button" onClick={() => menu.act(() => props.onMove(to))}>
                  {to === UNRANKED ? t.moveToUnranked : t.moveTo(props.labelOf(to))}
                  {n <= 9 && <kbd className="tier-item__key">{n}</kbd>}
                </button>
              );
            })}
          <button type="button" className="danger-text" onClick={() => menu.act(props.onRemove)}>
            {t.remove}
          </button>
        </div>
      )}
    </li>
  );
}
