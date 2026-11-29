/**
 * CSP com o host exato do projeto Supabase (spec 10, F12).
 *
 * O cabeçalho do site (`vercel.json`) é estático e por isso libera `https://*.supabase.co`
 * em `connect-src`, ou seja, qualquer projeto Supabase. No build, com `VITE_SUPABASE_URL`
 * definido, o `index.html` ganha uma segunda política, só com `connect-src`, igual à do
 * cabeçalho mas com o host exato no lugar do curinga. O navegador aplica as duas políticas
 * e só permite o que as duas permitem, então vale o host exato. As outras diretivas
 * continuam só no cabeçalho (uma política em `<meta>` sem elas não restringe mais nada).
 */

/** `connect-src` do cabeçalho, com o curinga do Supabase trocado pelo host do projeto. */
export function exactConnectSrc(headerCsp: string, supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null;
  let origin: string;
  try {
    const url = new URL(supabaseUrl);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co')) return null;
    origin = url.origin;
  } catch {
    return null;
  }
  const directive = headerCsp
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('connect-src '));
  if (!directive || !directive.includes('https://*.supabase.co')) return null;
  return directive.replace('https://*.supabase.co', origin);
}

/** CSP do cabeçalho de todas as páginas, lida de `vercel.json`. */
export function headerCspFrom(vercelJson: string): string {
  const config = JSON.parse(vercelJson) as {
    headers?: { source: string; headers: { key: string; value: string }[] }[];
  };
  const all = config.headers?.find((entry) => entry.source === '/(.*)');
  const csp = all?.headers.find((h) => h.key.toLowerCase() === 'content-security-policy');
  if (!csp) throw new Error('vercel.json: Content-Security-Policy not found');
  return csp.value;
}

/** A `<meta>` inserida logo depois do charset (antes de qualquer script ou estilo). */
export function injectConnectSrcMeta(html: string, policy: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
  const charset = /<meta charset="[^"]*"\s*\/?>/i;
  if (!charset.test(html)) throw new Error('index.html: <meta charset> not found');
  return html.replace(charset, (tag) => `${tag}\n    ${meta}`);
}
