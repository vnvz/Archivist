import {
  DEFAULT_CLAUDE_PACK_OPTIONS,
  buildClaudePack,
  createCardLookup,
  featuredChampion,
  type Binder,
  type ClaudePackOptions,
  type Deck,
  type Tournament,
  type Wantlist,
} from '@ga-deckbuilder/core';
import { useId, useMemo, useState } from 'react';
import { useAccount } from '../../account/account';
import { useAdminStatus } from '../../account/admin-status';
import { useCatalogContext } from '../../catalog/CatalogContext';
import { useI18n } from '../../i18n/store';
import { appRelease } from '../../version';
import { useBinderList } from '../binders/useBinderList';
import { useFormatOptions } from '../decks/formats';
import { useDeckList } from '../decks/useDeckList';
import { CopyButton } from '../export/copy-button';
import { exportLabels } from '../tournaments/TournamentExportDialog';
import { useTournamentList } from '../tournaments/useTournamentList';
import { useWantlistList } from '../wantlists/useWantlistList';

type ListKey = 'wantlists' | 'tournaments' | 'binders';

/** Ids deixados de fora, por lista. Vazio = a lista inteira (o padrão; itens novos entram). */
type Excluded = Readonly<Record<ListKey, ReadonlySet<string>>>;

const NO_EXCLUSIONS: Excluded = {
  wantlists: new Set(),
  tournaments: new Set(),
  binders: new Set(),
};

/** Os itens que ficam; sem exclusões, a própria lista (mesma referência: o pacote não refaz). */
function kept<T extends { readonly id: string }>(
  items: readonly T[],
  excluded: ReadonlySet<string>,
): readonly T[] {
  return excluded.size === 0 ? items : items.filter((item) => !excluded.has(item.id));
}

const copies = (entries: readonly { readonly quantity: number }[]) =>
  entries.reduce((n, entry) => n + entry.quantity, 0);

/** Acima disto, o arquivo pode deixar o projeto pesado (spec 13 §B.2). */
const HEAVY_BYTES = 500 * 1024;

