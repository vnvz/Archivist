import { useState, type ChangeEvent } from 'react';
import {
  FULL_BACKUP_KINDS,
  countFullBackup,
  decodeFullBackup,
  planFullBackupRestore,
  splitDeckCodes,
  type DecodedFullBackup,
  type FullBackupRecords,
  type FullBackupRestorePlan,
} from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import type { Messages } from '../../i18n/en';
import { routeHref } from '../../routing';
import {
  buildFullBackup,
  existingPhotoIds,
  readLocalData,
  restoreFullBackup,
  type RestoreResult,
} from './full-backup-io';

/** Maior arquivo aceito: 200 fotos de até 1 MB em base64 cabem com folga. */
const MAX_BACKUP_BYTES = 400 * 1024 * 1024;

/** "3 decks, 1 wantlist e 2 fotos": só o que não é zero. */
export function backupSummary(
  t: Messages['backup'],
  counts: Readonly<Record<keyof FullBackupRecords, number>>,
  photos: number,
  locale: string,
): string {
  const parts = FULL_BACKUP_KINDS.filter((k) => counts[k] > 0).map((k) => t.kinds[k](counts[k]));
  if (photos > 0) parts.push(t.photos(photos));
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(parts);
}

/** Tela de backup completo (`#/backup`): baixar tudo e restaurar sem sobrescrever. */
export function BackupPage() {
  const { m } = useI18n();
  const t = m.backup;
  return (
    <section className="backup-page" aria-labelledby="backup-title">
      <div className="page-header">
        <h2 id="backup-title">{t.title}</h2>
      </div>
      <p className="muted">{t.intro}</p>
      <DownloadPanel />
      <RestorePanel />
    </section>
  );
}

type DownloadState =
  | { readonly phase: 'idle' | 'running' | 'error' | 'empty' }
  | {
      readonly phase: 'done';
      readonly summary: string;
      readonly missingPhotos: number;
      readonly unreadable: number;
    };

function DownloadPanel() {
  const { m, locale } = useI18n();
  const t = m.backup;
  const [state, setState] = useState<DownloadState>({ phase: 'idle' });

  const run = async () => {
    setState({ phase: 'running' });
    try {
      const built = await buildFullBackup();
      const counts = countFullBackup(built.records);
      if (Object.values(counts).every((n) => n === 0)) {
        setState({ phase: 'empty' });
        return;
      }
      const { download } = await import('../export/export-ui');
      download(built.blob, built.fileName);
      setState({
        phase: 'done',
        summary: backupSummary(t, counts, built.photos, locale),
        missingPhotos: built.missingPhotos,
        unreadable: built.unreadable,
      });
    } catch {
      setState({ phase: 'error' });
    }
  };

  return (
    <div className="panel backup-panel">
      <h3>{t.downloadTitle}</h3>
      <button
        type="button"
        className="button"
        disabled={state.phase === 'running'}
        onClick={() => void run()}
      >
        {state.phase === 'running' ? t.downloading : t.download}
      </button>
      <div role="status" aria-live="polite">
        {state.phase === 'empty' && <p>{t.empty}</p>}
        {state.phase === 'done' && (
          <>
            <p>{t.downloaded(state.summary)}</p>
            {state.missingPhotos > 0 && (
              <p className="muted small">{t.missingPhotos(state.missingPhotos)}</p>
            )}
            {state.unreadable > 0 && (
              <p className="muted small">{t.unreadable(state.unreadable)}</p>
            )}
          </>
        )}
      </div>
      {state.phase === 'error' && (
        <p className="alert alert--error" role="alert">
          {t.downloadFailed}
        </p>
      )}
    </div>
  );
}

type RestoreState =
  | { readonly phase: 'idle' | 'reading' }
  | { readonly phase: 'problem'; readonly message: string; readonly deckBackup?: boolean }
  | {
      readonly phase: 'preview' | 'running';
      readonly backup: DecodedFullBackup;
      readonly plan: FullBackupRestorePlan;
    }
  | { readonly phase: 'done'; readonly result: RestoreResult };

