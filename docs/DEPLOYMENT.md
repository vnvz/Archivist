# Publicação

> Estado (2026-12-02): **domínio próprio https://archivist.moe/** (comprado na Porkbun, configurado
> na Vercel como domínio de produção; `www.archivist.moe` redireciona, 308, para o sem `www`). O
> endereço `archivist-ga.vercel.app` **continua ativo**, sem redirecionamento (IndexedDB e service
> worker são por origem).
>
> Histórico (2026-11-18): publicado em https://archivist-ga.vercel.app/ — Vercel (plano Hobby,
> gratuito), projeto `archivist` (repositório `vnvz/Archivist`), sem servidor contínuo (seção 2).
> O endereço antigo, `ga-deckbuilder.vercel.app`, redireciona (308) para o novo, para links já
> compartilhados continuarem funcionando. `archivist.vercel.app` pertence a outro site. Primeiro deploy em
> 2026-11-18, conferido com todos os e2e contra a URL publicada. As opções A e B (seções 3 e 4)
> continuam suportadas para quem quiser hospedar com o servidor Bun.
>
> Na importação, a Vercel detecta `apps/server` e `apps/web` e sugere um projeto com vários
> *services*. **Não usar:** o servidor Elysia depende de processo contínuo e disco (seção 3). Importar
> como projeto único, raiz `./`, preset **Other**; o resto vem do `vercel.json`.

## 1. O que precisa rodar

| Parte | O que é | Precisa de servidor? |
| --- | --- | --- |
| Frontend (`apps/web/dist`) | HTML, JS e CSS estáticos gerados por `bun run build` | Não: qualquer hospedagem de arquivos estáticos |
| Servidor (`apps/server`) | Processo Bun que sincroniza o catálogo com a API oficial a cada 24 h e o entrega em `GET /api/catalog` | Nas opções A e B: processo contínuo com disco gravável. Na Vercel (seção 2) é substituído por uma sincronização no build |

Os decks do usuário ficam **só no navegador** (IndexedDB). O servidor não guarda dados de usuário,
não tem login e não precisa de banco de dados. A API oficial não exige chave, então não há segredos.

## 1.1 App instalável e offline (2026-11-19)

O build gera `dist/sw.js` (service worker) a partir de `apps/web/pwa/sw.js`, com a lista exata
de arquivos daquele build e uma versão derivada dela (plugin em `apps/web/vite.config.ts`), e
publica `manifest.webmanifest` com os ícones (`icon-192.png`, `icon-512.png`,
`icon-maskable-512.png`, gerados por `bun run brand:assets`).

- **Offline:** a casca do app fica guardada na instalação; a navegação tenta a rede e, sem ela,
  abre o `index.html` guardado. O catálogo continua no IndexedDB (como antes) e as imagens de
  cartas já vistas ficam num cache próprio (até 400, ~50 MB). Por isso `connect-src` inclui
  `https://api.gatcg.com`: o service worker baixa as imagens em modo CORS.
- **Atualização:** cada deploy muda o `sw.js` (servido sem cache longo). A versão nova espera e o
  app mostra "Uma nova versão do Archivist está disponível · Atualizar"; não recarrega sozinho
  (a pessoa pode estar editando).
- **Instalar:** Chrome/Edge/Android mostram o botão "Instalar app" na página inicial; no iOS, pelo
  menu Compartilhar → "Adicionar à Tela de Início".
- Sem service worker no `bun run dev`. Testes: `bun run e2e:pwa` contra um build de produção
  (`bun run build:static`, `PORT=4173 bun run preview:static`,
  `E2E_BASE_URL=http://localhost:4173/`).

## 1.2 Verificação automática no GitHub (2026-11-19)

`.github/workflows/ci.yml` roda `bun run check` (type-check, lint, formatação, testes e build) a
cada push e pull request para a `main`, com ações fixadas por commit e permissão só de leitura.
Os testes ponta a ponta continuam locais (precisam do catálogo completo e de um navegador).

## 2. Vercel — site estático com catálogo gerado no deploy (escolhida)

A Vercel não mantém processos rodando nem disco persistente, então o catálogo é sincronizado **no
build**, e não por um servidor:

1. `bun run build:static` gera o frontend (`apps/web/dist`) e roda a mesma sincronização do
   servidor (`syncCatalog`, ~50 s), gravando `dist/catalog/snapshot.json` e `dist/catalog/meta.json`
   (`apps/server/src/build-static-catalog.ts`). Se a API oficial falhar ou devolver um catálogo
   incompleto, o build falha e a Vercel **mantém o deploy anterior** no ar.
