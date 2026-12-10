# Qualidade: medições, acessibilidade e navegadores

> Revisão da Fase 8 (2026-11-14). Números medidos com o build de produção servido localmente
> (`bun run start`), Edge headless. Em rede real os tempos de download serão maiores; os bytes não.

## 1. Testes

| Comando | O que cobre | Resultado (2026-11-14) |
| --- | --- | --- |
| `bun run check` | Type-check, lint, formatação, testes unitários (`bun test`) e build | 262 testes passando |
| `bun run e2e` | Catálogo, decks, importação, exportação, estatísticas, organização e acessibilidade (em português) idiomas (`e2e:i18n`: inglês padrão, sem português sobrando, axe em inglês, troca de idioma) e conforto de uso (`e2e:comfort`: desfazer/refazer, aviso, celular enxuto, atalhos, título da aba, primeiros passos) e wantlist (`e2e:wantlist`: criar, adicionar pelo editor, pelo catálogo e por um deck, versões e observações, imagem e texto, celular) | 44 + 79 + 31 + 22 + 13 + 21 + 38 + 27 + 90 + 28 verificações, todas passando no `bun run dev` e no build estático de produção com CSP (2026-11-16) |
| `bun run e2e:responsive` | Sem rolagem horizontal em 360, 768, 1024 e 1366 px | 30/30 |
| `bun run perf` | Carregamento (ver §2) | — |

Os testes ponta a ponta rodam contra o servidor de desenvolvimento (padrão) ou contra o build de
produção (`E2E_BASE_URL=http://localhost:3000/`), que inclui a Content-Security-Policy; ambos
passam. As esperas usam `waitFor` (`e2e/lib.mjs`) em vez de `page.waitForFunction`, que é
bloqueado pela CSP.

Rejeições não tratadas (2026-12-04, 0.16.1): `e2e/lib.mjs` ignora só o `TargetClosedError` interno
do Playwright 1.49 ao fechar um contexto (`crPage.js`, sem relação com o app); qualquer outra
rejeição não tratada reprova o script em `report.finish()`. O `bun run dev` se reinicia sozinho
quando a versão do `apps/web/package.json` muda (`vite.config.ts`), então o e2e do rodapé não
precisa mais de reinício manual depois de subir a versão.

Na CI (`.github/workflows/ci.yml`, job `e2e`, desde 2026-11-27), depois do `bun run check`, um
subconjunto rápido roda contra o build de produção (`bun run start`, porta 3000) no Chrome do
runner: `e2e:import`, `e2e:decks`, `e2e:export` e `e2e:a11y`. O job espera o servidor
sincronizar o catálogo com a API oficial (até 10 min) e mostra o log do servidor se falhar. A
suíte completa continua local.

## 2. Carregamento (`bun run perf`)

| | Primeira visita (sem cache) | Retorno (recarregar) |
| --- | --- | --- |
| Desktop 1366×900 | 6,6 MB (imagens 5,9 MB, catálogo 641 KB, JS 110 KB, CSS 6 KB); grade em ~190 ms | ~1 KB; grade em ~65 ms |
| Celular 360×740 | 2,1 MB (8 imagens para 4 visíveis); grade em ~150 ms | ~1 KB; grade em ~55 ms |

- O catálogo (4,4 MB em JSON) trafega com gzip (641 KB) e fica no IndexedDB; no retorno, o
  servidor responde 304 pelo `ETag`.
- As imagens oficiais só existem em 500×700 (~125–190 KB) — não há miniatura na API. O
  `loading="lazy"` nativo do Chromium antecipava ~1.250 px e baixava ~3× as imagens visíveis;
  com um `IntersectionObserver` compartilhado (margem de 400 px) a primeira visita caiu de 8,7 para
  6,6 MB no desktop e de 4,0 para 2,1 MB no celular.
- Heap JS após carregar o catálogo: ~22 MB.
- Fonte dos títulos (Cinzel, tema de 2026-11-14): +26 KB (woff2, só o subconjunto latino),
  com cache de 1 ano como os demais arquivos com hash.
