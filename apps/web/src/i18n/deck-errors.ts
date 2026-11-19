import {
  DECK_NAME_MAX_LENGTH,
  DeckOperationError,
  DeckOrganizeError,
  DeckRepositoryError,
  FOLDER_MAX_LENGTH,
  MAX_TAGS,
  MAX_VERSIONS,
  NameNotAllowedError,
  TAG_MAX_LENGTH,
} from '@ga-deckbuilder/core';
import { messages } from './store';

/**
 * Mensagem, no idioma atual, para um erro de operação, organização ou
 * gravação de deck. O núcleo identifica o erro por `code`/`kind` e `reason`;
 * aqui se escolhe o texto. Erros de armazenamento (`storage`) já são criados
 * pela camada de persistência no idioma atual.
 */
export function describeDeckError(error: unknown): string {
  const t = messages().deckErrors;
  if (error instanceof NameNotAllowedError) return messages().names.notAllowed[error.field];
  if (error instanceof DeckOperationError) {
    switch (error.code) {
      case 'invalid-name':
        return error.reason === 'too-long' ? t.nameTooLong(DECK_NAME_MAX_LENGTH) : t.nameRequired;
      case 'format-change-not-allowed':
        return error.reason === 'import' ? t.pantheonImport : t.pantheonFixed;
      default:
        return t.invalidOperation;
    }
  }
  if (error instanceof DeckOrganizeError) {
    switch (error.code) {
      case 'invalid-folder':
        return t.folderTooLong(FOLDER_MAX_LENGTH);
      case 'invalid-tag':
        return t.tagTooLong(TAG_MAX_LENGTH);
      case 'too-many':
        return error.reason === 'versions'
          ? t.tooManyVersions(MAX_VERSIONS)
          : t.tooManyTags(MAX_TAGS);
      case 'not-found':
        return t.versionNotFound;
      case 'format-change-not-allowed':
        return t.versionPantheon;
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
