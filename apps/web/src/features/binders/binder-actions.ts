import {
  BINDER_NAME_MAX_LENGTH,
  addToBinder,
  assertNameAllowed,
  createBinder,
  duplicateBinder,
  mergeBinderEntries,
  renameBinder,
  touchBinder,
  type Binder,
  type BinderCardInput,
  type BinderEntry,
  type BinderId,
} from '@ga-deckbuilder/core';
import { describeBinderError } from '../../i18n/binder-errors';
import { messages } from '../../i18n/store';
import { publishBinderEvent } from '../../persistence/binder-events';
import { binderRepository, newDeckId, nowIso } from '../../services';

/**
 * Ações sobre binders fora do editor (lista, detalhe da carta, importação), no mesmo
 * modelo de `wantlist-actions.ts`: cada ação grava no repositório e avisa as outras abas;
 * um editor aberto do mesmo binder recarrega (ou acusa conflito, se tiver alterações).
 */

async function save(binder: Binder, expectedRevision: number | null): Promise<Binder> {
  const saved = await binderRepository.save(binder, expectedRevision);
  publishBinderEvent({ type: 'saved', id: saved.id, revision: saved.revision });
  return saved;
}

export function createNewBinder(name: string): Promise<Binder> {
  assertNameAllowed(name, 'binder');
  return save(createBinder({ id: newDeckId(), name, now: nowIso() }), null);
}

export function renameExistingBinder(binder: Binder, name: string): Promise<Binder> {
  const renamed = renameBinder(binder, name);
  if (renamed === binder) return Promise.resolve(binder);
  assertNameAllowed(renamed.name, 'binder');
  return save(touchBinder(renamed, nowIso()), binder.revision);
}

export function copyBinderName(name: string): string {
  const suffix = messages().deckList.copySuffix;
  return name.slice(0, BINDER_NAME_MAX_LENGTH - suffix.length) + suffix;
}

export function duplicateExistingBinder(binder: Binder): Promise<Binder> {
  const copy = duplicateBinder(binder, {
    id: newDeckId(),
    name: copyBinderName(binder.name),
    now: nowIso(),
  });
  return save(copy, null);
}

export async function deleteBinder(id: BinderId): Promise<void> {
  await binderRepository.delete(id);
  publishBinderEvent({ type: 'deleted', id });
}

/** Destino de uma adição: um binder existente ou um novo com este nome. */
export type BinderTarget = { readonly id: BinderId } | { readonly newName: string };

/**
 * Lê a versão atual do binder, aplica a mudança e grava com a revisão lida (nunca
 * sobrescreve uma alteração feita em outro lugar nesse meio-tempo).
 */
async function update(target: BinderTarget, change: (binder: Binder) => Binder): Promise<Binder> {
  if ('newName' in target) {
    assertNameAllowed(target.newName, 'binder');
    const created = createBinder({ id: newDeckId(), name: target.newName, now: nowIso() });
    return save(touchBinder(change(created), nowIso()), null);
  }
  const record = await binderRepository.get(target.id);
  if (!record || record.kind !== 'binder') {
    throw new Error(
      record ? messages().binderErrors.notWritable : messages().binderErrors.notFound,
    );
  }
  const current = record.binder;
  const next = change(current);
  if (next === current) return current;
  return save(touchBinder(next, nowIso()), current.revision);
}

/** Adiciona cópias de uma carta (edição, acabamento e condição) a um binder. */
export function addCardToBinder(
  target: BinderTarget,
  card: BinderCardInput,
  quantity: number,
  note: string,
): Promise<Binder> {
  return update(target, (b) => addToBinder(b, card, quantity, note));
}

/** Junta entradas (importação) num binder, somando quantidades das chaves repetidas. */
export function addEntriesToBinder(
  target: BinderTarget,
  entries: readonly BinderEntry[],
): Promise<Binder> {
  return update(target, (b) => mergeBinderEntries(b, entries));
}

export { describeBinderError };