2. O `vercel.json` (na raiz):
   - define instalação (`bun install --frozen-lockfile`), build e a pasta publicada;
   - reescreve `/api/catalog` → `/catalog/snapshot.json` e `/api/catalog/meta` →
     `/catalog/meta.json` — o frontend continua igual;
   - aplica a mesma CSP e os mesmos cabeçalhos de segurança da seção 5 e o cache: `/assets/*`
     imutável por 1 ano; o resto (página e catálogo) revalidado a cada acesso. ETag/304 e compressão
     ficam por conta da Vercel.
3. Depois do catálogo, `apps/server/src/build-static-prices.ts` monta os **preços do TCGplayer**
   (TCGCSV, ~115 requisições, ~40 s) e o câmbio (Frankfurter) e grava `dist/prices/snapshot.json`
   e `dist/prices/meta.json`; o `vercel.json` reescreve `/api/prices` e `/api/prices/meta`. Esse
   passo **nunca falha o build**: se o TCGCSV falhar, usa os preços do deploy anterior
   (`PRICES_FALLBACK_URL`, aceitos com menos de 7 dias); sem eles, não grava nada e o app mostra
   "preços indisponíveis". Câmbio que falha deixa os preços só em USD. O log do build mostra a
   cobertura, os sets novos inferidos (com a linha pronta para a tabela) e os sets novos sem
   mapa (`[prices] AVISO: …`). Ver [`PRICES.md`](PRICES.md).
4. `.github/workflows/refresh-catalog.yml` dispara um novo deploy todo dia às 06:17 UTC (e
   manualmente, em *Actions → Atualizar catálogo → Run workflow*) chamando o Deploy Hook da Vercel.

Um teste (`apps/server/test/static-publish.test.ts`) garante que a CSP, os cabeçalhos e as
reescritas do `vercel.json` continuam iguais aos do servidor.

**Verificação local** (o mais próximo possível da Vercel):

```bash
bun run build:static
bun run preview:static                                # aplica vercel.json, porta 3000
E2E_BASE_URL=http://localhost:3000/ bun run e2e      # em outro terminal
```

**Configuração na Vercel (uma vez):**

1. Em vercel.com, entrar com o GitHub → *Add New… → Project* → importar
   `vnvz/Archivist`.
2. *Framework Preset*: **Other**; *Root Directory*: a raiz do repositório. Os comandos vêm do
   `vercel.json` — não é preciso preencher nada. O catálogo não precisa de variáveis de ambiente; as
   das contas e do formulário de contato estão em `ACCOUNTS.md` §3 e na seção 2.1.
3. *Deploy*. O endereço fica em `https://<nome-do-projeto>.vercel.app`.
4. *Settings → Git → Deploy Hooks*: criar um hook (ex.: nome `catalog`, branch `main`) e copiar a
   URL.
5. No GitHub, *Settings → Secrets and variables → Actions → New repository secret*:
   `VERCEL_DEPLOY_HOOK_URL` = a URL do hook. Testar em *Actions → Atualizar catálogo → Run
   workflow* e conferir o novo deploy na Vercel.

**Limitações:**

- Sem `/api/health`: a data da última sincronização está em `/api/catalog/meta` (`generatedAt`) e
  falhas aparecem como deploys com erro no painel da Vercel. Falhas de preço não aparecem como
  erro (o build segue): confira o log do build (`[prices]`) ou `/api/prices/meta`
  (`tcgcsvUpdatedAt`).
- O GitHub desativa workflows agendados após 60 dias sem atividade no repositório; se isso
  acontecer, basta reativá-lo na aba *Actions*.
- O plano Hobby da Vercel é para uso não comercial.
- Cada push no `main` também gera um deploy (e uma sincronização) — o comportamento padrão da
  Vercel.
- A Vercel instala o Bun pela própria imagem de build (detecta o `bun.lock`). Se a versão
  disponível lá for antiga demais para o `bun.lock`, o log do build mostrará o erro na instalação.

**Prévia do link e ícones:** `index.html` declara as meta tags Open Graph/Twitter com a imagem
`https://archivist.moe/og.png` (URL absoluta, exigida pelas redes sociais). Se o
endereço do site mudar, atualize `og:url` e `og:image`. As imagens são geradas por
`bun run brand:assets`.

## 2.1 Formulário de contato na Vercel (2026-11-19)

O formulário de contato (`docs/ARCHITECTURE.md` §5.11) é uma função serverless:
`api/feedback.ts`, no runtime Bun da Vercel (`"bunVersion": "1.x"` no `vercel.json`). O resto
continua estático, exceto `api/share-page.ts` (links curtos) e `api/client-error.ts`.