- Falhas da API/servidor: com o catálogo em cache o app segue em "modo offline"; sem cache,
  mostra erro com "Tentar novamente" (`e2e:catalog`). Não há service worker: abrir o site sem
  rede depende do cache HTTP do navegador para `index.html` — um possível passo após a publicação.
- Importação: 11.000 linhas coladas são lidas e exibidas na prévia em ~250 ms; acima de 200 KB
  (arquivo ou texto colado) a importação é recusada com aviso.

## 3. Acessibilidade (`bun run e2e:a11y`)

- **axe-core** (devDependency; motor de regras WCAG usado também pelo Lighthouse; não entra no
  app publicado) com as regras WCAG 2.1 A e AA em: importação com prévia, editor (imagens, lista,
  estatísticas), diálogos de versões, Exportar (imagem e Omnidex), detalhes da carta e Organizar,
  lista de decks com filtros e catálogo com filtros — nos temas **claro e escuro** — e na lista
  de decks com o tema trocado pelo botão do cabeçalho. Zero violações.
- Corrigido na revisão: contraste do tema claro (`--accent`, `--ok`, `--warn` agora ≥ 4,5:1 em
  todas as superfícies) e o link "Pular para o conteúdo", que trocava a rota (rotas por hash).
- Teclado: o primeiro Tab mostra "Pular para o conteúdo"; foco visível (`outline` 2 px);
  nos diálogos o foco vai para o diálogo e Esc fecha (testado em `e2e:catalog`).
- Limites: a auditoria automática não substitui teste com leitor de tela; não houve teste com
  NVDA/VoiceOver.

## 4. Segurança

- Sem segredos: a API oficial não exige chave; `.env` fora do git.
- Dados do usuário no navegador (IndexedDB); com conta (opcional), também no Supabase, com RLS
  por conta (`ACCOUNTS.md`). O servidor só lê a API oficial e serve o catálogo.
- Sem `innerHTML`/`dangerouslySetInnerHTML`/`eval`; o React escapa todo texto (nomes e textos de
  cartas, notas, tags).
- Cabeçalhos de segurança e CSP no servidor (ver `DEPLOYMENT.md` §4); entrega de arquivos
  protegida contra caminhos fora do build (testado). `connect-src` libera só a própria origem, a
  API oficial (o service worker guarda as imagens das cartas, `DEPLOYMENT.md` §1.1) e o Supabase.
- Link de compartilhamento (`#/share/…`): o código é lido pelo mesmo parser da importação
  (validado, nunca executado); nomes vindos do link são texto escapado pelo React.
- Foto de perfil: redesenhada no navegador (sem metadados), formato e tamanho conferidos também
  pelo banco (`user_profiles`, RLS).
- Repositório (privado desde 2026-11-19): licença MIT, `SECURITY.md` com relato privado de
  vulnerabilidades pelo formulário de contato do site (tipo "Segurança", enviado por e-mail ao
  mantenedor), *secret scanning* e Dependabot ativos, verificação automática (`ci.yml`) a cada
  push.
- Entrada: decks salvos são validados ao ler (`deck-schema.ts`); importação limitada a 200 KB.
- **Modelo de ameaça (spec 10, 2026-11-29): o cliente nunca é confiável.** O banco valida o
  conteúdo de cada registro e aplica cotas (20 MB e 2.000 registros por conta); os leitores do
  app aplicam os mesmos tetos (`RECORD_LIMITS`) ao que vem do navegador e da nuvem; a página
  pública `/s/:id` refiltra o que publica. Fora de escopo, por decisão: legalidade do deck e
  existência da carta no banco (`ACCOUNTS.md` §10).
- `POST /api/client-error`: só `application/json`, até 20 relatórios por origem e 600 no total por
  minuto. O limite fica **em memória, por instância da função** na Vercel (o mais simples, sem
  banco): várias instâncias somam limites próprios; aceito porque o relatório só vira uma linha de
  log. Atrás da Vercel o IP vem dos cabeçalhos que ela define; fora dela, esses cabeçalhos são
  ignorados (forjáveis).
