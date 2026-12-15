import type { ReactNode } from 'react';

/*
 * Ornamentos da linguagem visual (estilos em styles/ornaments.css). Todos decorativos:
 * escondidos do leitor de tela, sem foco e sem interação. A cor vem de `color`.
 */

/** Estrela de quatro pontas (✧): a marca do impressor do site (colofão, números do catálogo). */
export function Sparkle({ className }: { readonly className?: string }) {
  return (
    <svg
      className={className ? `sparkle ${className}` : 'sparkle'}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 2.5c.5 4.6 2.4 7.6 9.5 9.5-7.1 1.9-9 4.9-9.5 9.5-.5-4.6-2.4-7.6-9.5-9.5 7.1-1.9 9-4.9 9.5-9.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Moldura de encadernação: uma caixa com filete duplo (a borda e uma linha interna, como os
 * filetes dourados de uma capa). Opcionalmente, um ícone no alto do painel. `as` escolhe o
 * elemento (artigo, item de lista…).
 */
export function Frame({
  as: Tag = 'div',
  icon,
  className,
  panelClassName,
  children,
}: {
  readonly as?: 'div' | 'article' | 'li' | 'section';
  readonly icon?: ReactNode;
  readonly className?: string;
  readonly panelClassName?: string;
  readonly children: ReactNode;
}) {
  return (
    <Tag className={className ? `frame ${className}` : 'frame'}>
      <div className={panelClassName ? `frame__panel ${panelClassName}` : 'frame__panel'}>
        {icon && (
          <span className="frame__icon" aria-hidden="true">
            {icon}
          </span>
        )}
        {children}
      </div>
    </Tag>
  );
}

/** Doze divisões do anel externo (como as casas de um atlas celeste), em graus. */
const ORRERY_CELLS = Array.from({ length: 12 }, (_, i) => i * 30);

/**
 * Órbitas de atlas celeste (inspiradas nas pranchas da *Harmonia Macrocosmica* de Cellarius,
 * 1660/61) com o anel de casas do halo da Mucha: anéis concêntricos, uma escala graduada no
 * de fora, doze casas, uma órbita inclinada com dois "planetas" e uma pequena constelação.
 * Estático e decorativo; a cor vem de `color`.
 */
export function Orrery({ className }: { readonly className?: string }) {
  return (
    <svg
      className={className ? `orrery ${className}` : 'orrery'}
      viewBox="0 0 400 400"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="currentColor">
        <circle cx="200" cy="200" r="196" strokeWidth="0.75" />
        {/* Escala graduada: traço curto a cada 2°, longo a cada 10°. */}
        <circle
          cx="200"
          cy="200"
          r="190"
          strokeWidth="5"
          strokeDasharray="0.6 6.03"
          opacity="0.7"
        />
        <circle cx="200" cy="200" r="191.5" strokeWidth="8" strokeDasharray="0.9 32.52" />
        <circle cx="200" cy="200" r="184" strokeWidth="0.75" />
        <circle cx="200" cy="200" r="150" strokeWidth="0.75" />
        {ORRERY_CELLS.map((angle) => (
          <line
            key={angle}
            x1="200"
            y1="16"
            x2="200"
            y2="50"
            strokeWidth="0.75"
            transform={`rotate(${angle + 15} 200 200)`}
          />
        ))}
        <circle cx="200" cy="200" r="112" strokeWidth="0.75" strokeDasharray="2 5" />
        <ellipse
          cx="200"
          cy="200"
          rx="176"
          ry="62"
          strokeWidth="0.75"
          transform="rotate(-24 200 200)"
          opacity="0.8"
        />
        <circle cx="200" cy="200" r="64" strokeWidth="0.75" opacity="0.6" />
        <path d="M58 104 84 86 112 94 128 70M84 86 74 60" strokeWidth="0.6" opacity="0.8" />
      </g>
      <g fill="currentColor">
        {ORRERY_CELLS.map((angle) => (
          <path
            key={angle}
            d="M200 160.5 202 167 200 173.5 198 167Z"
            transform={`rotate(${angle} 200 200) translate(0 -134)`}
          />
        ))}
        <circle cx="361" cy="129" r="4" />
        <circle cx="45" cy="268" r="2.5" />
        <circle cx="58" cy="104" r="1.6" />
        <circle cx="84" cy="86" r="2" />
        <circle cx="112" cy="94" r="1.4" />
        <circle cx="128" cy="70" r="1.8" />
        <circle cx="74" cy="60" r="1.3" />
      </g>
    </svg>
  );
}

/**
 * Rubrica de seção, como os títulos em vermelho e ouro dos manuscritos: numeral romano na
 * Cinzel dourada, um filete curto e o rótulo em versalete espaçado.
 */
export function Rubric({
  numeral,
  children,
  className,
}: {
  readonly numeral: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <p className={className ? `rubric ${className}` : 'rubric'}>
      <span className="rubric__numeral" aria-hidden="true">
        {numeral}
      </span>
      <span className="rubric__rule" aria-hidden="true" />
      <span className="rubric__label">{children}</span>
    </p>
  );
}
