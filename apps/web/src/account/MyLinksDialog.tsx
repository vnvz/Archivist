import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/store';
import { routeHref } from '../routing';
import { deckRepository } from '../services';
import { Modal } from '../ui/Modal';
import { CopyButton } from '../features/export/export-ui';
import { accountClient, useAccount } from './account';
import { SharedLinkError, sharedLinks, shortLinkUrl, type SharedLinkRow } from './shared-links';

/**
 * "Meus links" (menu da conta; spec 03): links curtos com prévia da conta,
 * com copiar, abrir o deck de origem (onde "Atualizar" gera a imagem nova) e
 * revogar.
 */
export function MyLinksDialog({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const { m, dateTime } = useI18n();
  const t = m.shortLinks;
  const userId = useAccount().user?.id ?? null;
  const [rows, setRows] = useState<readonly SharedLinkRow[] | null>(null);
  const [deckNames, setDeckNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<SharedLinkRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const describe = (e: unknown) =>
    e instanceof SharedLinkError ? t.errors[e.reason] : t.errors.server;

  useEffect(() => {
    if (!open || !userId) return;
    let active = true;
    setRows(null);
    setError(null);
    setNotice(null);
    Promise.all([
      accountClient().then((client) => sharedLinks(client, userId).list()),
      deckRepository.list(),
    ])
      .then(([links, decks]) => {
        if (!active) return;
        setRows(links);
        setDeckNames(
          new Map(
            decks.flatMap((r) => (r.kind === 'deck' ? [[r.deck.id, r.deck.name] as const] : [])),
          ),
        );
      })
      .catch((e: unknown) => {
        if (!active) return;
        setRows([]);
        setError(describe(e));
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, userId]);

  const revoke = async (row: SharedLinkRow) => {
    if (!userId) return;
    setConfirm(null);
    try {
      const imageRemoved = await sharedLinks(await accountClient(), userId).revoke(row);
      setRows((current) => current?.filter((r) => r.id !== row.id) ?? null);
      setNotice(imageRemoved ? t.revoked : t.revokedImageLeft);
    } catch (e) {
      setError(describe(e));
    }
  };

  return (
    <>
      <Modal open={open} title={t.myLinks} onClose={onClose} className="modal--wide">
        <p className="muted small">{t.myLinksIntro}</p>
        {rows === null ? (
          <p className="muted" role="status">
            {t.loading}
          </p>
        ) : rows.length === 0 ? (
          <p className="muted">{t.none}</p>
        ) : (
          <ul className="my-links">
            {rows.map((row) => {
              const url = shortLinkUrl(row.id);
              const deckName = deckNames.get(row.recordId);
              return (
                <li key={row.id} className="my-links__item">
                  <div className="my-links__info">
                    <strong>{row.title}</strong>
                    <span className="muted small">
                      {t.updatedAt(dateTime(row.updatedAt))}
                      {' · '}
                      {deckName ? t.fromDeck(deckName) : t.deckMissing}
                    </span>
                    <code className="my-links__url">{url}</code>
                  </div>
                  <div className="export-actions">
                    <CopyButton text={url} label={m.exporter.copyLink} secondary />
                    {deckName && (
                      <a
                        className="button button--secondary"
                        href={routeHref({ name: 'deck', id: row.recordId })}
                        onClick={onClose}
                      >
                        {t.openDeck}
                      </a>
                    )}
                    <button
                      type="button"
                      className="button button--ghost button--danger-text"
                      onClick={() => setConfirm(row)}
                    >
                      {t.revoke}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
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
        <div className="form-actions">
          <button type="button" className="button button--secondary" onClick={onClose}>
            {m.common.close}
          </button>
        </div>
      </Modal>
      <Modal open={confirm !== null} title={t.revokeTitle} onClose={() => setConfirm(null)}>
        <p>{t.revokeConfirm}</p>
        <div className="form-actions">
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setConfirm(null)}
          >
            {m.common.cancel}
          </button>
          <button
            type="button"
            className="button button--danger"
            onClick={() => confirm && void revoke(confirm)}
          >
            {t.revoke}
          </button>
        </div>
      </Modal>
    </>
  );
}
