import { useMemo, useState } from 'react';
import {
  buildTierlistFromCode,
  checkName,
  decodeTierlistCode,
  type CatalogCard,
  type Tierlist,
} from '@ga-deckbuilder/core';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { navigate, routeHref } from '../../routing';
import { nowIso } from '../../services';
import { useDocumentTitle } from '../../ui/useDocumentTitle';
import { CardDetailDialog } from '../catalog-browser/CardDetailDialog';
import { CopyButton } from '../export/copy-button';
import { TierBoard } from './TierBoard';
import { TierlistExportDialog, tierlistShareUrl } from './TierlistExportDialog';
import { describeTierlistError, saveTierlistCopy } from './tierlist-actions';

type Shared =
  | { readonly kind: 'ok'; readonly tierlist: Tierlist; readonly unknown: number }
  | { readonly kind: 'invalid' };

/**
 * Tierlist aberta por link (`#/tierlists/share/<código>`): só leitura, com
 * "Salvar uma cópia" e exportação. Nada é gravado sem o clique. Nome ou
 * rótulo recusado pelo filtro de nomes: o link não é exibido (como no deck).
 */
export function SharedTierlist({ code }: { readonly code: string }) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.tierlists;

  const shared = useMemo<Shared | null>(() => {
    if (!data) return null;
    const decoded = decodeTierlistCode(code);
    if (!decoded.ok) return { kind: 'invalid' };
    if (
      !checkName(decoded.value.name).ok ||
      decoded.value.tiers.some((tier) => !checkName(tier.label).ok)
    )
      return { kind: 'invalid' };
    const built = buildTierlistFromCode(decoded.value, (id) => data.byId.get(id), {
      id: 'shared-tierlist-preview',
      now: nowIso(),
    });
    return { kind: 'ok', tierlist: built.tierlist, unknown: built.unknown };
  }, [code, data]);

  useDocumentTitle(shared?.kind === 'ok' ? shared.tierlist.name : t.sharedLabel);

  if (!shared)
    return (
      <p className="muted" role="status">
        {t.loading}
      </p>
    );
  if (shared.kind === 'invalid')
    return (
      <div className="panel" role="alert">
        <h2>{t.invalidTitle}</h2>
        <p className="muted">{t.invalidText}</p>
        <a className="button" href={routeHref({ name: 'tierlists' })}>
          {t.back}
        </a>
      </div>
    );
  return <SharedView tierlist={shared.tierlist} unknown={shared.unknown} />;
}

function SharedView({
  tierlist,
  unknown,
}: {
  readonly tierlist: Tierlist;
  readonly unknown: number;
}) {
  const { data } = useCatalogContext();
  const { m } = useI18n();
  const t = m.tierlists;
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<CatalogCard | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await saveTierlistCopy(tierlist);
      navigate({ name: 'tierlist', id: saved.id });
    } catch (failure) {
      setError(describeTierlistError(failure));
      setSaving(false);
    }
  };

  return (
    <div className="shared-deck shared-tierlist">
      <header className="page-header shared-deck__header">
        <div>
          <p className="shared-deck__label">{t.sharedLabel}</p>
          <h2>{tierlist.name}</h2>
          <p className="muted small">
            {tierlist.subject.kind === 'champions' ? t.subjectChampions : t.subjectCards}
          </p>
        </div>
        <div className="shared-deck__actions">
          <button type="button" className="button" disabled={saving} onClick={() => void save()}>
            {saving ? t.saving : t.saveCopy}
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => setExporting(true)}
          >
            {m.editor.export}
          </button>
          <CopyButton text={tierlistShareUrl(tierlist)} label={m.exporter.copyLink} secondary />
        </div>
      </header>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {unknown > 0 && (
        <p className="alert alert--warning small" role="status">
          {t.unknownCards(unknown)}
        </p>
      )}
      <TierBoard
        tierlist={tierlist}
        data={data}
        editable={false}
        onOpen={(card) => setSelected(card)}
      />
      <TierlistExportDialog
        open={exporting}
        onClose={() => setExporting(false)}
        tierlist={tierlist}
      />
      {data && <CardDetailDialog card={selected} data={data} onClose={() => setSelected(null)} />}
    </div>
  );
}
