import { describe, expect, it } from 'bun:test';
import {
  FEEDBACK_CONTEXT_LIMITS,
  FEEDBACK_DECK_CODE_MAX_LENGTH,
  FEEDBACK_EMAIL_MAX_LENGTH,
  FEEDBACK_MESSAGE_MAX_LENGTH,
  sanitizeFeedbackText,
  validateFeedback,
  type FeedbackValidation,
} from './feedback';

const valid = { kind: 'bug', message: 'The export button does nothing on Safari.' };

function errorsOf(result: FeedbackValidation) {
  return result.status === 'invalid' ? result.errors : [];
}

describe('validateFeedback', () => {
  it('aceita o mínimo (tipo e descrição) e normaliza os opcionais para null', () => {
    expect(validateFeedback(valid)).toEqual({
      status: 'valid',
      report: { kind: 'bug', message: valid.message, email: null, context: null, deckCode: null },
    });
  });

  it('aceita todos os campos e todos os tipos', () => {
    for (const kind of ['bug', 'suggestion', 'other', 'security']) {
      const result = validateFeedback({
        kind,
        message: '  Linha 1\r\nLinha 2  ',
        email: '  pessoa@exemplo.com.br ',
        context: {
          appVersion: 'abc1234',
          route: '#/decks/:id',
          locale: 'pt-BR',
          viewport: '390×844',
        },
        deckCode: 'GADB1;STANDARD;Silvie;',
      });
      expect(result).toEqual({
        status: 'valid',
        report: {
          kind: kind as 'bug',
          message: 'Linha 1\nLinha 2',
          email: 'pessoa@exemplo.com.br',
          context: {
            appVersion: 'abc1234',
            route: '#/decks/:id',
            locale: 'pt-BR',
            viewport: '390×844',
          },
          deckCode: 'GADB1;STANDARD;Silvie;',
        },
      });
    }
  });

  it('descrição vazia, curta demais ou grande demais', () => {
    expect(errorsOf(validateFeedback({ kind: 'bug' }))).toEqual([
      { field: 'message', code: 'required' },
    ]);
    expect(errorsOf(validateFeedback({ kind: 'bug', message: '   \n ' }))).toEqual([
      { field: 'message', code: 'required' },
    ]);
    expect(errorsOf(validateFeedback({ kind: 'bug', message: 'curto' }))).toEqual([
      { field: 'message', code: 'too-short' },
    ]);
    const big = 'a'.repeat(FEEDBACK_MESSAGE_MAX_LENGTH + 1);
    expect(errorsOf(validateFeedback({ kind: 'bug', message: big }))).toEqual([
      { field: 'message', code: 'too-long' },
    ]);
    // O limite conta caracteres, não unidades UTF-16 (emoji = 1).
    const emojis = '🃏'.repeat(FEEDBACK_MESSAGE_MAX_LENGTH);
    expect(validateFeedback({ kind: 'bug', message: emojis }).status).toBe('valid');
  });

  it('tipo ausente ou desconhecido', () => {
    expect(errorsOf(validateFeedback({ message: valid.message }))).toEqual([
      { field: 'kind', code: 'invalid' },
    ]);
    expect(errorsOf(validateFeedback({ ...valid, kind: 'spam' }))).toEqual([
      { field: 'kind', code: 'invalid' },
    ]);
  });

  it('e-mail inválido ou longo demais; vazio = sem e-mail', () => {
    for (const email of ['sem-arroba', 'a@b', 'a b@c.com', 'a@@b.com', '@b.com', 42]) {
      expect(errorsOf(validateFeedback({ ...valid, email }))).toEqual([
        { field: 'email', code: 'invalid' },
      ]);
    }
    const long = `${'a'.repeat(FEEDBACK_EMAIL_MAX_LENGTH)}@b.com`;
    expect(errorsOf(validateFeedback({ ...valid, email: long }))).toEqual([
      { field: 'email', code: 'too-long' },
    ]);
    const empty = validateFeedback({ ...valid, email: '   ' });
    expect(empty.status === 'valid' && empty.report.email).toBeNull();
  });

  it('campo-armadilha preenchido = spam, mesmo com o resto válido', () => {
    expect(validateFeedback({ ...valid, website: 'http://spam.example' })).toEqual({
      status: 'spam',
    });
    expect(validateFeedback({ ...valid, website: 1 })).toEqual({ status: 'spam' });
    expect(validateFeedback({ ...valid, website: '' }).status).toBe('valid');
  });

  it('contexto: corta campos longos, ignora chaves extras, recusa tipos errados', () => {
    const result = validateFeedback({
      ...valid,
      context: { userAgent: 'x'.repeat(1000), cookie: 'segredo', locale: '' },
    });
    expect(result.status === 'valid' && result.report.context).toEqual({
      userAgent: 'x'.repeat(FEEDBACK_CONTEXT_LIMITS.userAgent),
    });
    expect(errorsOf(validateFeedback({ ...valid, context: 'texto' }))).toEqual([
      { field: 'context', code: 'invalid' },
    ]);
    expect(errorsOf(validateFeedback({ ...valid, context: { route: 7 } }))).toEqual([
      { field: 'context', code: 'invalid' },
    ]);
  });

  it('código do deck longo demais ou de tipo errado', () => {
    const long = 'G'.repeat(FEEDBACK_DECK_CODE_MAX_LENGTH + 1);
    expect(errorsOf(validateFeedback({ ...valid, deckCode: long }))).toEqual([
      { field: 'deckCode', code: 'too-long' },
    ]);
    expect(errorsOf(validateFeedback({ ...valid, deckCode: [] }))).toEqual([
      { field: 'deckCode', code: 'invalid' },
    ]);
  });

  it('corpo que não é objeto', () => {
    for (const body of [null, 'texto', [valid], 3]) {
      expect(errorsOf(validateFeedback(body))).toEqual([{ field: 'body', code: 'invalid' }]);
    }
  });

  it('não deixa passar campos fora do esquema', () => {
    const result = validateFeedback({ ...valid, userId: 'u1', html: '<b>x</b>' });
    expect(result.status === 'valid' && Object.keys(result.report).sort()).toEqual([
      'context',
      'deckCode',
      'email',
      'kind',
      'message',
    ]);
  });
});

describe('sanitizeFeedbackText', () => {
  it('remove controles e invisíveis, mantém quebras de linha e tabulação', () => {
    expect(sanitizeFeedbackText('a\u0000b​c‮d\te\r\nf\u0007')).toBe('abcd\te\nf');
  });

  it('normaliza para NFC', () => {
    expect(sanitizeFeedbackText('é')).toBe('é');
  });
});
