/** Leitura mínima do `vercel.json` (prévia local e testes de coerência). */

export interface VercelConfig {
  readonly outputDirectory: string;
  readonly buildCommand: string;
  readonly rewrites: readonly { readonly source: string; readonly destination: string }[];
  readonly headers: readonly {
    readonly source: string;
    readonly headers: readonly { readonly key: string; readonly value: string }[];
  }[];
}

export async function loadVercelConfig(path: string): Promise<VercelConfig> {
  return (await Bun.file(path).json()) as VercelConfig;
}

/** Caminho fixo (`/api/catalog`) ou prefixo com curinga final (`/assets/(.*)`). */
export function matchesSource(source: string, pathname: string): boolean {
  if (source.endsWith('(.*)')) return pathname.startsWith(source.slice(0, -4));
  return pathname === source;
}
