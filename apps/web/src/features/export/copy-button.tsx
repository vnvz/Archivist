import type { UsageFeature } from '@ga-deckbuilder/core';
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/store';
import { Bump } from '../../ui/Bump';
import { track } from '../../usage/usage';

/*
 * Arquivo próprio (e não em export-ui.tsx): as telas de link compartilhado usam o botão
 * "Copiar" e não devem carregar junto o gerador de imagem da exportação.
 */

/** Copia o texto; mostra "Copiado" por alguns segundos. */
export function CopyButton({
  text,
  label,
  secondary = false,
  feature,
  onCopied,
}: {
  readonly text: string;
  readonly label: string;
  /** Visual secundário, quando outra ação da tela é a principal. */
  readonly secondary?: boolean;
  /** Ação contada (uma por cópia feita) no painel de administração; sem ela, não conta. */
  readonly feature?: UsageFeature;
  /** Chamado depois da cópia feita (ex.: para avisar num `aria-live` da tela). */
  readonly onCopied?: () => void;
}) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const t = useI18n().m.exporter;
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button
      type="button"
      className={secondary ? 'button button--secondary' : 'button'}
      disabled={!text}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => {
            setState('done');
            if (feature) track('feature', feature);
            onCopied?.();
          },
          () => setState('failed'),
        );
      }}
    >
      <Bump value={state} className="copy-label">
        {state === 'done' && (
          <svg className="copy-label__check" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="m5 12.5 4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {state === 'done' ? t.copied : state === 'failed' ? t.copyFailed : label}
      </Bump>
    </button>
  );
}
