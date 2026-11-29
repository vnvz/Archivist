import { routePattern } from '../features/feedback/feedback-context';
import { parseRoute } from '../routing';
import { isUsagePage, track } from '../usage/usage';
import { appRelease } from '../version';

/**
 * Relatórios de erro de produção (sem dados pessoais; ver a política de privacidade): erros
 * não tratados do código do site vão para `POST /api/client-error`, que só os escreve no log
 * da Vercel. No máximo `MAX_REPORTS` por visita, sem repetir o mesmo erro; erros de fora do
 * site (extensões do navegador) e avisos inofensivos ficam de fora. Só no build de produção.
 */

export const MAX_REPORTS = 5;
const ENDPOINT = '/api/client-error';

/** Avisos do navegador que não indicam defeito do site. */
const IGNORED = [/ResizeObserver loop/i, /^Script error\.?$/i];

export interface ErrorEventLike {
  readonly kind: 'error' | 'unhandledrejection';
  readonly message: string;
  /** Arquivo do erro (`event.filename`); vazio em promessas rejeitadas. */
  readonly filename: string;
  readonly line?: number;
  readonly column?: number;
}

/**
 * Corpo do relatório, ou `null` se não deve ser enviado (fora do site, aviso ignorado).
 * Pura, para ser testada sem navegador.
 */
export function buildReport(
  event: ErrorEventLike,
  context: {
    readonly origin: string;
    readonly hash: string;
    readonly locale: string;
    readonly userAgent: string;
  },
): Record<string, string> | null {
  const message = event.message.trim();
  if (!message || IGNORED.some((pattern) => pattern.test(message))) return null;
  // Erro com arquivo de outra origem (extensão, script injetado): não é do site.
  if (event.filename && !event.filename.startsWith(context.origin)) return null;
  const position = event.line ? `:${event.line}${event.column ? `:${event.column}` : ''}` : '';
  return {
    kind: event.kind,
    message: message.slice(0, 300),
    source: event.filename ? `${event.filename}${position}` : '',
    route: routePattern(parseRoute(context.hash)),
    version: appRelease(),
    locale: context.locale,
    userAgent: context.userAgent,
  };
}

/** Liga os relatórios (chamado uma vez em `main.tsx`, só em produção). */
export function installErrorReporting(): void {
  const sent = new Set<string>();
  const send = (event: ErrorEventLike) => {
    if (sent.size >= MAX_REPORTS) return;
    const report = buildReport(event, {
      origin: location.origin,
      hash: location.hash,
      locale: document.documentElement.lang,
      userAgent: navigator.userAgent,
    });
    if (!report) return;
    const key = `${report.message}|${report.source}`;
    if (sent.has(key)) return;
    sent.add(key);
    // Conta por tela no painel de administração (sem a mensagem do erro).
    const screen = parseRoute(location.hash).name;
    track('client_error', isUsagePage(screen) ? screen : 'other');
    const body = JSON.stringify(report);
    try {
      // `sendBeacon` não atrasa a página nem a saída dela.
      if (!navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'application/json' }))) {
        void fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
          keepalive: true,
        }).catch(() => undefined);
      }
    } catch {
      // Relatar erro nunca pode causar outro.
    }
  };
  window.addEventListener('error', (event) => {
    send({
      kind: 'error',
      message: event.message || String(event.error ?? ''),
      filename: event.filename ?? '',
      line: event.lineno,
      column: event.colno,
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason: unknown = event.reason;
    const message =
      reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason ?? '');
    send({ kind: 'unhandledrejection', message, filename: '' });
  });
}