**Relatórios de erro (2026-11-27):** `api/client-error.ts` não precisa de configuração nem de
variável de ambiente. Para ver os erros do site em produção: painel da Vercel → projeto → Logs,
filtrando por `client-error` (cada relatório é uma linha JSON com tipo, mensagem, arquivo e
linha, rota, versão, idioma e navegador). O tempo de retenção é o do plano da Vercel. Desde a
0.14.2 a função só aceita `application/json` e limita os envios por origem (spec 10,
`QUALITY.md` §4).

**Validação no servidor (0.14.2):** antes do deploy, aplique a migração
`20261129000000_server_side_validation.sql` na ordem de `ACCOUNTS.md` §10.4 (diagnóstico antes,
verificação depois). A CSP do build usa `VITE_SUPABASE_URL` (já configurada na Vercel) para
restringir `connect-src` ao host exato do projeto.

**Configuração (uma vez):**

1. No Supabase, *SQL Editor*: rodar `supabase/migrations/20261119000000_feedback.sql`.
2. *Project Settings → API Keys*: copiar uma **secret key** (`sb_secret_…`). Ela ignora o RLS:
   fica só nas variáveis da Vercel, nunca no código nem com prefixo `VITE_`.
3. Gerar o sal: `bun -e "console.log(crypto.randomUUID() + crypto.randomUUID())"`.
4. Para receber os relatos por e-mail: criar conta em resend.com **com o e-mail que vai receber os
   relatos** e gerar uma API key (*API Keys → Create*, permissão *Sending access*).
5. Na Vercel, *Settings → Environment Variables* (Production e Preview): `SUPABASE_URL`,
   `SUPABASE_SECRET_KEY`, `FEEDBACK_ORIGIN_SALT`, `RESEND_API_KEY`, `FEEDBACK_EMAIL` (o nome antigo
   `FEEDBACK_SECURITY_EMAIL` continua aceito). Fazer um novo deploy.
6. Conferir num deploy de **preview** antes de ir para a `main`: enviar um relato de cada tipo
   pelo site e ver as linhas em *Table Editor → feedback* e um e-mail por relato. Os
   logs da função ficam em *Vercel → Deployments → Functions*.

**Ler os relatos:** Supabase → *Table Editor → feedback* (coluna `status` para marcar `read`/
`done`). Os contadores do limite (`feedback_rate`) se apagam sozinhos após 2 dias.

## 2.2 Tierlists: migração antes do deploy da 0.9.0 (2026-11-24)

A 0.9.0 sincroniza tierlists com a conta (novo `kind` `'tierlist'` em `user_records`). Antes do
deploy, no Supabase, *SQL Editor*: rodar
`supabase/migrations/20261124000000_user_records_tierlist.sql` (amplia o `check` de `kind`). Versões
antigas do app continuam funcionando com a migração aplicada (ignoram o tipo novo). Sem a
migração, quem estiver conectado vê erro de sincronização ao criar uma tierlist. Detalhes em
`docs/ACCOUNTS.md` §7.

## 2.3 Links curtos com prévia (0.10.0, 2026-11-24)

1. No Supabase, *SQL Editor*: rodar `supabase/migrations/20261124000100_shared_links.sql` (tabela,
   função `get_shared_link`, bucket `share-previews` e regras do Storage) e depois
   `20261124000200_shared_links_grants.sql` (privilégios da tabela para quem está logado; sem ela,
   criar um link falha com "permission denied", como aconteceu na 0.10.0). Em *Storage*, conferir o
   bucket público com o limite de 400 KB e só `image/jpeg`; se o limite não tiver entrado pelo SQL,
   ajustar no painel.
2. Na Vercel, *Environment Variables*: `SUPABASE_URL` (já existe pelo formulário de contato) e
   `SUPABASE_PUBLISHABLE_KEY` (o mesmo valor de `VITE_SUPABASE_PUBLISHABLE_KEY`). A função também
   aceita os nomes `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY`. Sem elas, `/s/:id` responde
   503.
3. O `vercel.json` já tem a função `api/share-page.ts`, a reescrita `/s/:id` e cabeçalhos próprios
   para `/s/(.*)` (`Cache-Control` com `s-maxage` e `X-Robots-Tag: noindex`), depois da regra
   geral. **Conferir no deploy:** se a ordem das regras de `headers` da Vercel aplica esses valores
   por cima dos da regra geral (`curl -I https://<site>/s/<id>`).
4. Depois do deploy: colar um link real no Discord, WhatsApp, Telegram e X e registrar o resultado
   em `docs/IMPORT-EXPORT.md` §3.2.

