/**
 * Redimensionamento de qualidade para a exportação em imagem.
 *
 * A API oficial só tem imagens de 500×700. Reduzir isso 3–7× num único
 * `drawImage` pula pixels de origem e serrilha (o "pixelado" da grade
 * exportada). Reduzindo pela metade a cada passo, com suavização alta, cada
 * passo usa todos os pixels do anterior: o resultado é limpo em qualquer
 * navegador (não depende de `createImageBitmap` com `resizeQuality`, que tem
 * suporte desigual).
 */

export interface Size {
  readonly w: number;
  readonly h: number;
}

/**
 * Passos da redução: divide por 2 enquanto o tamanho atual for maior que o
 * dobro do destino e termina exatamente no destino (arredondado, mínimo 1).
 * Sem redução (destino maior ou igual à origem), um passo só.
 */
export function planDownscale(srcW: number, srcH: number, dstW: number, dstH: number): Size[] {
  const target = { w: Math.max(1, Math.round(dstW)), h: Math.max(1, Math.round(dstH)) };
  const steps: Size[] = [];
  let w = srcW;
  let h = srcH;
  while (w > target.w * 2 && h > target.h * 2) {
    w = Math.round(w / 2);
    h = Math.round(h / 2);
    steps.push({ w, h });
  }
  steps.push(target);
  return steps;
}

/** Recorte da origem (padrão: a imagem inteira). */
export interface Crop {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function smooth(ctx: CanvasRenderingContext2D) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
}

/**
 * Desenha `source` (ou o recorte) em `dstW`×`dstH` pixels, seguindo
 * `planDownscale` com canvases intermediários e suavização alta.
 */
export function resample(
  source: CanvasImageSource,
  crop: Crop,
  dstW: number,
  dstH: number,
): HTMLCanvasElement {
  let current: CanvasImageSource = source;
  let from: Crop = crop;
  let canvas: HTMLCanvasElement | null = null;
  for (const step of planDownscale(crop.w, crop.h, dstW, dstH)) {
    const next = document.createElement('canvas');
    next.width = step.w;
    next.height = step.h;
    const ctx = next.getContext('2d');
    if (!ctx) break;
    smooth(ctx);
    ctx.drawImage(current, from.x, from.y, from.w, from.h, 0, 0, step.w, step.h);
    current = next;
    from = { x: 0, y: 0, w: step.w, h: step.h };
    canvas = next;
  }
  if (!canvas) throw new Error('canvas 2d indisponível');
  return canvas;
}

/** Tamanho natural de uma imagem carregada (500×700 se o navegador não informar). */
export function naturalSize(img: HTMLImageElement): Size {
  return { w: img.naturalWidth || 500, h: img.naturalHeight || 700 };
}
