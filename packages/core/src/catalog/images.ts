/**
 * URL absoluta de uma imagem a partir do caminho relativo informado pela API
 * (ex.: `/cards/images/abc.jpg`) e da URL base registrada no snapshot
 * (`snapshot.source.baseUrl`).
 */
export function resolveImageUrl(baseUrl: string, imagePath: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  const path = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  return `${base}${path}`;
}