/** Data local (AAAA-MM-DD): a do nome do arquivo e a do cabeçalho do pacote. */
function localDate(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function download(text: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Metagame (`#/metagame`; spec 13 parte B): monta o pacote Markdown para o projeto de
 * metagame do mantenedor. Só para administradores, e o bloqueio é **só de interface**: a tela
 * lê apenas os dados deste aparelho e não chama servidor (docs/ADMIN.md). Sem contagem de uso.
 */
export function MetagamePage() {
  const { m } = useI18n();
  const t = m.metagame;
  const account = useAccount();
  const status = useAdminStatus();

  let body: React.ReactNode;
  if (status === 'pending') {
    body = (
      <p className="muted" role="status">
        {m.common.loading}
      </p>
    );
  } else if (status === 'yes') body = <MetagameExport />;
  else if (account.status === 'signed-out') body = <p className="alert">{t.signIn}</p>;
  else
    body = (
      <p className="alert alert--error" role="alert">
        {t.forbidden}
      </p>
    );

  return (
    <section className="metagame" aria-labelledby="metagame-title">
      <div className="page-header">
        <h2 id="metagame-title">{t.title}</h2>
      </div>
      <p className="muted small">{t.intro}</p>
      {body}
    </section>
  );
}

function MetagameExport() {
  const { m, locale, number, decimal } = useI18n();
  const t = m.metagame;
  const { phase: catalogPhase, snapshot, data } = useCatalogContext();
  const { labelOf } = useFormatOptions();
  const deckList = useDeckList();
  const wantlistList = useWantlistList();
  const tournamentList = useTournamentList();
  const binderList = useBinderList();
  const ids = {
    search: useId(),
    folder: useId(),
    reason: useId(),
    opponentsHelp: useId(),
    maybeboardHelp: useId(),
  };

  const decks = useMemo(
    () =>
      deckList.records.flatMap((record): Deck[] => (record.kind === 'deck' ? [record.deck] : [])),
    [deckList.records],
  );
  const wantlists = useMemo(
    () =>
      wantlistList.records.flatMap((r): Wantlist[] => (r.kind === 'wantlist' ? [r.wantlist] : [])),
    [wantlistList.records],
  );
  const tournaments = useMemo(
    () =>
      tournamentList.records.flatMap((r): Tournament[] =>
        r.kind === 'tournament' ? [r.tournament] : [],
      ),
    [tournamentList.records],
  );
  const binders = useMemo(
    () => binderList.records.flatMap((r): Binder[] => (r.kind === 'binder' ? [r.binder] : [])),
    [binderList.records],
  );

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState('');
  /** `undefined` = todas as pastas; `null` = sem pasta. */
  const [folder, setFolder] = useState<string | null | undefined>(undefined);
  const [excluded, setExcluded] = useState<Excluded>(NO_EXCLUSIONS);
  const [options, setOptions] = useState<ClaudePackOptions>(DEFAULT_CLAUDE_PACK_OPTIONS);
  const [announcement, setAnnouncement] = useState('');

  const folders = useMemo(
    () =>
      [...new Set(decks.flatMap((d) => (d.folder ? [d.folder] : [])))].sort((a, b) =>
        a.localeCompare(b, locale),
      ),
    [decks, locale],
  );
  const hasUnfiled = decks.some((d) => !d.folder);
  const visible = useMemo(() => {
    const needle = fold(query.trim());
    return decks.filter(
      (deck) =>
        (!needle || fold(deck.name).includes(needle)) &&
        (folder === undefined || (folder === null ? !deck.folder : deck.folder === folder)),
    );
  }, [decks, query, folder]);

  const lookup = useMemo(() => createCardLookup(data ? [...data.byId.values()] : []), [data]);
  const getCard = (id: string) => data?.byId.get(id);
  const chosenDecks = useMemo(() => decks.filter((d) => selected.has(d.id)), [decks, selected]);
  const sections = {
    wantlists: useMemo(() => kept(wantlists, excluded.wantlists), [wantlists, excluded.wantlists]),
    tournaments: useMemo(
      () => kept(tournaments, excluded.tournaments),
      [tournaments, excluded.tournaments],
    ),
    binders: useMemo(() => kept(binders, excluded.binders), [binders, excluded.binders]),
  };
  const nothing =
    chosenDecks.length === 0 &&
    sections.wantlists.length === 0 &&
    sections.tournaments.length === 0 &&
    sections.binders.length === 0;
  const date = useMemo(() => localDate(), []);

  const pack = useMemo(() => {
    if (!data || !snapshot || nothing) return null;
    return buildClaudePack({
      decks: chosenDecks,
      wantlists: sections.wantlists,
      tournaments: sections.tournaments,
      binders: sections.binders,
      lookup,
      rulesets: (format) => snapshot.rulesets[format] ?? null,
      formatLabel: labelOf,
      tournamentLabels: exportLabels(m, labelOf),
      options,
      meta: { generatedAt: date, siteVersion: appRelease(), catalogDate: snapshot.generatedAt },
      locale,
    });
    // `labelOf` muda de identidade a cada render; depende do catálogo (`data`) e do idioma.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    data,
    snapshot,
    nothing,
    chosenDecks,
    sections.wantlists,
    sections.tournaments,
    sections.binders,
    lookup,
    options,
    date,
    locale,
    m,
  ]);

  const bytes = useMemo(() => (pack ? new TextEncoder().encode(pack.markdown).length : 0), [pack]);
  const reason = !data
    ? catalogPhase === 'error'
      ? t.catalogError
      : t.catalogLoading
    : nothing
      ? t.nothing
      : null;
  const fileName = `archivist-claude-${date}.md`;

  const setAll = (value: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous);
      for (const deck of visible) {
        if (value) next.add(deck.id);
        else next.delete(deck.id);
      }
      return next;
    });
  const toggle = (id: string, value: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });

  const loading =
    deckList.phase === 'loading' ||
    wantlistList.phase === 'loading' ||
    tournamentList.phase === 'loading' ||
    binderList.phase === 'loading';

  return (
    <div className="metagame__body">
      <section className="metagame__section" aria-labelledby="metagame-decks">
        <h3 id="metagame-decks" className="section-title">
          {t.decksTitle}
        </h3>
        <p className="muted small">{t.decksHelp}</p>
        <div className="metagame__filters">
          <div className="field field--grow">
            <label className="field__label" htmlFor={ids.search}>
              {t.search}
            </label>
            <input
              id={ids.search}
              type="search"
              value={query}
              placeholder={t.searchPlaceholder}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {folders.length > 0 && (
            <div className="field">
              <label className="field__label" htmlFor={ids.folder}>
                {t.folder}
              </label>
              <select
                id={ids.folder}
                value={folder === undefined ? '' : folder === null ? '\u0000' : folder}
                onChange={(e) =>
                  setFolder(
                    e.target.value === ''
                      ? undefined
                      : e.target.value === '\u0000'
                        ? null
                        : e.target.value,
                  )
                }
              >
                <option value="">{t.allFolders}</option>
                {hasUnfiled && <option value={'\u0000'}>{t.noFolder}</option>}
                {folders.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="metagame__bulk">
          <button
            type="button"
            className="button button--secondary button--compact"
            disabled={visible.length === 0}
            onClick={() => setAll(true)}
          >
            {t.selectAll}
          </button>
          <button
            type="button"
            className="button button--secondary button--compact"
            disabled={visible.length === 0}
            onClick={() => setAll(false)}
          >
            {t.selectNone}
          </button>
          <span className="muted small" aria-live="polite">
            {t.selected(selected.size, decks.length)}
          </span>
        </div>
        {deckList.phase === 'loading' ? (
          <p className="muted">{m.common.loading}</p>
        ) : decks.length === 0 ? (
          <p className="muted">{t.noDecks}</p>
        ) : visible.length === 0 ? (
          <p className="muted">{t.noMatch}</p>
        ) : (
          <ul className="metagame__decks">
            {visible.map((deck) => {
              const champion = featuredChampion(deck, getCard);
              return (
                <li key={deck.id}>
                  <label className="metagame__deck">
                    <input
                      type="checkbox"
                      checked={selected.has(deck.id)}
                      onChange={(e) => toggle(deck.id, e.target.checked)}
                    />
                    <span className="metagame__deck-text">
                      <span className="metagame__deck-name">{deck.name}</span>
                      <span className="muted small">
                        {champion?.name ?? t.noChampion} · {labelOf(deck.format)}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <fieldset className="metagame__section metagame__group">
        <legend className="section-title">{t.includeTitle}</legend>
        <p className="muted small">{t.includeHelp}</p>
        <PickList
          label={t.wantlists(wantlists.length)}
          items={wantlists.map((w) => ({
            id: w.id,
            label: `${w.name} — ${t.itemCards(copies(w.entries))}`,
          }))}
          excluded={excluded.wantlists}
          onChange={(next) => setExcluded((prev) => ({ ...prev, wantlists: next }))}
        />
        <PickList
          label={t.tournaments(tournaments.length)}
          items={tournaments.map((x) => ({
            id: x.id,
            label: [x.name, x.date].filter(Boolean).join(' — '),
          }))}
          excluded={excluded.tournaments}
          onChange={(next) => setExcluded((prev) => ({ ...prev, tournaments: next }))}
        />
        <PickList
          label={t.binders(binders.length)}
          items={binders.map((b) => ({
            id: b.id,
            label: `${b.name} — ${t.itemCards(copies(b.entries))}`,
          }))}
          excluded={excluded.binders}
          onChange={(next) => setExcluded((prev) => ({ ...prev, binders: next }))}
        />
      </fieldset>

      <fieldset className="metagame__section metagame__group">
        <legend className="section-title">{t.optionsTitle}</legend>
        <label className="metagame__check">
          <input
            type="checkbox"
            checked={options.includeMaybeboard}
            aria-describedby={ids.maybeboardHelp}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, includeMaybeboard: e.target.checked }))
            }
          />
          {t.maybeboard}
        </label>
        <p id={ids.maybeboardHelp} className="muted small metagame__help">
          {t.maybeboardHelp}
        </p>
        <label className="metagame__check">
          <input
            type="checkbox"
            checked={options.includeDeckNotes}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, includeDeckNotes: e.target.checked }))
            }
          />
          {t.notes}
        </label>
        <label className="metagame__check">
          <input
            type="checkbox"
            checked={options.includeOpponentNames}
            aria-describedby={ids.opponentsHelp}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, includeOpponentNames: e.target.checked }))
            }
          />
          {t.opponents}
        </label>
        <p id={ids.opponentsHelp} className="muted small metagame__help">
          {t.opponentsHelp}
        </p>
      </fieldset>

      <section className="metagame__section" aria-labelledby="metagame-summary">
        <h3 id="metagame-summary" className="section-title">
          {t.summaryTitle}
        </h3>
        {loading && <p className="muted small">{m.common.loading}</p>}
        {pack && (
          <>
            <p className="metagame__size">
              {t.size(decimal(bytes / 1024), number(pack.markdown.length))}
            </p>
            {bytes > HEAVY_BYTES && <p className="alert">{t.heavy}</p>}
            {pack.warnings.length > 0 && (
              <div className="metagame__warnings">
                <p className="field__label">{t.warningsTitle}</p>
                <ul className="small">
                  {pack.warnings.map((warning, i) => (
                    <li key={i}>{warning.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {reason && (
          <p id={ids.reason} className="muted small">
            {reason}
          </p>
        )}
        <div className="form-actions metagame__actions">
          <button
            type="button"
            className="button"
            disabled={!pack}
            aria-describedby={reason ? ids.reason : undefined}
            onClick={() => {
              if (!pack) return;
              download(pack.markdown, fileName);
              setAnnouncement(t.downloaded);
            }}
          >
            {t.download}
          </button>
          <CopyButton
            text={pack?.markdown ?? ''}
            label={t.copy}
            secondary
            onCopied={() => setAnnouncement(t.copied)}
          />
        </div>
        <p className="muted small">{t.howTo}</p>
        <p className="visually-hidden" role="status" aria-live="polite">
          {announcement}
        </p>
      </section>
    </div>
  );
}

/**
 * Uma lista inteira (wantlists, torneios ou binders) com a caixa geral e, recolhida, a escolha
 * um a um. A caixa geral fica parcial (`indeterminate`) quando só alguns itens estão marcados.
 */
function PickList(props: {
  readonly label: string;
  readonly items: readonly { readonly id: string; readonly label: string }[];
  readonly excluded: ReadonlySet<string>;
  readonly onChange: (excluded: ReadonlySet<string>) => void;
}) {
  const { m } = useI18n();
  const { items, excluded, onChange } = props;
  const chosen = items.filter((item) => !excluded.has(item.id)).length;
  const all = items.length > 0 && chosen === items.length;
  const partial = chosen > 0 && chosen < items.length;
  const toggle = (id: string, value: boolean) => {
    const next = new Set(excluded);
    if (value) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  return (
    <div className="metagame__pick">
      <label className="metagame__check">
        <input
          type="checkbox"
          checked={all}
          disabled={items.length === 0}
          ref={(element) => {
            if (element) element.indeterminate = partial;
          }}
          // Tudo marcado: desmarca tudo. Parcial ou nada: marca tudo (como nas caixas "tri-state").
          onChange={() => onChange(all ? new Set(items.map((i) => i.id)) : new Set())}
        />
        {props.label}
      </label>
      {items.length > 1 && (
        <details className="metagame__pick-list">
          <summary className="small">{m.metagame.pickOne(chosen, items.length)}</summary>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <label className="metagame__check small">
                  <input
                    type="checkbox"
                    checked={!excluded.has(item.id)}
                    onChange={(e) => toggle(item.id, e.target.checked)}
                  />
                  <span className="metagame__pick-name">{item.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
