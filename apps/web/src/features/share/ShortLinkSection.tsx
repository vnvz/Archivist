import { useEffect, useState } from 'react';
import { embedSnippets, encodeDeckCode, shareSummary, type Deck } from '@ga-deckbuilder/core';
import { accountClient, signIn, useAccount } from '../../account/account';
import { PROVIDERS } from '../../account/config';
import {
  SharedLinkError,
  previewImageUrl,
  previewJpeg,
  sharedLinks,
  shortLinkUrl,
  type SharedLinkRow,
} from '../../account/shared-links';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { Modal } from '../../ui/Modal';
import { renderDeckImage, type DeckImageInput } from '../export/deck-image';
import { CopyButton } from '../export/export-ui';

type EmbedTab = 'html' | 'markdown' | 'bbcode';

/**
 * "Link com prévia" (spec 03): link curto `/s/<id>` cuja prévia nos apps de
 * mensagem mostra o nome do deck, um resumo e a imagem da decklist. Só com
 * conta. Guarda uma foto do deck; "Atualizar" reenvia, "Revogar" apaga.
 */
export function ShortLinkSection({
  deck,
  formatLabel,
  previewInput,
}: {
  readonly deck: Deck;
  readonly formatLabel: string;
  /** Conteúdo da imagem da prévia (montado pela exportação, com as zonas oficiais). */
  readonly previewInput: () => DeckImageInput;
}) {
  const account = useAccount();
  const { data } = useCatalogContext();
  const { m, locale } = useI18n();
  const t = m.shortLinks;
  const [link, setLink] = useState<SharedLinkRow | null | 'loading'>('loading');
  const [busy, setBusy] = useState<'create' | 'update' | 'revoke' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [embedTab, setEmbedTab] = useState<EmbedTab>('markdown');
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const userId = account.user?.id ?? null;

  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLink('loading');
    accountClient()
      .then((client) => sharedLinks(client, userId).forRecord(deck.id))
      .then((row) => active && setLink(row))
      .catch((e: unknown) => {
        if (!active) return;
        setLink(null);
        setError(describe(e));
      });
    return () => {
      active = false;
    };
    // Só ao abrir e ao trocar de deck ou de conta: o resto vem das próprias ações.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, deck.id]);

  if (account.status === 'disabled') return null;

  function describe(e: unknown): string {
    if (e instanceof SharedLinkError) return t.errors[e.reason];
    return t.errors.server;
  }

  /** Foto atual do deck: código, textos e a imagem 1200×630. */
  const content = async () => {
    const input = previewInput();
    const canvas = document.createElement('canvas');
    const fonts = {
      body: getComputedStyle(document.body).fontFamily,
      display: getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim(),
    };
    await document.fonts.ready;
    await renderDeckImage(canvas, input, 'link', fonts, 'dark', 1);
    const summary = shareSummary(deck, (id) => data?.byId.get(id), formatLabel);
    return {
      recordId: deck.id,
      code: encodeDeckCode(deck),
      title: summary.title,
      description: summary.description,
      image: await previewJpeg(canvas),
    };
  };

  const run = async (
    kind: 'create' | 'update',
    action: (ops: ReturnType<typeof sharedLinks>) => Promise<SharedLinkRow>,
  ) => {
    if (!userId) return;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      const ops = sharedLinks(await accountClient(), userId);
      setLink(await action(ops));
      setNotice(kind === 'create' ? t.created : t.updated);
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (row: SharedLinkRow) => {
    if (!userId) return;
    setConfirmRevoke(false);
    setBusy('revoke');
    setError(null);
    try {
      const imageRemoved = await sharedLinks(await accountClient(), userId).revoke(row);
      setLink(null);
      setNotice(imageRemoved ? t.revoked : t.revokedImageLeft);
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(null);
    }
  };

  const ready = link !== 'loading' && link !== null ? link : null;
  const url = ready ? shortLinkUrl(ready.id) : null;
  const image = ready ? previewImageUrl(ready) : null;
  const snippets =
    url && image ? embedSnippets({ title: ready!.title, imageUrl: image, url }) : null;
  const canShare = typeof navigator.share === 'function';

  return (
    <section className="short-link" aria-labelledby="short-link-title">
      <hr className="export-divider" />
      <h3 id="short-link-title" className="short-link__title">
        {t.title}
      </h3>
      <p className="muted small">{t.intro}</p>
      {account.status !== 'signed-in' ? (
        <div className="short-link__signin">
          <p className="small">{t.signInFirst}</p>
          <div className="export-actions">
            {PROVIDERS.map((provider) => (
              <button
                key={provider}
                type="button"
                className="button button--secondary"
                onClick={() => void signIn(provider)}
              >
                {m.account.continueWith(m.account.providers[provider] ?? provider)}
              </button>
            ))}
          </div>
        </div>
      ) : link === 'loading' ? (
        <p className="muted small" role="status">
          {t.loading}
        </p>
      ) : ready && url ? (
        <>
          <label className="field">
            <span className="field__label">{t.linkLabel}</span>
            <input className="short-link__url" readOnly value={url} />
          </label>
          <p className="muted small">
            {t.snapshotNote(new Date(ready.updatedAt).toLocaleString(locale))}
          </p>
          <div className="export-actions">
            <CopyButton text={url} label={m.exporter.copyLink} />
            {canShare && (
              <button
                type="button"
                className="button button--secondary"
                onClick={() => navigator.share({ title: ready.title, url }).catch(() => undefined)}
              >
                {m.exporter.shareLink}
              </button>
            )}
            <button
              type="button"
              className="button button--secondary"
              disabled={busy !== null || !online}
              onClick={() =>
                void run('update', async (ops) => ops.update(ready.id, await content()))
              }
            >
              {busy === 'update' ? t.updating : t.update}
            </button>
            <button
              type="button"
              className="button button--ghost button--danger-text"
              disabled={busy !== null || !online}
              onClick={() => setConfirmRevoke(true)}
            >
              {t.revoke}
            </button>
          </div>
          {snippets && (
            <div className="short-link__embed">
              <span className="field__label">{t.embedTitle}</span>
              <div className="segmented" role="tablist" aria-label={t.embedTitle}>
                {(['html', 'markdown', 'bbcode'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={embedTab === tab}
                    className="segmented__item"
                    onClick={() => setEmbedTab(tab)}
                  >
                    {t.embedTabs[tab]}
                  </button>
                ))}
              </div>
              <textarea
                className="export-text short-link__snippet"
                readOnly
                rows={3}
                value={snippets[embedTab]}
                aria-label={t.embedCode(t.embedTabs[embedTab])}
              />
              <CopyButton text={snippets[embedTab]} label={t.copyEmbed} secondary />
            </div>
          )}
        </>
      ) : (
        <div className="export-actions">
          <button
            type="button"
            className="button"
            disabled={busy !== null || !online || !data}
            onClick={() => void run('create', async (ops) => ops.create(await content()))}
          >
            {busy === 'create' ? t.creating : t.create}
          </button>
        </div>
      )}
      {account.status === 'signed-in' && !online && <p className="muted small">{t.offline}</p>}
      {notice && (
        <p className="muted small" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      <Modal open={confirmRevoke} title={t.revokeTitle} onClose={() => setConfirmRevoke(false)}>
        <p>{t.revokeConfirm}</p>
        <div className="form-actions">
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setConfirmRevoke(false)}
          >
            {m.common.cancel}
          </button>
          <button
            type="button"
            className="button button--danger"
            onClick={() => ready && void revoke(ready)}
          >
            {t.revoke}
          </button>
        </div>
      </Modal>
    </section>
  );
}
