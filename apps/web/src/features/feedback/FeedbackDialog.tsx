import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  encodeDeckCode,
  FEEDBACK_HONEYPOT_FIELD,
  FEEDBACK_KINDS,
  FEEDBACK_MESSAGE_MAX_LENGTH,
  FEEDBACK_MESSAGE_MIN_LENGTH,
  validateFeedback,
  type FeedbackContextField,
  type FeedbackFieldError,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import type { Route } from '../../routing';
import { deckRepository, serverUrl } from '../../services';
import { Modal } from '../../ui/Modal';
import { sendFeedback, type FeedbackSendResult } from './feedback-client';
import { collectFeedbackContext } from './feedback-context';
import {
  closeFeedback,
  resetFeedbackDraft,
  updateFeedbackDraft,
  useFeedbackState,
} from './feedback-store';

type Phase =
  | { readonly kind: 'editing' }
  | { readonly kind: 'sending' }
  | { readonly kind: 'sent' }
  | { readonly kind: 'failed'; readonly result: Exclude<FeedbackSendResult, { status: 'sent' }> };

/**
 * Formulário de contato (docs/ARCHITECTURE.md §5.11): um só diálogo no app,
 * aberto pelo rodapé, pelas telas de erro e por `#/feedback`. O `<dialog>`
 * nativo prende o foco, fecha com Esc e devolve o foco a quem abriu.
 */
export function FeedbackDialog({ route }: { readonly route: Route }) {
  const { open } = useFeedbackState();
  const { m } = useI18n();
  return (
    <Modal open={open} title={m.feedback.title} onClose={closeFeedback} className="modal--wide">
      <FeedbackForm route={route} />
    </Modal>
  );
}

/** Código do deck aberto no editor, para o anexo opcional (`null` fora do editor). */
function useOpenDeckCode(route: Route): string | null {
  const [code, setCode] = useState<string | null>(null);
  const deckId = route.name === 'deck' ? route.id : null;
  useEffect(() => {
    setCode(null);
    if (!deckId) return;
    let alive = true;
    deckRepository
      .get(deckId)
      .then((record) => {
        if (alive && record?.kind === 'deck') setCode(encodeDeckCode(record.deck));
      })
      .catch(() => undefined); // sem anexo: a opção simplesmente não aparece
    return () => {
      alive = false;
    };
  }, [deckId]);
  return code;
}