- CSP: o cabeçalho (`vercel.json`) é estático e libera `https://*.supabase.co`; o build acrescenta
  ao `index.html` uma política só de `connect-src` com o host exato do projeto
  (`apps/web/config/csp.ts`). O navegador aplica as duas, então vale o host exato. Sem
  `VITE_SUPABASE_URL` no build, fica só o cabeçalho.
- `bun audit` (2026-11-14): 1 vulnerabilidade moderada no `minimatch`, só na cadeia do ESLint
  (ferramenta de desenvolvimento, padrões de arquivo nossos). A correção depende de uma nova versão
  do `typescript-eslint`; risco aceito até lá.

### 4.1 Revisão do repositório público (2026-11-18)

Feita ao publicar as contas. Resultado:

- **Segredos:** nenhum no código nem no histórico do git (busca por chaves secretas do Supabase,
  `service_role`, segredos OAuth do Google, tokens do GitHub/Slack/AWS, chaves privadas e URL do
  Deploy Hook). Só `apps/server/.env.example`, sem valores sensíveis. Commits com o e-mail
  anônimo do GitHub (`noreply`).
- **Chave pública do Supabase** (`sb_publishable_…`): vai no JavaScript do site por natureza; não
  está no repositório (vem das variáveis da Vercel). A proteção é o RLS.
- **Banco (conferido pela API pública):** visitante sem login não lê `user_records` (42501), não
  chama `delete_my_account` (42501) e não vê o esquema (OpenAPI exige chave secreta).
- **Workflow do GitHub Actions:** `permissions: {}`, Deploy Hook só via secret, sem gatilhos de
  pull request.
- **Site no ar:** CSP, HSTS (Vercel), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` e
  `Permissions-Policy` presentes.
- **Código:** nenhum `innerHTML`/`eval`/`target=_blank`. Corrigido: o texto de erro que chega na
  URL do retorno do login era exibido como veio (alguém poderia montar um link com uma mensagem
  enganosa); agora o app mostra só mensagens próprias ("cancelado" ou "falhou") e registra o
  detalhe no console.
- **Configuração do Supabase (ação do administrador):** o login por e-mail e senha vinha ativo
  por padrão, com cadastro aberto, embora o site não o use. Isso permitia criar contas e disparar
  e-mails de confirmação pela API pública. Desativar em Authentication → Sign In / Providers →
  Email (ver `ACCOUNTS.md` §3).
- **Limite de gravações por conta:** 300 gravações e 10 MB por minuto, aplicado no banco por
  gatilho (vale também para quem chamar a API direto, sem o site); o app espera e retoma sem
  perder dados (`ACCOUNTS.md` §2.1). A autenticação já tem limite de taxa do próprio Supabase.
  Leituras não têm limite próprio além dos do plano do Supabase.

## 5. Navegadores

| Navegador | Situação |
| --- | --- |
| Edge (Chromium) — Windows | Todos os testes ponta a ponta |
| Chrome | Mesmo motor do Edge; não testado à parte |
| Print & Play (2026-11-24) | Edge headless: carta de 63 × 88 mm medida com mídia de impressão (A4 e Carta) e PDF gerado pelo navegador com 8 páginas para 72 cartas. Impressão real conferida pelo usuário (2026-12-10): Carta com a medida certa; em A4 as cartas só saíram menores com "ajustar à página" ligado. **Pendente:** conferir a impressão em Firefox e Safari |
| Firefox, Safari | **Não testados** (sem os navegadores no ambiente). Recursos usados existem em ambos: `<dialog>`, IndexedDB, `IntersectionObserver`, canvas `toBlob`, `CanvasRenderingContext2D.roundRect` (Firefox ≥ 112, Safari ≥ 16), Web Share com arquivos (Safari; no Firefox o botão "Compartilhar" não aparece) |
