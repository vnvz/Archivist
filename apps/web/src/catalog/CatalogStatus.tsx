import { useCatalogContext } from './CatalogContext';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat('pt-BR');

/** Linha de status do catálogo no cabeçalho: tamanho, data, origem e modo offline. */
export function CatalogStatus() {
  const { phase, snapshot, source, verified, message, reload } = useCatalogContext();
  const offline = phase === 'ready' && !verified;

  let dot = 'dot--pending';
  let text = 'Carregando catálogo…';
  if (snapshot) {
    dot = verified ? 'dot--ok' : 'dot--pending';
    text =
      `${numberFormat.format(snapshot.cards.length)} cartas · ` +
      `atualizado em ${dateFormat.format(new Date(snapshot.generatedAt))}` +
      (source === 'cache' ? ' · cache local' : '') +
      (phase === 'loading' ? ' · verificando…' : '') +
      (offline ? ' · modo offline' : '');
  } else if (phase === 'error') {
    dot = 'dot--error';
    text = 'Catálogo indisponível';
  }

  return (
    <div className="catalog-status small" role="status" aria-live="polite">
      <span className={`dot ${dot}`} aria-hidden="true" />
      <span title={offline && message ? message : undefined}>{text}</span>
      {offline && (
        <button type="button" className="link-button" onClick={reload}>
          Tentar novamente
        </button>
      )}
      {snapshot && snapshot.rejectedCards.length > 0 && (
        <span className="muted">
          · {snapshot.rejectedCards.length} carta(s) da API não puderam ser lidas
        </span>
      )}
    </div>
  );
}
