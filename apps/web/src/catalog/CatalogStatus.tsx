import { useI18n } from '../i18n/store';
import { useCatalogContext } from './CatalogContext';

/** Linha de status do catálogo no cabeçalho: tamanho, data, origem e modo offline. */
export function CatalogStatus() {
  const { phase, snapshot, source, verified, message, reload } = useCatalogContext();
  const offline = phase === 'ready' && !verified;
  const { m, number, dateTime } = useI18n();
  const t = m.catalogStatus;

  let dot = 'dot--pending';
  let text = t.loading;
  let short: string | null = null;
  if (snapshot) {
    short = t.short(number(snapshot.cards.length)) + (offline ? t.offline : '');
    dot = verified ? 'dot--ok' : 'dot--pending';
    text =
      t.summary(number(snapshot.cards.length), dateTime(snapshot.generatedAt)) +
      (source === 'cache' ? t.localCache : '') +
      (phase === 'loading' ? t.checking : '') +
      (offline ? t.offline : '');
  } else if (phase === 'error') {
    dot = 'dot--error';
    text = t.unavailable;
  }

  return (
    <div
      className={`catalog-status small${verified && !offline && phase === 'ready' ? ' catalog-status--ok' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span className={`dot ${dot}`} aria-hidden="true" />
      {/* No celular aparece só o resumo curto; o texto completo segue para o leitor de tela. */}
      <span
        className={short ? 'catalog-status__full' : undefined}
        title={offline && message ? message : undefined}
      >
        {text}
      </span>
      {short && (
        <span className="catalog-status__short" aria-hidden="true" title={text}>
          {short}
        </span>
      )}
      {offline && (
        <button type="button" className="button button--ghost button--compact" onClick={reload}>
          {m.common.retry}
        </button>
      )}
      {snapshot && snapshot.rejectedCards.length > 0 && (
        <span className="muted">{t.rejected(snapshot.rejectedCards.length)}</span>
      )}
    </div>
  );
}
