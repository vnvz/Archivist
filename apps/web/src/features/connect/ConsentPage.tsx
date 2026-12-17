import { useEffect, useState } from 'react';
import { accountClient, signIn, useAccount } from '../../account/account';
import { PROVIDERS } from '../../account/config';
import { useI18n } from '../../i18n/store';
import {
  clearConsentRequest,
  isTrustedRedirect,
  pendingConsentRequest,
  redirectHost,
} from './consent-request';

/**
 * Tela de consentimento (`#/connect`; `docs/MCP.md` §3): a pessoa permite ou recusa que um app
 * (o Claude) leia os dados da conta. Detalhes, aprovação e recusa vão direto ao servidor de
 * login com a sessão do site; a resposta leva a pessoa de volta ao app.
 */

type Details = {
  readonly appName: string;
  readonly redirectUri: string;
};

type Phase =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly details: Details }
  | { readonly kind: 'leaving' }
  | { readonly kind: 'error'; readonly reason: 'expired' | 'failed' };

export function ConsentPage() {
  const { m } = useI18n();
  const t = m.connect;
  const account = useAccount();
  const [requestId] = useState(pendingConsentRequest);

  let body: React.ReactNode;
  if (account.status === 'disabled') body = <p className="alert">{t.unavailable}</p>;
  else if (!requestId) body = <p className="alert">{t.noRequest}</p>;
  else if (account.status === 'loading') {
    body = (
      <p className="muted" role="status">
        {m.common.loading}
      </p>
    );
  } else if (account.status === 'signed-out') body = <SignInToConnect />;
  else body = <ConsentRequest id={requestId} />;

  return (
    <section className="connect" aria-labelledby="connect-title">
      <div className="page-header">
        <h2 id="connect-title">{t.title}</h2>
      </div>
      {body}
    </section>
  );
}

function SignInToConnect() {
  const { m } = useI18n();
  const account = useAccount();
  const [busy, setBusy] = useState(false);
  return (
    <div className="connect__card">
      <p>{m.connect.signIn}</p>
      <div className="connect__actions">
        {PROVIDERS.map((provider) => (
          <button
            key={provider}
            type="button"
            className="button button--secondary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void signIn(provider).finally(() => setBusy(false));
            }}
          >
            {m.account.continueWith(m.account.providers[provider] ?? provider)}
          </button>
        ))}
      </div>
      {account.signInError && (
        <p className="alert alert--error" role="alert">
          {account.signInError === 'cancelled' ? m.account.signInCancelled : m.account.signInFailed}
        </p>
      )}
    </div>
  );
}

function ConsentRequest({ id }: { readonly id: string }) {
  const { m } = useI18n();
  const t = m.connect;
  const account = useAccount();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    accountClient()
      .then((client) => client.auth.oauth.getAuthorizationDetails(id))
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data) {
          setPhase({ kind: 'error', reason: 'expired' });
          return;
        }
        if (!('authorization_id' in data)) {
          // Já permitido antes: o servidor de login devolve direto o retorno para o app.
          clearConsentRequest();
          setPhase({ kind: 'leaving' });
          window.location.assign(data.redirect_url);
          return;
        }
        setPhase({
          kind: 'ready',
          details: { appName: data.client.name || t.unnamedApp, redirectUri: data.redirect_uri },
        });
      })
      .catch(() => {
        if (alive) setPhase({ kind: 'error', reason: 'failed' });
      });
    return () => {
      alive = false;
    };
  }, [id, t.unnamedApp]);

  const answer = async (allow: boolean) => {
    setBusy(true);
    try {
      const client = await accountClient();
      const { data, error } = allow
        ? await client.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
        : await client.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
      if (error || !data) throw error ?? new Error('No redirect');
      clearConsentRequest();
      setPhase({ kind: 'leaving' });
      window.location.assign(data.redirect_url);
    } catch {
      setBusy(false);
      setPhase({ kind: 'error', reason: 'failed' });
    }
  };

  if (phase.kind === 'loading') {
    return (
      <p className="muted" role="status">
        {m.common.loading}
      </p>
    );
  }
  if (phase.kind === 'leaving') {
    return (
      <p className="muted" role="status">
        {t.leaving}
      </p>
    );
  }
  if (phase.kind === 'error') {
    return (
      <p className="alert alert--error" role="alert">
        {phase.reason === 'expired' ? t.expired : t.failed}
      </p>
    );
  }

  const { appName, redirectUri } = phase.details;
  const trusted = isTrustedRedirect(redirectUri);
  return (
    <div className="connect__card">
      <p className="connect__lead">{t.lead(appName)}</p>
      <p className="muted small">{t.account(account.user?.name || account.user?.email || '')}</p>
      <p>{t.canTitle(appName)}</p>
      <ul className="connect__list">
        {t.can.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p>{t.cannot}</p>
      <p className="muted small">{t.returnTo(redirectHost(redirectUri))}</p>
      {!trusted && (
        <p className="alert alert--error" role="alert">
          {t.untrusted}
        </p>
      )}
      <div className="connect__actions">
        {trusted && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void answer(true)}
          >
            {t.allow}
          </button>
        )}
        <button
          type="button"
          className="button button--secondary"
          disabled={busy}
          onClick={() => void answer(false)}
        >
          {t.deny}
        </button>
      </div>
    </div>
  );
}
