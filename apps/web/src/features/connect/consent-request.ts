/**
 * Pedido de conexão de um app (o conector do Claude; `docs/MCP.md` §3). O servidor de login
 * manda a pessoa para `/oauth/consent?authorization_id=…`; o app guarda o código e troca o
 * endereço por `#/connect`, a tela de consentimento (o roteamento do app é por hash). O código
 * fica na sessão da aba para sobreviver à ida e volta do login com Google ou Discord.
 */

export const CONSENT_PATH = '/oauth/consent';
const STORAGE_KEY = 'archivist-connect-request';
/** Formato do código do pedido (um UUID no servidor de login; aceita um pouco mais). */
const ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

let memory: string | null = null;

/** Chamado antes de montar o app: adota o pedido que chegou em `/oauth/consent`. */
export function adoptConsentRequest(
  location: Pick<Location, 'pathname' | 'search'> = window.location,
  history: Pick<History, 'replaceState'> = window.history,
): void {
  if (location.pathname !== CONSENT_PATH) return;
  const id = new URLSearchParams(location.search).get('authorization_id');
  if (id && ID_PATTERN.test(id)) {
    memory = id;
    try {
      sessionStorage.setItem(STORAGE_KEY, id);
    } catch {
      // Sem sessionStorage: vale só até recarregar a página.
    }
  }
  history.replaceState(null, '', '/#/connect');
}

/** Pedido pendente, ou `null` se a tela foi aberta sem um. */
export function pendingConsentRequest(): string | null {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored && ID_PATTERN.test(stored)) return stored;
  } catch {
    // Sem sessionStorage.
  }
  return memory;
}

/** Esquece o pedido depois de responder (permitir ou recusar). */
export function clearConsentRequest(): void {
  memory = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Sem sessionStorage.
  }
}

/**
 * Para onde o app conectado receberá a resposta. Só aceitamos os endereços do Claude (web e
 * apps) e os do próprio computador (Claude Code e apps locais recebem o retorno em
 * `http://localhost:<porta>`): qualquer outro pode ser alguém tentando ler a conta de outra
 * pessoa com um link de conexão falso.
 */
export function isTrustedRedirect(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol === 'https:')
    return url.hostname === 'claude.ai' || url.hostname === 'claude.com';
  if (url.protocol === 'http:') {
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  }
  return false;
}

/** Endereço do retorno para mostrar à pessoa (só o host, sem caminho). */
export function redirectHost(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}