Na opção A (servidor Bun único, §3) a rota `/s/:id` não existe: o handler está pronto em
`apps/server/src/share/`, mas só foi ligado à Vercel.

## 2.4 Log de torneios (0.13.0, 2026-11-27)

Antes do deploy, no Supabase, *SQL Editor*, nesta ordem:

1. `supabase/migrations/20261127000000_user_records_tournament.sql` (amplia o `check` de `kind`).
2. `supabase/migrations/20261127000100_tournament_photos.sql` (bucket privado `tournament-photos`,
   função `tournament_photo_upload_allowed` e as quatro políticas).

Conferir no painel: em *Storage*, o bucket **privado** com limite de 1 MB e só `image/webp` e
`image/jpeg` (se não entrou pelo SQL, ajustar ali); em *Storage → Policies*, as quatro políticas
`tournament-photos: …`; com dois usuários, um não lê nem apaga a foto do outro e `anon` não lê nada.
Sem as migrações, quem está conectado vê erro de sincronização ao criar um torneio e as fotos ficam
pendentes no aparelho. Detalhes em `docs/ACCOUNTS.md` §9.

## 2.5 Painel de administração e contagens de uso (0.14.0, 2026-11-28)

`api/usage.ts` (contagens anônimas) e o painel `#/admin` (`docs/ADMIN.md`). Reaproveitam as
variáveis do formulário de contato (§2.1): `SUPABASE_URL`, `SUPABASE_SECRET_KEY` e
`FEEDBACK_ORIGIN_SALT`. Sem elas, `/api/usage` responde 204 e nada é contado (a função avisa no log).

**Antes do deploy da 0.14.0:**

1. No Supabase, *SQL Editor*: rodar `supabase/migrations/20261128000000_usage_and_admin.sql`
   (depende da `20261119000000_feedback.sql`).
2. Cadastrar o administrador (troque o e-mail pelo da conta que entra com Google/Discord):
   `insert into public.admins (user_id, note) select id, 'owner' from auth.users where email = '…';`
3. Deploy. Conferir em `docs/ADMIN.md` §6.

`USAGE_ENABLED=false` desliga a coleta sem novo código.

**Link do painel no menu da conta (0.15.1, 2026-12-04):** no *SQL Editor*, rodar
`supabase/migrations/20261204000000_am_i_admin.sql` (depende da `20261128000000_usage_and_admin.sql`)
e depois `supabase/checks/20261204_am_i_admin_tests.sql` (todos os casos "ok"; nada fica gravado).
A ordem em relação ao deploy não importa: sem a função, o app só não mostra o link.

## 2.6 Conector MCP (3.0.0, 2026-12-17)

Passo a passo em [`MCP.md`](MCP.md) §6: migração `20261217000000_connected_apps_read_only.sql`
**antes** de ligar o servidor OAuth no Supabase (*Authentication → OAuth Server*, *Authorization
Path* `/oauth/consent`, registro dinâmico ligado). Na Vercel, as variáveis dos links curtos
(§2.3) bastam; o `vercel.json` já tem a função `api/mcp.ts` e as reescritas `/mcp`,
`/.well-known/oauth-protected-resource[/mcp]` e `/oauth/consent` (→ `index.html`). Só existe na
Vercel: o servidor Bun (opções A e B) e a prévia local não montam `/mcp`.

## 3. Opção A — um único serviço (com servidor Bun)

O servidor também entrega o frontend. Um processo, uma URL, sem CORS.

```bash
bun install
bun run start        # = bun run build + servidor com WEB_DIST_PATH=../web/dist
```

Equivale a, dentro de `apps/server`: `WEB_DIST_PATH=../web/dist bun src/index.ts`.

Requisitos do provedor: rodar Bun ≥ 1.2 (ou um contêiner com Bun), uma porta HTTP (`PORT`) e um
disco que preserve `CATALOG_SNAPSHOT_PATH` entre reinicializações — sem disco persistente o app
funciona, mas cada reinício refaz a sincronização (~50 s, com o catálogo indisponível nesse tempo).
HTTPS fica a cargo do provedor ou de um proxy reverso.

## 4. Opção B — frontend estático + API separada

1. Publique a API (servidor sem `WEB_DIST_PATH`) em, por exemplo, `https://api.exemplo.com`, com
   `CORS_ORIGIN=https://deck.exemplo.com`.
2. Gere o frontend apontando para ela e publique `apps/web/dist` em qualquer hospedagem estática:

   ```bash
   VITE_SERVER_URL=https://api.exemplo.com bun run build
   ```

