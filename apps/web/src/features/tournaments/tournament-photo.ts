import { TOURNAMENT_PHOTO_LIMITS } from '@ga-deckbuilder/core';

/**
 * Prepara a foto da lista usada (spec 09 §4.1) no navegador, no mesmo espírito da foto de
 * perfil (`account/avatar-image.ts`): orientação certa, sem os metadados do arquivo
 * original (localização, aparelho), porque só os pixels são redesenhados; WebP onde o
 * navegador sabe gerar, senão JPEG. Os limites vêm de `TOURNAMENT_PHOTO_LIMITS` (core),
 * os mesmos da migração do bucket.
 */

export type PhotoProblem = 'type' | 'too-large' | 'unreadable' | 'cant-fit';

export class PhotoError extends Error {
  override readonly name = 'PhotoError';
  constructor(readonly problem: PhotoProblem) {
    super(problem);
  }
}

export interface PreparedPhoto {
  readonly blob: Blob;
  readonly mime: 'image/webp' | 'image/jpeg';
  readonly width: number;
  readonly height: number;
}

/** Tamanho que cabe em `maxSide` mantendo a proporção (nunca amplia). */
export function fitWithin(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Qualidades tentadas em cada tamanho; depois a imagem encolhe 20% e tenta de novo. */
const QUALITIES = [0.85, 0.75, 0.65, 0.5];
const SHRINK = 0.8;
const MIN_SIDE = 600;

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const limits = TOURNAMENT_PHOTO_LIMITS;
  if (!file.type.startsWith('image/')) throw new PhotoError('type');
  if (file.size > limits.maxInputBytes) throw new PhotoError('too-large');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError('unreadable');
  }
  try {
    if (bitmap.width < 1 || bitmap.height < 1) throw new PhotoError('unreadable');
    let size = fitWithin(bitmap.width, bitmap.height, limits.maxSide);
    for (;;) {
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new PhotoError('unreadable');
      // Fundo para imagens com transparência (o JPEG não tem canal alfa).
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      for (const quality of QUALITIES) {
        let blob = await toBlob(canvas, 'image/webp', quality);
        if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', quality);
        if (!blob) throw new PhotoError('unreadable');
        if (blob.size <= limits.targetBytes) {
          return {
            blob,
            mime: blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg',
            ...size,
          };
        }
      }
      if (Math.max(size.width, size.height) <= MIN_SIDE) throw new PhotoError('cant-fit');
      size = fitWithin(size.width, size.height, Math.max(size.width, size.height) * SHRINK);
    }
  } finally {
    bitmap.close();
  }
}
