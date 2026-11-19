import {
  WANTLIST_NAME_MAX_LENGTH,
  addDeckToWantlist,
  addWant,
  assertNameAllowed,
  createWantlist,
  duplicateWantlist,
  renameWantlist,
  touchWantlist,
  type AddDeckToWantlistOptions,
  type CardRef,
  type Deck,
  type Wantlist,
  type WantlistId,
} from '@ga-deckbuilder/core';
import { describeWantlistError } from '../../i18n/wantlist-errors';
import { messages } from '../../i18n/store';
import { publishWantlistEvent } from '../../persistence/wantlist-events';
import { newDeckId, nowIso, wantlistRepository } from '../../services';

/**
 * Ações sobre wantlists fora do editor (lista, catálogo, editor de deck). Cada
 * ação grava no repositório e avisa as outras abas; um editor aberto da mesma
 * wantlist recarrega (ou acusa conflito, se tiver alterações pendentes).
 */

async function save(wantlist: Wantlist, expectedRevision: number | null): Promise<Wantlist> {
  const saved = await wantlistRepository.save(wantlist, expectedRevision);
  publishWantlistEvent({ type: 'saved', id: saved.id, revision: saved.revision });
  return saved;
}

export function createNewWantlist(name: string): Promise<Wantlist> {
  assertNameAllowed(name, 'wantlist');
  return save(createWantlist({ id: newDeckId(), name, now: nowIso() }), null);
}

export function renameExistingWantlist(wantlist: Wantlist, name: string): Promise<Wantlist> {
  const renamed = renameWantlist(wantlist, name);
  if (renamed === wantlist) return Promise.resolve(wantlist);
  assertNameAllowed(renamed.name, 'wantlist');
  return save(touchWantlist(renamed, nowIso()), wantlist.revision);
}

export function copyWantlistName(name: string): string {
  const suffix = messages().deckList.copySuffix;
  return name.slice(0, WANTLIST_NAME_MAX_LENGTH - suffix.length) + suffix;
}

export function duplicateExistingWantlist(wantlist: Wantlist): Promise<Wantlist> {
  const copy = duplicateWantlist(wantlist, {
    id: newDeckId(),
    name: copyWantlistName(wantlist.name),
    now: nowIso(),
  });
  return save(copy, null);
}

export async function deleteWantlist(id: WantlistId): Promise<void> {
  await wantlistRepository.delete(id);
  publishWantlistEvent({ type: 'deleted', id });
}

/** Destino de uma adição rápida: uma wantlist existente ou uma nova com este nome. */
export type WantTarget = { readonly id: WantlistId } | { readonly newName: string };

/**
 * Lê a versão atual da wantlist, aplica a mudança e grava com a revisão lida
 * (nunca sobrescreve uma alteração feita em outro lugar nesse meio-tempo).
 */
async function update(
  target: WantTarget,
  change: (wantlist: Wantlist) => Wantlist,
): Promise<Wantlist> {
  if ('newName' in target) {
    assertNameAllowed(target.newName, 'wantlist');
    const created = createWantlist({ id: newDeckId(), name: target.newName, now: nowIso() });
    return save(touchWantlist(change(created), nowIso()), null);
  }
  const record = await wantlistRepository.get(target.id);
  if (!record || record.kind !== 'wantlist') {
    throw new Error(
      record ? messages().wantlistErrors.notWritable : messages().wantlistErrors.notFound,
    );
  }
  const current = record.wantlist;
  const next = change(current);
  if (next === current) return current;
  return save(touchWantlist(next, nowIso()), current.revision);
}

/** Adiciona cópias de uma carta (numa versão, ou qualquer versão) a uma wantlist. */
export function addCardToWantlist(
  target: WantTarget,
  card: CardRef,
  quantity: number,
  note: string,
): Promise<Wantlist> {
  return update(target, (w) => addWant(w, card, quantity, note));
}

/** Leva cartas de um deck para uma wantlist (ver `addDeckToWantlist` no core). */
export async function sendDeckToWantlist(
  target: WantTarget,
  deck: Deck,
  options: AddDeckToWantlistOptions,
): Promise<{ wantlist: Wantlist; changed: number }> {
  let changed = 0;
  const wantlist = await update(target, (w) => {
    const result = addDeckToWantlist(w, deck, options);
    changed = result.changed;
    return result.wantlist;
  });
  return { wantlist, changed };
}

export { describeWantlistError };
