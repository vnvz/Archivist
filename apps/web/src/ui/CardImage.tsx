import { useState } from 'react';

interface CardImageProps {
  readonly src: string | null;
  readonly alt: string;
  /** `eager` para a imagem principal de um diálogo; `lazy` em listas. */
  readonly loading?: 'lazy' | 'eager';
  readonly className?: string;
}

/**
 * Imagem oficial de carta (500×700) com proporção reservada (sem saltos de
 * layout), carregamento sob demanda e substituto textual se a imagem falhar.
 */
export function CardImage({ src, alt, loading = 'lazy', className = '' }: CardImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <div className={`card-image card-image--missing ${className}`} role="img" aria-label={alt}>
        <span>{alt}</span>
        <small>Imagem indisponível</small>
      </div>
    );
  }

  return (
    <img
      className={`card-image ${className}`}
      src={src}
      alt={alt}
      width={500}
      height={700}
      loading={loading}
      decoding="async"
      onError={() => setFailedSrc(src)}
    />
  );
}
