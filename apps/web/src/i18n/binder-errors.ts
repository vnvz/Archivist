import {
  BINDER_ENTRIES_MAX,
  DeckRepositoryError,
  NameNotAllowedError,
  BINDER_NOTE_MAX_LENGTH,
  BINDER_QUANTITY_MAX,
  BINDER_NAME_MAX_LENGTH,
  BinderOperationError,
} from '@ga-deckbuilder/core';
import { formattersFor, getLocale, messages } from './store';

/**
 * Mensagem, no idioma atual, para um erro de operação ou gravação de binder.
 * Erros de armazenamento (`storage`) já vêm no idioma atual da persistência.
 */
export function describeBinderError(error: unknown): string {
  const t = messages().binderErrors;
  if (error instanceof NameNotAllowedError) return messages().names.notAllowed[error.field];
  if (error instanceof BinderOperationError) {
    switch (error.code) {
      case 'invalid-name':
        return error.reason === 'too-long' ? t.nameTooLong(BINDER_NAME_MAX_LENGTH) : t.nameRequired;
      case 'invalid-note':
        return t.noteTooLong(BINDER_NOTE_MAX_LENGTH);
      case 'invalid-quantity':
        return t.invalidQuantity(BINDER_QUANTITY_MAX);
      case 'binder-full':
        return t.full(formattersFor(getLocale()).number.format(BINDER_ENTRIES_MAX));
    }
  }
  if (error instanceof DeckRepositoryError) {
    switch (error.kind) {
      case 'conflict':
        return error.reason === 'deleted' ? t.deletedElsewhere : t.changedElsewhere;
      case 'not-writable':
        return t.notWritable;
      case 'not-found':
        return t.notFound;
      case 'storage':
        return error.message;
    }
  }
  if (error instanceof Error) return error.message;
  return messages().common.unexpectedError;
}
