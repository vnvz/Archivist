import { useState, type ReactNode } from 'react';

/**
 * Microinteração "pulo": quando `value` muda depois de montado, o conteúdo é recriado com
 * a classe `bump` e a animação (theme.css, "Microinterações") roda uma vez. Na primeira
 * renderização nada anima, para a tela não "pular" inteira ao abrir. Com "reduzir
 * movimento", a regra global do CSS desliga a animação.
 */
export function Bump({
  value,
  className,
  children,
}: {
  readonly value: unknown;
  /** Classe extra (o tipo de animação, ex.: `bump--pop`). */
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const [previous, setPrevious] = useState(value);
  const [changes, setChanges] = useState(0);
  // Padrão do React para reagir a uma prop que mudou: ajusta o estado durante a renderização.
  if (!Object.is(previous, value)) {
    setPrevious(value);
    setChanges((n) => n + 1);
  }
  return (
    <span
      key={changes}
      className={
        [changes > 0 ? 'bump' : '', className ?? ''].filter(Boolean).join(' ') || undefined
      }
    >
      {children}
    </span>
  );
}
