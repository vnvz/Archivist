import { useId, useState, type ReactNode } from 'react';

/**
 * Botão com balão de informação acessível: abre ao passar o mouse, ao focar e
 * ao tocar; fecha ao perder o foco. Esc esconde o balão que estiver à vista
 * (também o aberto pelo foco do teclado) sem fechar o diálogo em volta
 * (WCAG 1.4.13). O balão é ligado ao botão por
 * `aria-describedby`. Classes `points-tip*` (styles/editor.css); usado pelo contador
 * de pontos do Sideboard e pelos preços.
 */
export function InfoTip({
  label,
  tip,
  ariaLabel,
  className,
  align = 'right',
  over,
}: {
  /** Conteúdo visível do botão. */
  readonly label: ReactNode;
  /** Conteúdo do balão. */
  readonly tip: ReactNode;
  /** Nome acessível, quando o conteúdo visível não basta. */
  readonly ariaLabel?: string | undefined;
  readonly className?: string | undefined;
  /** Lado em que o balão se ancora. */
  readonly align?: 'left' | 'right';
  /** Destaque de erro (`data-over`). */
  readonly over?: boolean | undefined;
}) {
  const [open, setOpen] = useState(false);
  /** Escondido com Esc até o próximo foco ou passagem do mouse. */
  const [dismissed, setDismissed] = useState(false);
  const tipId = useId();
  return (
    <span
      className={`points-tip${className ? ` ${className}` : ''}`}
      data-over={over || undefined}
      data-align={align}
    >
      <button
        type="button"
        className="points-tip__button"
        aria-label={ariaLabel}
        aria-describedby={tipId}
        aria-expanded={open}
        data-open={open || undefined}
        data-dismissed={dismissed || undefined}
        onClick={() => {
          setDismissed(false);
          setOpen((v) => !v);
        }}
        onFocus={() => setDismissed(false)}
        onPointerEnter={() => setDismissed(false)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || dismissed) return;
          const visible = open || event.currentTarget.matches(':focus-visible, :hover');
          if (!visible) return;
          // Sem isto, o Esc também fecharia o <dialog> em volta (ação padrão da tecla).
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          setDismissed(true);
        }}
      >
        {label}
      </button>
      <span id={tipId} role="tooltip" className="points-tip__bubble">
        {tip}
      </span>
    </span>
  );
}
