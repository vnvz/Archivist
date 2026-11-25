import { useId, type ReactNode } from 'react';
import { useI18n } from '../i18n/store';

/**
 * Coluna do catálogo no editor (deck e wantlist), com o botão de recolher.
 * Recolhida, vira uma faixa estreita só com o botão "Mostrar catálogo"; o
 * conteúdo continua montado (a busca e os filtros ficam onde estavam). O botão
 * é o mesmo nos dois estados, então o foco não se perde ao alternar.
 *
 * O recolher só vale a partir de 960 px (CSS); abaixo disso o catálogo e a
 * lista ficam em abas e o botão não aparece.
 */
export function CatalogPane({
  label,
  collapsed,
  onCollapsedChange,
  hidden,
  children,
}: {
  readonly label: string;
  readonly collapsed: boolean;
  readonly onCollapsedChange: (collapsed: boolean) => void;
  readonly hidden?: boolean;
  readonly children: ReactNode;
}) {
  const t = useI18n().m.editor;
  const bodyId = useId();
  return (
    <section
      className="editor-catalog"
      aria-label={label}
      hidden={hidden}
      data-collapsed={collapsed ? 'true' : 'false'}
    >
      <button
        type="button"
        className="catalog-collapse"
        aria-expanded={!collapsed}
        aria-controls={bodyId}
        title={collapsed ? undefined : t.catalogHide}
        onClick={() => onCollapsedChange(!collapsed)}
      >
        <svg
          className="catalog-collapse__icon"
          viewBox="0 0 16 16"
          width="16"
          height="16"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d={collapsed ? 'M6 3l5 5-5 5' : 'M10 3L5 8l5 5'}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="catalog-collapse__text">{collapsed ? t.catalogShow : t.catalogHide}</span>
      </button>
      <div id={bodyId} className="editor-catalog__body">
        {children}
      </div>
    </section>
  );
}