Na hospedagem estática, configure os mesmos cabeçalhos da opção A (seção 5): a CSP precisa
incluir a origem da API em `connect-src`. O app usa rotas por hash (`#/decks`), então não é preciso
regra de reescrita de URLs.

## 5. Segurança e cache (opção A, aplicados pelo servidor)

| Cabeçalho | Valor |
| --- | --- |
| `Content-Security-Policy` (HTML) | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://api.gatcg.com; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` (todas as respostas) |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `DENY` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |
| `Cache-Control` | `index.html`: `no-cache`; `/assets/*` (nomes com hash): `public, max-age=31536000, immutable`; demais: 1 h; `/api/catalog` e `/api/prices`: `no-cache` + `ETag` (304 quando não mudou) |

`style-src 'unsafe-inline'` é necessário porque o React aplica estilos pelo atributo `style`
(barras de estatísticas, proporção da prévia da imagem); scripts continuam restritos à origem.
Todos os testes ponta a ponta passam com essa política (`E2E_BASE_URL=http://localhost:3000/`).

Arquivos de texto são comprimidos com gzip; o catálogo é pré-comprimido pelo servidor.

## 6. Variáveis de ambiente (`apps/server/.env.example`)

| Variável | Padrão | Uso |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP |
| `CATALOG_REFRESH_HOURS` | `24` | Intervalo entre sincronizações com a API oficial |
| `CATALOG_SNAPSHOT_PATH` | `./data/catalog-snapshot.json` | Onde o catálogo é salvo |
| `CATALOG_SYNC_CONCURRENCY` | `4` | Requisições simultâneas à API oficial na sincronização |
| `PRICES_ENABLED` | `true` | `false`: nada é baixado do TCGCSV/Frankfurter e `/api/prices` responde 503 (servidor) ou não é gerado (build) |
| `PRICES_REFRESH_HOURS` | `24` | Idade a partir da qual o servidor consulta o TCGCSV de novo (só baixa se o `last-updated.txt` mudou) |
| `PRICES_SNAPSHOT_PATH` | `./data/prices-snapshot.json` | Onde os preços são salvos; o relatório do casamento fica ao lado (`prices-report.json`) |
| `PRICES_FALLBACK_URL` (build) | `https://archivist.moe/api/prices` | Preços do deploy anterior, usados se o TCGCSV falhar no build; vazio = sem reserva |
| `WEB_DIST_PATH` | vazio | Pasta do build do frontend (opção A); vazio = só API |
| `CORS_ORIGIN` | vazio | Origem do frontend em outro domínio (opção B); vazio = sem CORS |
| `VITE_SERVER_URL` (build do web) | vazio | URL da API quando ela está em outro domínio (opção B) |
| `VITE_SUPABASE_URL` (build do web) | vazio | Projeto Supabase das contas; vazio = sem contas ([`ACCOUNTS.md`](ACCOUNTS.md)) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` (build do web) | vazio | Chave pública do projeto Supabase |
| `SUPABASE_URL` (servidor/função) | vazio | Projeto Supabase onde os relatos do formulário de contato são gravados (§2.1) |
| `SUPABASE_SECRET_KEY` (servidor/função) | vazio | Chave **secreta** do Supabase. Nunca com prefixo `VITE_` |
| `FEEDBACK_ORIGIN_SALT` (servidor/função) | vazio | Segredo (≥ 16 caracteres) do HMAC que identifica a origem sem guardar o IP |
| `RESEND_API_KEY` (servidor/função) | vazio | Opcional: cada relato também vai por e-mail |
| `FEEDBACK_EMAIL` (servidor/função) | vazio | Destinatário desses e-mails (o da conta do Resend, sem domínio próprio). Aceita também o nome antigo `FEEDBACK_SECURITY_EMAIL` |
| `FEEDBACK_EMAIL_FROM` (servidor/função) | `Archivist <onboarding@resend.dev>` | Remetente |
| `USAGE_ENABLED` (servidor/função) | `true` | `false`: nada é contado e `/api/usage` responde 204 (§2.5) |

Sem as três primeiras do formulário, `/api/feedback` responde 503 e o app avisa que o formulário
está indisponível (o resto funciona normalmente).

## 7. Checklist antes de publicar

- [ ] `bun run check` passa.
- [ ] `bun run build:static`, `bun run preview:static` e, em outro terminal,
      `E2E_BASE_URL=http://localhost:3000/ bun run e2e` (todos os testes contra o build estático).
- [ ] Testar no navegador do celular e, se possível, em Firefox e Safari (só o Edge foi testado).
- [ ] Depois do primeiro deploy: abrir a URL, conferir o catálogo e o Deploy Hook (seção 2).
- [ ] Definir a URL final e, então, o compartilhamento por link.