function RestorePanel() {
  const { m, locale } = useI18n();
  const t = m.backup;
  const [state, setState] = useState<RestoreState>({ phase: 'idle' });

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      setState({ phase: 'problem', message: t.fileTooLarge });
      return;
    }
    setState({ phase: 'reading' });
    let text: string;
    try {
      text = await file.text();
    } catch {
      setState({ phase: 'problem', message: t.fileUnreadable });
      return;
    }
    const decoded = decodeFullBackup(text);
    if (!decoded.ok) {
      // O backup antigo, só de decks (um código por linha), tem a própria importação.
      if (decoded.problem === 'not-json' && splitDeckCodes(text).length > 0) {
        setState({ phase: 'problem', message: t.deckBackup, deckBackup: true });
      } else {
        setState({
          phase: 'problem',
          message: decoded.problem === 'newer-version' ? t.newerVersion : t.notBackup,
        });
      }
      return;
    }
    try {
      const local = await readLocalData();
      const photos = await existingPhotoIds(decoded.backup.photos.map((p) => p.photoId));
      const plan = planFullBackupRestore(decoded.backup, local.existing, photos);
      setState({ phase: 'preview', backup: decoded.backup, plan });
    } catch {
      setState({ phase: 'problem', message: t.fileUnreadable });
    }
  };

  const restore = async () => {
    if (state.phase !== 'preview') return;
    setState({ ...state, phase: 'running' });
    setState({ phase: 'done', result: await restoreFullBackup(state.plan) });
  };

  const date = (iso: string) => {
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime())
      ? null
      : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
  };

  return (
    <div className="panel backup-panel">
      <h3>{t.restoreTitle}</h3>
      <p className="muted small">{t.restoreHint}</p>
      {state.phase !== 'running' && (
        <label className="button button--secondary">
          {t.chooseFile}
          <input
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            onChange={(e) => void onFile(e)}
          />
        </label>
      )}
      <div role="status" aria-live="polite">
        {state.phase === 'reading' && <p>{m.common.loading}</p>}
        {(state.phase === 'preview' || state.phase === 'running') && (
          <RestorePreview
            backup={state.backup}
            plan={state.plan}
            running={state.phase === 'running'}
            fileDate={date(state.backup.exportedAt)}
            onRestore={() => void restore()}
          />
        )}
        {state.phase === 'done' && (
          <>
            {/* Tudo falhou: só o aviso de erro abaixo, sem "Restaurado:" vazio. */}
            {state.result.failed === 0 || Object.values(state.result.saved).some((n) => n > 0) ? (
              <p>
                <strong>
                  {t.restored(backupSummary(t, state.result.saved, state.result.photos, locale))}
                </strong>
              </p>
            ) : null}
            <a className="button" href={routeHref({ name: 'decks' })}>
              {t.goToDecks}
            </a>
          </>
        )}
      </div>
      {state.phase === 'done' && state.result.failed > 0 && (
        <p className="alert alert--error" role="alert">
          {t.failed(state.result.failed)}
        </p>
      )}
      {state.phase === 'problem' && (
        <div className="alert alert--error" role="alert">
          <p>{state.message}</p>
          {state.deckBackup && <a href={routeHref({ name: 'import' })}>{t.openImport}</a>}
        </div>
      )}
    </div>
  );
}

function RestorePreview(props: {
  readonly backup: DecodedFullBackup;
  readonly plan: FullBackupRestorePlan;
  readonly running: boolean;
  readonly fileDate: string | null;
  readonly onRestore: () => void;
}) {
  const { m, locale } = useI18n();
  const t = m.backup;
  const adding = countFullBackup(props.plan.add);
  const total = Object.values(adding).reduce((a, b) => a + b, 0);
  const existing = Object.values(props.plan.existing).reduce((a, b) => a + b, 0);
  const rejected =
    Object.values(props.backup.rejected).reduce((a, b) => a + b, 0) + props.backup.rejectedPhotos;
  return (
    <div className="backup-preview">
      {props.fileDate && <p className="muted small">{t.fileFrom(props.fileDate)}</p>}
      <p>
        {total > 0
          ? t.willAdd(backupSummary(t, adding, props.plan.photos.length, locale))
          : t.nothingNew}
      </p>
      {existing > 0 && <p className="muted small">{t.alreadyHere(existing)}</p>}
      {rejected > 0 && <p className="muted small">{t.rejected(rejected)}</p>}
      {total > 0 && (
        <button type="button" className="button" disabled={props.running} onClick={props.onRestore}>
          {props.running ? t.restoring : t.restore}
        </button>
      )}
    </div>
  );
}