function FeedbackForm({ route }: { readonly route: Route }) {
  const { draft } = useFeedbackState();
  const { m, locale, number } = useI18n();
  const t = m.feedback;
  const [phase, setPhase] = useState<Phase>({ kind: 'editing' });
  const [errors, setErrors] = useState<readonly FeedbackFieldError[]>([]);
  const [trap, setTrap] = useState('');
  const deckCode = useOpenDeckCode(route);
  const context = collectFeedbackContext(route, locale);

  const ids = { message: useId(), email: useId(), counter: useId(), emailHint: useId() };
  const messageError = useId();
  const emailError = useId();
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const sentRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (phase.kind === 'sent') sentRef.current?.focus();
  }, [phase.kind]);

  const errorOf = (field: 'message' | 'email') => errors.find((e) => e.field === field) ?? null;
  const messageText = (() => {
    const error = errorOf('message');
    if (!error) return null;
    if (error.code === 'too-short')
      return t.errors.message['too-short'](FEEDBACK_MESSAGE_MIN_LENGTH);
    if (error.code === 'too-long') return t.errors.message['too-long'](FEEDBACK_MESSAGE_MAX_LENGTH);
    return t.errors.message[error.code];
  })();
  const emailText = (() => {
    const error = errorOf('email');
    if (!error) return null;
    return error.code === 'too-long' ? t.errors.email['too-long'] : t.errors.email.invalid;
  })();
  const otherError = errors.some((e) => e.field !== 'message' && e.field !== 'email');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (phase.kind === 'sending') return;
    const payload = {
      kind: draft.kind,
      message: draft.message,
      email: draft.email.trim() || null,
      context: draft.includeContext ? context : null,
      deckCode: draft.includeDeck && deckCode ? deckCode : null,
      [FEEDBACK_HONEYPOT_FIELD]: trap,
    };
    // Mesma validação do servidor, para avisar antes de enviar.
    const local = validateFeedback(payload);
    if (local.status === 'invalid') {
      setErrors(local.errors);
      setPhase({ kind: 'editing' });
      focusFirstError(local.errors);
      return;
    }
    setErrors([]);
    setPhase({ kind: 'sending' });
    const result = await sendFeedback({ ...payload, website: trap }, serverUrl);
    if (result.status === 'sent') {
      resetFeedbackDraft();
      setTrap('');
      setPhase({ kind: 'sent' });
      return;
    }
    if (result.status === 'invalid') {
      setErrors(result.errors);
      focusFirstError(result.errors);
    }
    setPhase({ kind: 'failed', result });
  };

  const focusFirstError = (list: readonly FeedbackFieldError[]) => {
    const first = list[0]?.field;
    if (first === 'message') messageRef.current?.focus();
    else if (first === 'email') emailRef.current?.focus();
    else statusRef.current?.focus();
  };

  if (phase.kind === 'sent') {
    return (
      <div className="feedback-sent" ref={sentRef} tabIndex={-1} role="status">
        <p className="feedback-sent__title">{t.sentTitle}</p>
        <p className="muted">{t.sentText}</p>
        <div className="form-actions">
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setPhase({ kind: 'editing' })}
          >
            {t.sendAnother}
          </button>
          <button type="button" className="button" onClick={closeFeedback}>
            {m.common.close}
          </button>
        </div>
      </div>
    );
  }

  const failure = phase.kind === 'failed' ? phase.result : null;
  const failureText =
    failure?.status === 'rate-limited'
      ? t.errors.rateLimited
      : failure?.status === 'network'
        ? t.errors.network
        : failure?.status === 'unavailable'
          ? t.errors.unavailable
          : otherError
            ? t.errors.other
            : null;
  const sending = phase.kind === 'sending';
  const length = [...draft.message].length;

  return (
    <form className="form feedback-form" onSubmit={(e) => void submit(e)} noValidate>
      <p className="muted small">{t.intro}</p>

      <fieldset className="radio-group">
        <legend className="field__label">{t.kindLabel}</legend>
        {FEEDBACK_KINDS.map((kind) => (
          <label key={kind} className="checkbox">
            <input
              type="radio"
              name="feedback-kind"
              value={kind}
              checked={draft.kind === kind}
              onChange={() => updateFeedbackDraft({ kind })}
            />
            {t.kinds[kind]}
          </label>
        ))}
      </fieldset>
      {draft.kind === 'security' && <p className="alert small">{t.securityNote}</p>}

      <div className="field">
        <label className="field__label" htmlFor={ids.message}>
          {t.messageLabel}
        </label>
        <textarea
          id={ids.message}
          ref={messageRef}
          rows={6}
          required
          maxLength={FEEDBACK_MESSAGE_MAX_LENGTH * 2}
          value={draft.message}
          placeholder={t.messagePlaceholder}
          aria-invalid={messageText ? true : undefined}
          aria-describedby={[ids.counter, messageText ? messageError : null]
            .filter(Boolean)
            .join(' ')}
          onChange={(e) => updateFeedbackDraft({ message: e.target.value })}
        />
        <span
          id={ids.counter}
          className={`muted small feedback-form__counter${length > FEEDBACK_MESSAGE_MAX_LENGTH ? ' feedback-form__counter--over' : ''}`}
        >
          {t.counter(number(length), number(FEEDBACK_MESSAGE_MAX_LENGTH))}
        </span>
        {messageText && (
          <span id={messageError} className="field__error small">
            {messageText}
          </span>
        )}
      </div>

      <div className="field">
        <label className="field__label" htmlFor={ids.email}>
          {t.emailLabel}
        </label>
        <input
          id={ids.email}
          ref={emailRef}
          type="email"
          autoComplete="email"
          inputMode="email"
          value={draft.email}
          aria-invalid={emailText ? true : undefined}
          aria-describedby={[ids.emailHint, emailText ? emailError : null]
            .filter(Boolean)
            .join(' ')}
          onChange={(e) => updateFeedbackDraft({ email: e.target.value })}
        />
        <span id={ids.emailHint} className="muted small">
          {t.emailHint}
        </span>
        {emailText && (
          <span id={emailError} className="field__error small">
            {emailText}
          </span>
        )}
      </div>

      <div className="feedback-form__context">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.includeContext}
            onChange={(e) => updateFeedbackDraft({ includeContext: e.target.checked })}
          />
          {t.contextLabel}
        </label>
        <details>
          <summary className="small">{t.contextShow}</summary>
          <dl className="feedback-form__context-list small">
            {(Object.keys(context) as FeedbackContextField[]).map((key) => (
              <div key={key}>
                <dt>{t.contextFields[key]}</dt>
                <dd>{context[key]}</dd>
              </div>
            ))}
          </dl>
        </details>
        {deckCode && (
          <label className="checkbox feedback-form__deck">
            <input
              type="checkbox"
              checked={draft.includeDeck}
              onChange={(e) => updateFeedbackDraft({ includeDeck: e.target.checked })}
            />
            {t.deckLabel}
          </label>
        )}
      </div>

      {/* Armadilha para robôs: fora da tela, fora da ordem de tabulação e escondida de leitores de tela. */}
      <div className="feedback-form__trap" aria-hidden="true">
        <label>
          {t.trapLabel}
          <input
            type="text"
            name={FEEDBACK_HONEYPOT_FIELD}
            tabIndex={-1}
            autoComplete="off"
            value={trap}
            onChange={(e) => setTrap(e.target.value)}
          />
        </label>
      </div>

      <p className="muted small">{t.privacy}</p>

      <p
        ref={statusRef}
        tabIndex={-1}
        className={failureText ? 'alert alert--error' : 'visually-hidden'}
        role={failureText ? 'alert' : 'status'}
      >
        {failureText ?? (sending ? t.sending : '')}
      </p>

      <div className="form-actions">
        <button type="button" className="button button--secondary" onClick={closeFeedback}>
          {m.common.cancel}
        </button>
        <button type="submit" className="button" disabled={sending} aria-busy={sending}>
          {sending ? t.sending : failure ? m.common.retry : t.send}
        </button>
      </div>
    </form>
  );
}
