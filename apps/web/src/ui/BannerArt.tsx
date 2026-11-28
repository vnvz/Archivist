import { useEffect, useRef } from 'react';
import { BrandMark } from './BrandMark';

/**
 * Arte do cartão nas listas de decks e de wantlists: a ilustração da carta
 * recortada para preencher a faixa (sem a moldura nem o canto de custo).
 *
 * A API oficial só tem imagens de 500×700, e a ilustração ocupa ~420 px de
 * largura. Em telas de alta densidade ela é ampliada (~2,5× num celular), e
 * o navegador amplia `<img>` com filtro bilinear, que realça os degraus e a
 * granulação do JPEG. Nesses casos a arte é redesenhada num canvas na
 * resolução física da tela com suavização alta (filtro cúbico), mais limpa.
 *
 * - O `<img>` fica por baixo: carrega sob demanda e é o que aparece se o
 *   canvas não for usado (sem ampliação, ou sem canvas).
 * - O canvas só existe enquanto o cartão está perto da tela (memória: ~1,7 MB
 *   por cartão em DPR 3) e é redesenhado quando o tamanho muda.
 * - O recorte é feito pelo tamanho, sem `transform`: com `transform: scale()`
 *   e `transition` o navegador desenhava a imagem em baixa qualidade.
 *
 * Decorativa: o nome aparece em texto no cartão.
 */

/**
 * Enquadramento (igual ao `.deck-card__art` de styles/deck-list.css): escala 1,24 com
 * origem em 50% 30%. A antiga, 1,18, deixava filetes da moldura nas laterais.
 */
const ZOOM = 1.24;
const ORIGIN_Y = 0.3;
/** `object-position` vertical da ilustração na carta. */
const POSITION_Y = 0.24;
/** Abaixo disto a arte não é ampliada de forma perceptível: o `<img>` basta. */
const UPSCALE_THRESHOLD = 1.05;

export function BannerArt({ imageUrl }: { readonly imageUrl: string | null | undefined }) {
  if (!imageUrl) return <BrandMark className="deck-card__placeholder" />;
  return <SharpArt imageUrl={imageUrl} />;
}

function SharpArt({ imageUrl }: { readonly imageUrl: string }) {
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const img = imgRef.current;
    const canvas = canvasRef.current;
    const banner = img?.parentElement;
    if (!img || !canvas || !banner) return;
    let near = false;

    const clear = () => {
      canvas.width = 0;
      canvas.height = 0;
      canvas.hidden = true;
    };

    const draw = () => {
      if (!near || !img.complete || img.naturalWidth === 0) return clear();
      const bw = banner.clientWidth;
      const bh = banner.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      // Caixa da imagem: o recorte do CSS (124%, deslocada), com object-fit: cover.
      const boxW = bw * ZOOM;
      const boxH = bh * ZOOM;
      const scale = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
      if (bw === 0 || scale * dpr < UPSCALE_THRESHOLD) return clear();
      const ctx = canvas.getContext('2d');
      if (!ctx) return clear();
      canvas.width = Math.round(bw * dpr);
      canvas.height = Math.round(bh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const x = -(ZOOM - 1) * 0.5 * bw + (boxW - dw) * 0.5;
      const y = -(ZOOM - 1) * ORIGIN_Y * bh + (boxH - dh) * POSITION_Y;
      ctx.drawImage(img, x, y, dw, dh);
      canvas.hidden = false;
    };

    const visibility = new IntersectionObserver(
      ([entry]) => {
        near = entry?.isIntersecting ?? false;
        draw();
      },
      { rootMargin: '400px 0px' },
    );
    visibility.observe(banner);
    const resize = new ResizeObserver(() => draw());
    resize.observe(banner);
    img.addEventListener('load', draw);
    // Mudança de densidade (janela levada para outro monitor, zoom do navegador):
    // a consulta vale para a densidade atual, então é renovada a cada mudança.
    let density: MediaQueryList | null = null;
    const onDensity = () => {
      draw();
      watchDensity();
    };
    const watchDensity = () => {
      density?.removeEventListener('change', onDensity);
      density = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      density.addEventListener('change', onDensity);
    };
    watchDensity();

    return () => {
      visibility.disconnect();
      resize.disconnect();
      img.removeEventListener('load', draw);
      density?.removeEventListener('change', onDensity);
      clear();
    };
  }, [imageUrl]);

  return (
    <>
      <img
        ref={imgRef}
        className="deck-card__art"
        src={imageUrl}
        alt=""
        width={500}
        height={700}
        loading="lazy"
        decoding="async"
      />
      <canvas ref={canvasRef} className="deck-card__art-sharp" aria-hidden="true" hidden />
    </>
  );
}
