import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { exactConnectSrc, headerCspFrom, injectConnectSrcMeta } from './config/csp';

/** Arquivos de `public/` que não entram na casca offline (só servem a outros sites). */
const NOT_PRECACHED = new Set(['og.png']);

/**
 * Gera `dist/sw.js` a partir de `pwa/sw.js`, com a lista exata de arquivos do
 * build (JS, CSS, fontes, `index.html` e o que está em `public/`) e uma versão
 * derivada dela. Cada deploy publica um service worker novo, que guarda só os
 * arquivos daquele deploy. Ver `pwa/sw.js`.
 */
function archivistServiceWorker(): Plugin {
  const publicDir = join(import.meta.dirname, 'public');
  const template = readFileSync(join(import.meta.dirname, 'pwa', 'sw.js'), 'utf8');
  return {
    name: 'archivist-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((file) => !file.endsWith('.map'));
      const pub = readdirSync(publicDir).filter(
        (file) => statSync(join(publicDir, file)).isFile() && !NOT_PRECACHED.has(file),
      );
      // O index.html é emitido pelo Vite depois deste plugin: entra explicitamente.
      const precache = [...new Set([...built, ...pub, 'index.html'])]
        .sort()
        .map((file) => `/${file}`);
      const version = createHash('sha256')
        .update(template)
        .update(precache.join('\n'))
        .digest('hex')
        .slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace("const VERSION = '__VERSION__';", `const VERSION = '${version}';`)
          .replace(
            'const PRECACHE = __PRECACHE__;',
            `const PRECACHE = ${JSON.stringify(precache)};`,
          ),
      });
    },
  };
}

/**
 * Restringe `connect-src` ao host exato do projeto Supabase (ver `config/csp.ts`). Sem
 * `VITE_SUPABASE_URL` no build (contas desligadas), nada muda.
 */
function exactSupabaseCsp(): Plugin {
  let policy: string | null = null;
  return {
    name: 'archivist-csp-supabase-host',
    apply: 'build',
    configResolved(config) {
      const env = loadEnv(config.mode, config.envDir || import.meta.dirname, 'VITE_');
      const header = headerCspFrom(
        readFileSync(join(import.meta.dirname, '..', '..', 'vercel.json'), 'utf8'),
      );
      policy = exactConnectSrc(
        header,
        env['VITE_SUPABASE_URL'] ?? process.env['VITE_SUPABASE_URL'],
      );
    },
    transformIndexHtml(html) {
      return policy ? injectConnectSrcMeta(html, policy) : html;
    },
  };
}

const PACKAGE_JSON = join(import.meta.dirname, 'package.json');
const readRelease = () =>
  (JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as { version: string }).version;

/**
 * Em desenvolvimento, a versão do rodapé (`__APP_RELEASE__`) é lida uma vez, quando o Vite sobe.
 * Ao subir a versão no package.json (toda entrega), o servidor continuava mostrando a anterior e o
 * e2e do rodapé falhava até alguém reiniciar o `bun run dev`. Aqui o Vite se reinicia sozinho
 * quando o número muda (outras edições do package.json não reiniciam nada).
 */
function restartOnReleaseChange(): Plugin {
  return {
    name: 'archivist-restart-on-release-change',
    apply: 'serve',
    configureServer(server) {
      let release = readRelease();
      server.watcher.add(PACKAGE_JSON);
      server.watcher.on('change', (file) => {
        if (join(file) !== PACKAGE_JSON) return;
        let next: string;
        try {
          next = readRelease();
        } catch {
          return; // arquivo no meio da gravação: a próxima mudança resolve
        }
        if (next === release) return;
        release = next;
        server.config.logger.info(`Versão ${next}: reiniciando o servidor de desenvolvimento.`);
        void server.restart();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), archivistServiceWorker(), exactSupabaseCsp(), restartOnReleaseChange()],
  define: {
    // Commit do build, no contexto técnico do formulário de contato (a Vercel informa o commit).
    __APP_VERSION__: JSON.stringify((process.env['VERCEL_GIT_COMMIT_SHA'] ?? 'dev').slice(0, 7)),
    // Versão do site no rodapé (`x.y.z`, ver CHANGELOG.md): fonte única no package.json.
    __APP_RELEASE__: JSON.stringify(readRelease()),
  },
  server: {
    // Em desenvolvimento, `/api` é encaminhado ao servidor Elysia local (apps/server).
    // Ajuste a porta se mudar `PORT` em apps/server/.env.
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    // Fontes sempre como arquivo: o Vite embutia o subconjunto pequeno da Alice (< 4 KB) como
    // `data:`, e a CSP de produção (`font-src 'self'`) bloqueava. Demais assets seguem o padrão.
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
  },
});
