/**
 * Prepara a foto de perfil no navegador antes de enviar: recorte quadrado no
 * centro, 256×256, já na orientação certa (fotos de celular) e sem os
 * metadados do arquivo original (como localização), porque só os pixels são
 * redesenhados. O resultado é um `data:` URL pequeno (limite do banco:
 * `supabase/migrations/…_user_profiles.sql`).
 */

export const AVATAR_SIZE = 256;
/** Arquivo de entrada: fotos de celular costumam ter poucos MB. */
export const AVATAR_MAX_INPUT_BYTES = 15 * 1024 * 1024;
/** Margem abaixo do limite do banco (150.000 caracteres). */
const MAX_OUTPUT_CHARS = 140_000;

export type AvatarProblem = 'type' | 'too-large' | 'unreadable';

export class AvatarError extends Error {
  override readonly name = 'AvatarError';
  constructor(readonly problem: AvatarProblem) {
    super(problem);
  }
}

export async function avatarFromFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new AvatarError('type');
  if (file.size > AVATAR_MAX_INPUT_BYTES) throw new AvatarError('too-large');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new AvatarError('unreadable');
  }
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    if (side < 1) throw new AvatarError('unreadable');
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new AvatarError('unreadable');
    // Fundo para imagens com transparência (o JPEG não tem canal alfa).
    ctx.fillStyle = '#1f2432';
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );
    for (const quality of [0.85, 0.7, 0.5]) {
      // WebP onde o navegador sabe gerar; senão, JPEG.
      let url = canvas.toDataURL('image/webp', quality);
      if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
      if (url.length <= MAX_OUTPUT_CHARS) return url;
    }
    throw new AvatarError('too-large');
  } finally {
    bitmap.close();
  }
}
