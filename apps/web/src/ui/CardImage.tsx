import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/store';

interface CardImageProps {
  readonly src: string | null;
  readonly alt: string;
  /** `eager` para a imagem principal de um diálogo; `lazy` em listas. */
  readonly loading?: 'lazy' | 'eager';
  readonly className?: string;
}

/**
 * Distância (px) antes da tela a partir da qual as imagens de listas começam a
 * carregar. O `loading="lazy"` nativo do Chromium antecipa ~1.250 px e, como a
 * API só oferece a imagem 500×700 (~125 KB), baixava ~3× mais imagens que as
 * visíveis (medido em `bun run perf`, Fase 8).
 */
const NEAR_MARGIN = '400px 0px';

type Listener = (near: boolean) => void;
let observer: IntersectionObserver | null = null;
const listeners = new Map<Element, Listener>();

/** Um único observador para todas as imagens (barato com centenas de cartas). */
function observe(element: Element, listener: Listener): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    listener(true);
    return () => undefined;
  }
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) listeners.get(entry.target)?.(true);
      }
    },
    { rootMargin: NEAR_MARGIN },
  );
  listeners.set(element, listener);
  observer.observe(element);
  return () => {
    listeners.delete(element);
    observer?.unobserve(element);
  };
}

/**
 * Imagem oficial de carta (500×700) com proporção reservada (sem saltos de
 * layout), carregamento só quando perto da tela e substituto textual se a
 * imagem falhar.
 */
export function CardImage({ src, alt, loading = 'lazy', className = '' }: CardImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // Enquanto a imagem baixa, o fundo mostra um brilho passando (skeleton, `styles/cards.css`).
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [near, setNear] = useState(loading === 'eager');
  const placeholder = useRef<HTMLDivElement>(null);
  const { m } = useI18n();

  useEffect(() => {
    const element = placeholder.current;
    if (near || !element) return;
    return observe(element, (isNear) => {
      if (isNear) setNear(true);
    });
  }, [near, src]);

  if (!src || failedSrc === src) {
    return (
      <div className={`card-image card-image--missing ${className}`} role="img" aria-label={alt}>
        <span>{alt}</span>
        <small>{m.catalog.imageUnavailable}</small>
      </div>
    );
  }

  if (!near) {
    return (
      <div
        ref={placeholder}
        className={`card-image card-image--pending ${className}`}
        role="img"
        aria-label={alt}
      />
    );
  }

  return (
    <img
      className={`card-image ${loadedSrc === src ? '' : 'card-image--loading'} ${className}`}
      src={src}
      alt={alt}
      width={500}
      height={700}
      loading={loading}
      decoding="async"
      onLoad={() => setLoadedSrc(src)}
      onError={() => setFailedSrc(src)}
    />
  );
}
