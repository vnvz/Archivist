# Contas e sincronização

> Estado: **implementado (2026-11-18)**, aguardando a configuração do projeto Supabase e dos
> provedores (seção 3) para funcionar no site publicado. Sem essa configuração o site funciona
> como antes, só com armazenamento local, e o botão de conta não aparece.

## 1. O que é

- **Conta opcional.** Sem conta, tudo continua salvo só no navegador (IndexedDB), como sempre.
- **Login sem senha**, pelo Google ou pelo Discord (OAuth). O app não guarda nem vê senhas; o
  Supabase cuida do login, dos tokens e da sessão.
- **Com conta**, decks e wantlists sincronizam entre dispositivos. No primeiro login, o que já
  estava no navegador sobe para a conta automaticamente (decisão de projeto, 2026-11-18).
- **Local-first:** o app lê e grava sempre no navegador; a sincronização copia nos dois sentidos
  em segundo plano. Funciona offline e sincroniza quando a conexão volta.
- **Sair** mantém os dados no navegador (só encerra a sessão neste navegador).

Escolhas (decididas pelo mantenedor em 2026-11-18): Supabase (Google e Discord nativos, Postgres
com regras de acesso por usuário, plano gratuito; o site continua estático na Vercel), conta
opcional, envio automático dos dados locais no primeiro login.

## 2. Como funciona

### 2.1 Dados na nuvem

Tabela `public.user_records` (`supabase/migrations/20261118000000_user_records.sql`): uma linha
por deck ou wantlist, com o mesmo JSON guardado no navegador.

| Coluna | Uso |
| --- | --- |
| `user_id` | Dono (`auth.uid()`), preenchido pelo banco |
| `kind`, `id` | `deck`, `wantlist`, `tierlist`, `tournament` ou `binder` e o id do registro (chave: `user_id, kind, id`) |
| `data` | O registro (JSON com `schemaVersion`); `null` quando excluído |
| `deleted` | Marca de exclusão, para a exclusão chegar aos outros dispositivos |
| `version` | Incrementada **pelo banco** a cada gravação (gatilho) |

- **Segurança:** RLS ligado; cada conta só lê e altera as próprias linhas. Visitantes sem login
  não têm acesso. A chave pública do projeto vai no JavaScript do site (é pública por natureza);
  quem protege os dados são as regras do banco.
- **Limites contra abuso:** até 2.000 registros por conta, 1 MB por registro (um deck grande tem
  poucas dezenas de KB) e, a partir da 0.14.2, **20 MB por conta** e validação do conteúdo pelo
  próprio banco (§10).
- **Limite de gravações:** até **300 gravações e 10 MB por minuto** por conta
  (`supabase/migrations/20261118000200_write_rate_limit.sql`; janela fixa de 1 minuto, contada no
  banco numa tabela que os clientes não enxergam). O caso legítimo mais pesado é o primeiro login,
  que envia de uma vez tudo o que estava no navegador. Acima do limite o banco recusa
  (`hint = 'rate_limited'`); o app mostra "Muitas alterações em pouco tempo", mantém tudo no
  navegador e tenta de novo depois de ~1 minuto, continuando de onde parou.
- **O que fica guardado da pessoa:** id da conta, nome e e-mail (vindos do provedor, na tabela de
  usuários do Supabase) e os registros do app (decks, wantlists, tierlists, torneios e binders). Nada
  mais.

### 2.2 Sincronização (`packages/core/src/sync/`)

O motor é puro (sem rede nem banco) e testado em `sync.test.ts`. Cada registro tem a `revision`
local (já existente, sobe a cada gravação neste navegador) e a `version` da nuvem. A **base**
(object store `syncBases` do banco do navegador, versão 3, por conta) guarda as duas como estavam
na última sincronização. Comparando com ela:

| Mudou só aqui | Mudou só na nuvem | Mudou dos dois lados |
| --- | --- | --- |
| Envia (`update ... where version = base`) | Baixa e grava localmente | Compara o conteúdo: igual → só atualiza a base; diferente → **conflito** |

- **Conflito:** nenhuma versão é descartada. A versão da nuvem vira uma cópia local
  ("Nome (outro dispositivo)"), enviada como registro novo, e a deste navegador segue no id
  original. O painel da conta avisa quantos conflitos houve.
- **Edição vence exclusão:** se um lado excluiu e o outro editou, o registro volta.
- **Registros ilegíveis** (corrompidos ou gravados por uma versão mais nova do app) nunca são
  enviados nem substituídos; um registro da nuvem que este app não entende fica onde está.
- **Edição durante a sincronização:** a gravação local exige a revisão lida; se o usuário alterou
  o registro nesse meio tempo, aquele registro fica para a próxima rodada.
- **Bases por conta:** entrar com outra conta neste navegador envia os dados locais para ela
  (como um primeiro login).

### 2.3 Quando sincroniza (`apps/web/src/account/account.ts`)

- Ao entrar e ao abrir o app com sessão salva.
- 2 s depois de cada alteração local (junta edições seguidas).
- Ao voltar para a aba, ao reconectar e a cada 5 minutos com a página visível.
- Em "Sincronizar agora", no menu da conta.
- Falhas tentam de novo após 15 s, 1 min e 5 min. Sem conexão, o estado vira "Sem conexão".
- Uma aba por vez (Web Locks), para duas abas não gerarem conflito falso.

O cliente do Supabase (~60 KB comprimido) é carregado sob demanda: só quando há sessão salva,
retorno do login na URL ou um clique em "Entrar". Quem não usa conta não baixa nada a mais.

### 2.4 Login

Fluxo OAuth com PKCE: "Continuar com Google/Discord" → provedor → Supabase → volta para a raiz do
site com `?code=`; o cliente troca o código pela sessão, a URL é limpa e o app reabre a tela de
onde a pessoa saiu. A sessão fica no `localStorage` (`archivist-auth`) e é renovada sozinha.

### 2.5 Excluir a conta

Menu da conta → **Excluir conta…** → diálogo que explica o que é apagado, oferece **apagar também
os decks e wantlists deste navegador** (desmarcado por padrão) e só libera o botão depois de a
pessoa marcar "Entendo que isso não pode ser desfeito".

- O app chama a função `delete_my_account()` do banco
  (`supabase/migrations/20261118000100_delete_my_account.sql`). Ela roda com privilégios elevados,
  não recebe parâmetros e apaga só a conta de quem chama (`auth.uid()`): linhas de `user_records`,
  identidades e sessões. O navegador não tem como apagar outra conta.
- Roda sob a mesma trava da sincronização (nenhuma aba enviando dados ao mesmo tempo). Em caso de
  falha nada é apagado, a mensagem explica o motivo (sem conexão, função não instalada no banco,
  erro do servidor) e a sincronização volta a funcionar.
- Depois: esquece as bases da conta neste navegador, encerra a sessão e mostra o resultado.
  Outros dispositivos saem da conta quando a sessão deles expira (até cerca de 1 hora); até lá,
  as tentativas de envio falham sem efeito.

### 2.6 Perfil: provedor e foto (2026-11-19)

- **"Conectado com …"** mostra o provedor do **último login** (`account/user.ts`): uma conta pode
  ter Google e Discord ligados (mesmo e-mail verificado) e o Supabase guarda em
  `app_metadata.provider` só o primeiro; vale a identidade com o `last_sign_in_at` mais novo.
- **Foto de perfil** (opcional; menu da conta → Adicionar/Trocar/Remover foto). Preparada no
  navegador (`account/avatar-image.ts`): recorte quadrado central, 256×256, orientação correta,
  sem metadados do arquivo original (como localização); WebP (JPEG onde não houver), ~4–20 KB.
  Guardada na tabela privada `user_profiles`
  (`supabase/migrations/20261118000300_user_profiles.sql`) como `data:` URL: só a própria conta lê
  e altera (RLS), formato e tamanho conferidos pelo banco, sai junto com a conta. Sem serviço de
  arquivos novo e sem liberar outros domínios na CSP (`img-src` já aceita `data:`).
- Cópia local da foto (`localStorage`) para aparecer na hora; apagada ao sair e ao excluir a conta.
- Sem foto, o avatar é a inicial do nome. A foto do Google/Discord não é usada (exigiria liberar
  os domínios deles na CSP).

## 3. Configuração (passo a passo)

Precisa ser feito uma vez, por quem administra o site. Anote o **Project URL** do Supabase do
passo 1: ele aparece nos passos 4 e 5 como `https://SEU-PROJETO.supabase.co`.

### 1. Projeto no Supabase

1. Crie uma conta em <https://supabase.com> e um projeto novo (nome `archivist`; região
   **South America (São Paulo)**; guarde a senha do banco, mas o app não a usa).
2. Em **Project Settings → API Keys**, copie a **Publishable key** (`sb_publishable_...`; a
   antiga "anon key" também serve). Em **Project Settings → Data API**, copie o **Project URL**.

### 2. Tabela e regras de acesso

1. No painel do projeto, abra **SQL Editor → New query**.
2. Cole todo o conteúdo de `supabase/migrations/20261118000000_user_records.sql` e clique
   **Run**. Deve aparecer "Success. No rows returned".
3. Repita (nova query) com `supabase/migrations/20261118000100_delete_my_account.sql`, que
   permite a cada pessoa excluir a própria conta pelo site (§2.5), e depois com
   `supabase/migrations/20261118000200_write_rate_limit.sql` (limite de gravações por minuto,
   §2.1), `supabase/migrations/20261118000300_user_profiles.sql` (foto de perfil, §2.6) e
   `supabase/migrations/20261124000000_user_records_tierlist.sql` (tierlists, a partir da 0.9.0)
   e `supabase/migrations/20261124000100_shared_links.sql` (links curtos com prévia, a partir da
   0.10.0).
4. Em **Table Editor**, confira a tabela `user_records` com o selo **RLS enabled**; em
   **Database → Functions**, a função `delete_my_account`.

Cada arquivo novo em `supabase/migrations/` precisa ser rodado uma vez, na ordem dos nomes.
Para a validação no servidor (0.14.2) há um passo antes e um depois: ver §10.4.

### 3. Endereços permitidos para o retorno do login

Em **Authentication → URL Configuration**:

- **Site URL:** `https://archivist.moe` (domínio oficial desde 2026-12-02)
- **Redirect URLs** (mantenha o endereço antigo durante a transição e acrescente o novo):
  - `https://archivist.moe`
  - `https://archivist.moe/**`
  - `https://archivist-ga.vercel.app/**` (antigo, ainda ativo)
  - `http://localhost:5173/**` (para testar no computador com `bun run dev`)

### 4. Login com Google

1. Em <https://console.cloud.google.com>, crie um projeto (ex.: `Archivist`).
2. **Google Auth Platform → Branding** (ou "Tela de permissão OAuth"): nome do app `Archivist`,
   e-mail de suporte, logo opcional. Em **Authorized domains**, adicione `supabase.co`,
   `archivist.moe` e (durante a transição) `vercel.app`.
3. **Audience:** tipo **External**. Depois de testar, clique **Publish app** (sem isso só os
   e-mails cadastrados como teste conseguem entrar). Como o app só pede nome e e-mail
   (`openid`, `email`, `profile`), a publicação não exige verificação do Google.
4. **Clients → Create client:** tipo **Web application**.
   - **Authorized JavaScript origins:** `https://archivist.moe`,
     `https://archivist-ga.vercel.app` (antigo, durante a transição) e
     `http://localhost:5173`
   - **Authorized redirect URIs:** `https://SEU-PROJETO.supabase.co/auth/v1/callback`
5. Copie o **Client ID** e o **Client secret**. No Supabase, **Authentication → Sign In /
   Providers → Google**: ative, cole os dois e salve.

### 5. Login com Discord

1. Em <https://discord.com/developers/applications>, **New Application** → `Archivist`.
2. **OAuth2 → Redirects → Add Redirect:** `https://SEU-PROJETO.supabase.co/auth/v1/callback` e
   salve.
3. Copie o **Client ID** e, em **Client Secret**, clique **Reset Secret** e copie.
4. No Supabase, **Authentication → Sign In / Providers → Discord**: ative, cole os dois e salve.

### 5b. Desativar o login por e-mail e senha

O Supabase cria o projeto com o login por **e-mail e senha** ativo e com o cadastro aberto. O
Archivist não usa esse login, mas, ativo, qualquer pessoa pode criar contas e disparar e-mails de
confirmação pela API pública, usando a chave publicável que vai no site.

Em **Authentication → Sign In / Providers → Email**, desligue **Enable Email provider** e salve.
Isso não afeta quem entra com Google ou Discord. Para conferir, a resposta de
`https://SEU-PROJETO.supabase.co/auth/v1/settings` (com o cabeçalho `apikey`) deve mostrar
`"email":false`.

### 6. Variáveis na Vercel

Em **Vercel → projeto archivist → Settings → Environment Variables**, crie (marque Production e
Preview):

| Nome | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL (`https://SEU-PROJETO.supabase.co`) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key (`sb_publishable_...`) |

Depois, **Deployments → ⋯ → Redeploy** (as variáveis entram no build). A CSP do site já libera
`https://*.supabase.co`.

### 7. No computador (opcional)

Crie `apps/web/.env.local` (ignorado pelo git) com as mesmas duas variáveis e rode `bun run dev`.

### 8. Conferir

1. Abra o site → **Entrar** → Google. Volta para o site com a inicial do nome no canto.
2. Abra o menu da conta: "Sincronizado às HH:MM".
3. No Supabase, **Table Editor → user_records**: os decks e wantlists aparecem.
4. Abra o site em outro navegador ou no celular, entre com a mesma conta e confira os decks.
5. Repita com o Discord.

## 4. Testes

- `packages/core/src/sync/sync.test.ts`: motor (dois dispositivos, edição, exclusão, conflito,
  edição × exclusão, registros ilegíveis, edição durante o download, bases por conta).
- `apps/web/test/sync-base-store.test.ts`: banco do navegador versão 2 → 3 sem perder decks;
  bases por conta; sincronização entre dois IndexedDB.
- `e2e/account.e2e.mjs` (`bun run e2e:account`): sobe o Vite com uma configuração fictícia e
  simula a API do Supabase na rede do navegador (sessão salva + tabela em memória com a mesma
  regra de versão). Cobre: sem configuração não há botão; sem conta o cliente não é carregado;
  primeiro login envia os decks; outro dispositivo recebe; "Sincronizar agora"; sair mantém os
  dados; celular; excluir a conta (botão bloqueado até confirmar, falha sem apagar nada quando a
  função não existe, exclusão apagando nuvem, sessão e, se marcado, os dados do navegador);
  limite de gravações (aviso, nada perdido, retomada). **Não cobre** o redirecionamento real para Google/Discord (conferir à mão,
  seção 3, passo 8). Pulado quando `E2E_BASE_URL` aponta para outro servidor.

## 5. Privacidade e termos

Páginas estáticas, em inglês e português, sem scripts: `apps/web/public/privacy.html` e
`terms.html` (publicadas em `/privacy.html` e `/terms.html`, com links no rodapé do app e no
painel de login). Exigidas pelo Google para publicar o login. Descrevem exatamente o que a seção
2.1 lista; **atualize-as junto** se os dados guardados ou os serviços usados mudarem. A exclusão
da conta é feita pelo próprio app (§2.5); o formulário de contato do app (`/#/feedback`,
`docs/ARCHITECTURE.md` §5.11) fica como canal para os demais pedidos e para quem não consegue
mais entrar (nesse caso: Supabase → Authentication → Users → excluir o usuário; as linhas dele
saem junto, `on delete cascade`). O repositório é privado desde 2026-11-19, então as páginas não
apontam mais para ele.

## 6. Pendências e limites

- Sincronização por consulta (não em tempo real): outro dispositivo vê a alteração ao voltar para
  a aba, a cada 5 minutos ou em "Sincronizar agora".
- O plano gratuito do Supabase pausa projetos sem uso por 7 dias (reativação manual no painel).

## 7. Tierlists (2026-11-24, versão 0.9.0)

- Novo `kind` `'tierlist'` em `user_records` (migração
  `supabase/migrations/20261124000000_user_records_tierlist.sql`). As tierlists contam no mesmo
  limite de 2000 registros por conta.
- **Compatibilidade com versões antigas do app:** cada coleção só vê os cabeçalhos do próprio tipo
  (`syncAll` filtra por `kind`); um app anterior à 0.9.0 ignora as linhas `tierlist`, sem baixar
  nem apagar. Coberto por teste em `core/sync/sync.test.ts`.
- **Ordem de publicação:** aplicar a migração **antes** do deploy da 0.9.0. Sem ela, o banco
  recusa o envio de uma tierlist e cada rodada de sincronização termina com erro (nada se perde no
  navegador).
- Excluir a conta com "apagar também deste navegador" apaga as tierlists locais junto.

## 8. Links curtos com prévia (2026-11-24, versão 0.10.0)

Migrações `supabase/migrations/20261124000100_shared_links.sql` e
`20261124000200_shared_links_grants.sql`. A segunda corrige a primeira (0.10.1): com RLS, a role
`authenticated` ainda precisa dos privilégios da tabela (`grant`), como em `user_records` e
`user_profiles`; sem eles o banco recusa tudo com "permission denied" (código 42501) antes de
avaliar as políticas. O e2e simulado não pega esse tipo de falha: conferir no banco real.

- **Tabela `shared_links`:** `id` (10 caracteres base62, gerado no banco a partir de
  `gen_random_uuid()`, com nova tentativa em colisão), `user_id`, `kind` (`'deck'`), `record_id`
  (deck de origem), `code` (GADB1, até 20 000 caracteres), `title` (até 120), `description` (até
  300), `image_path`, datas. RLS: cada conta lê, cria, altera e apaga só as próprias linhas;
  nenhuma política para `anon`. Dono, id e datas controlados por gatilho.
- **Limites:** até 200 links por conta (gatilho, `hint = 'link_limit'`) e o mesmo limite de
  gravações por minuto de `user_records` (contador compartilhado `user_write_rate`).
- **Leitura pública:** só pela função `get_shared_link(p_id)` (`security definer`, `execute`
  para `anon` e `authenticated`), um id por vez: não dá para listar links.
- **Storage:** bucket público `share-previews` (só JPEG, até 400 KB), caminho
  `<user_id>/<link_id>.jpg`. Leitura pela URL pública dispensa política; cada conta lista, envia,
  substitui e apaga só a própria pasta. **Exclusão:** pela documentação do Supabase, arquivos devem
  ser apagados pela API do Storage, não por SQL (por SQL ficam órfãos). O app apaga a imagem ao
  revogar e apaga todas as imagens da conta antes de chamar `delete_my_account` (as linhas saem
  pelo `on delete cascade`). Se essa etapa falhar, as imagens ficam no bucket sem nenhuma linha que
  aponte para elas (a página `/s/:id` responde 404). **Não confirmado:** o que o Supabase faz com
  os arquivos de um usuário apagado de `auth.users` (a documentação não diz) e se o `insert` que
  cria o bucket aceita `file_size_limit` e `allowed_mime_types` (as colunas existem no esquema
  documentado). Conferir ao aplicar a migração.
- **Não testado contra um banco real:** as políticas (dois usuários e `anon`) não puderam ser
  exercitadas daqui; os testes usam o Supabase simulado (`e2e/sharelinks.e2e.mjs`) e o leitor da
  página com `fetch` simulado. Conferir no painel depois de aplicar.

## 9. Log de torneios (2026-11-27, versão 0.13.0)

Migrações `supabase/migrations/20261127000000_user_records_tournament.sql` (novo `kind`
`'tournament'`) e `20261127000100_tournament_photos.sql` (bucket das fotos). **Aplicar as duas, nessa
ordem, antes do deploy da 0.13.0.**

- **Registros:** os torneios vão em `user_records` como os outros tipos (mesmo limite de 2000
  registros e de gravações por minuto). A foto da lista não vai no JSON, só os metadados.
  Compatibilidade: um app anterior à 0.13.0 ignora as linhas `tournament` (teste em
  `core/sync/sync.test.ts`).
- **Fotos:** bucket **privado** `tournament-photos` (nunca o `share-previews`, que é público), até
  1 MB, só `image/webp` e `image/jpeg`, caminho `<user_id>/<photo_id>.webp|.jpg`. Políticas: cada
  conta lê, envia, substitui e apaga só a própria pasta; nada para `anon`. O envio passa por
  `tournament_photo_upload_allowed()` (`security definer`): no máximo 200 fotos por conta e o mesmo
  contador por minuto de `user_write_rate`.
- **Quando sobe e desce:** depois de cada sincronização dos registros, sobem as fotos de torneios já
  salvos que ainda não estão na conta (falha numa foto não derruba a sincronização; tenta de novo na
  próxima). Num aparelho sem o arquivo, a foto é baixada sob demanda, autenticada.
- **Exclusão pela API do Storage, nunca por SQL:** trocar ou remover a foto e excluir o torneio deixam
  uma pendência local, que a sincronização apaga no bucket (se outro torneio local ainda usa a foto,
  como uma cópia de conflito, o arquivo fica). Excluir a conta apaga todas as fotos da conta antes de
  `delete_my_account` (melhor esforço, como as imagens dos links); "apagar também deste navegador"
  apaga torneios e fotos locais.
- **Não testado contra um banco real:** as políticas do bucket (dois usuários e `anon`), a cota de
  200, o limite por minuto dentro da política de `storage.objects` (função com efeito colateral numa
  `with check`) e se o `insert` do bucket aplica `file_size_limit` e `allowed_mime_types`. Conferir no
  painel depois de aplicar. Se a função na política não for aceita pelo Storage, a alternativa é tirar
  o limite por minuto da política e manter só a cota (o app já espaça os envios pela sincronização).
- **Esquema v2 (0.13.1):** os torneios passaram a ter `noShow` e `finished`. Um aparelho ainda na
  0.13.0 vê esses registros como "salvos por uma versão mais nova": não os altera nem os apaga, e a
  sincronização não os substitui (registro ilegível nunca é enviado nem sobrescrito).
- **Limitação:** fotos locais que deixaram de ser usadas por um torneio vindo de outro aparelho (foto
  trocada lá) ficam no navegador até "apagar os dados deste navegador".

## 10. Validação no servidor (2026-11-29, versão 0.14.2)

Origem: um usuário de teste editou o armazenamento do navegador (IndexedDB) com uma extensão e
a sincronização gravou conteúdo arbitrário na nuvem. O banco só conferia dono, tamanho e versão.
Modelo de ameaça desde então: **o cliente nunca é confiável**. Não dá para impedir a edição do
navegador (é da pessoa); a defesa é o banco recusar o que está fora de formato e o app tratar o
que lê como não confiável.

### 10.1 O que o banco valida (`20261129000000_server_side_validation.sql`)

- **Registros (`user_records`)**, gatilho `user_records_validate` em toda gravação: o conteúdo é
  um objeto com `id` igual ao da linha e `schemaVersion` inteira; no máximo 1 MB
  (`octet_length(data::text)`); só os campos de primeiro nível conhecidos de cada tipo (um campo
  novo só passa se a `schemaVersion` for maior que a que o banco conhece, para um app mais novo
  não ficar bloqueado); e, por tipo, os formatos e tetos de `RECORD_LIMITS`
  (`packages/core/src/domain/limits.ts`): ids de carta e de edição no formato oficial
  (10 caracteres base62), quantidade de 1 a 99 por carta numa zona do deck (até 999 na
  wantlist), até 500 cartas diferentes por zona, notas até 10.000 caracteres, 50 versões salvas,
  20 tags, 5.000 cartas por tierlist, limites de texto dos torneios etc. Marca de exclusão não
  tem conteúdo. Recusa: `hint = 'invalid_record'`.
- **Os tetos são sanidade, não regra de jogo.** Legalidade do deck e existência da carta no
  catálogo continuam fora do banco: a validação de formato segue informativa,
  só no app (`docs/DECK-VALIDATION.md`).
- **Fonte única:** a migração guarda os tetos num JSON (`user_records_limits()`), cópia de
  `RECORD_LIMITS`; `apps/web/test/record-limits.test.ts` falha se divergirem. Os leitores do app
  (`parseStoredDeck` e equivalentes) aplicam os mesmos tetos e a interface não deixa passar deles
  (quantidade máxima 99, até 500 cartas por zona, notas com no máximo 10.000 caracteres).
- **Cota de 20 MB por conta** (decisão de projeto, 2026-11-29): soma dos registros, mantida num
  contador (`user_storage`, só os gatilhos mexem). Uma gravação que aumenta a conta acima da cota
  é recusada (`hint = 'storage_quota'`); diminuir ou excluir sempre passa. O limite de 2.000
  registros ganhou `hint = 'record_limit'`.
- **Cotas sem corrida:** as contagens de registros e de links serializam por conta
  (`pg_advisory_xact_lock`).
- **Links curtos:** `code` só começa com `GADB1;`; `image_path` só pode ser
  `<conta>/<id do link>.jpg`. Restrições `not valid`: valem para as gravações daqui em diante.
- **Imagens das prévias (`share-previews`):** enviar ou substituir só a imagem de um link da
  própria conta (`share_preview_upload_allowed`), no máximo 200 arquivos por conta e o mesmo
  limite por minuto dos registros.

### 10.2 Registro recusado pela nuvem

A recusa vale só para aquele registro: a rodada de sincronização segue com os outros
(`syncAll`, `SyncSummary.refused`). O registro **continua no navegador**, sem perda, e o menu da
conta mostra quais não foram salvos e por quê (fora dos limites, ou conta cheia). Ele não é
reenviado enquanto não mudar (a recusa é guardada por registro e revisão na sessão; ao
recarregar, tenta uma vez de novo). Num conflito em que a versão local é recusada, a da nuvem
fica numa cópia local (como em todo conflito) e não se cria outra cópia a cada rodada.

### 10.3 O que é público

- **`/s/:id` não confia no banco:** título e descrição passam pelo mesmo filtro de nomes do app
  (`checkName`) antes de ir para a página; se recusados, viram "Shared deck" e uma descrição
  vazia (decisão de projeto: filtrar na saída, sem impedir a gravação). A imagem só entra se o
  caminho for `<uuid>/<id do link>.jpg`; o redirecionamento só acontece para um código GADB1.
- **CSP:** no build, o `index.html` ganha uma política só de `connect-src` com o host exato do
  projeto Supabase (`apps/web/config/csp.ts`); o cabeçalho de `vercel.json` continua com o
  curinga, e o navegador aplica as duas (vale a interseção).

### 10.4 Aplicação (ordem)

1. **Antes:** rode no SQL Editor `supabase/checks/20261129_server_side_validation_diagnostic.sql`.
   É só leitura (funções temporárias em `pg_temp`) e mostra quantos registros, contas, links e
   imagens existentes ficariam fora das regras novas. Nada existente é apagado nem reescrito pela
   migração; decida o que fazer com o que aparecer antes de aplicar.
2. Rode `supabase/migrations/20261129000000_server_side_validation.sql`.
3. **Depois:** rode `supabase/checks/20261129_server_side_validation_tests.sql`. Cada caso grava
   como uma conta real com a role `authenticated` e é sempre desfeito; o resultado é uma tabela
   com "ok"/"FALHOU" por caso (deck, wantlist, tierlist e torneio reais aceitos; quantidade 1e15,
   100 mil entradas, `cardId` inválido, zona desconhecida, `id` divergente, ~5 MB repetitivos,
   campo desconhecido, links com código ou imagem de outra conta, envio de imagem sem link,
   recusados).
4. Faça o deploy da 0.14.2. Versões anteriores do app veem uma recusa como erro de servidor e
   tentam de novo depois (nada se perde no navegador).

### 10.5 Verificado e não verificado

- **Verificado sem banco (2026-11-29):** sintaxe de todos os comandos da migração e do
  diagnóstico com o parser do PostgreSQL (libpg-query, versão 17) e dos corpos PL/pgSQL das
  funções que não são de gatilho; a ferramenta não analisa funções `returns trigger` (falha
  igual nas migrações já em produção), então os quatro gatilhos não foram analisados por ela.
  Testes do app: leitores com tetos, acordo SQL × `RECORD_LIMITS`, `/s/:id`, servidor e e2e.
- **Diagnóstico em produção (2026-11-29, rodado pelo mantenedor):** as funções de validação
  (cópias em `pg_temp`) compilaram e rodaram. Dos 41 registros não excluídos (14 contas),
  **nenhum** seria recusado; nenhuma conta passa de 20 MB (a maior tem 35.063 bytes); nenhum link
  com código fora do GADB1 ou imagem fora do caminho; nenhuma imagem órfã; nenhuma marca de
  exclusão com conteúdo. Nada a migrar antes de aplicar.
- **Migração aplicada e verificada em produção (2026-11-29, rodado pelo mantenedor):** os 25 casos
  de §10.4 passo 3 deram "ok". Registros reais dos quatro tipos aceitos, inclusive um de versão
  mais nova com campo novo; quantidade 1e15, 100 e 1,5, `cardId` inválido, zona desconhecida,
  `id` divergente, conteúdo grande (100 mil entradas, ~5 MB), notas acima do teto, campo
  desconhecido, não objeto, marca de exclusão com conteúdo e update inválido recusados; links
  com código fora do GADB1 e imagem de outra conta ou com `../` recusados; a função da política
  do bucket recusa `<conta>/qualquer.jpg` sem link e aceita a imagem de um link da conta.
- **Ainda não verificado:** um envio de verdade pela API do Storage com a política nova (a
  função foi testada direto no SQL; o padrão é o mesmo já usado em `tournament-photos`); como o
  Storage entrega um arquivo enviado como `image/jpeg` que não é JPEG; e as configurações de
  Auth no painel (confirmação de e-mail, limite de cadastros por IP). Confira o envio criando um
  link curto no site depois do deploy.
- **`pg_column_size` no `check` antigo:** não verificado se mede o valor comprimido. Deixou de
  importar para a validação, que usa `octet_length(data::text)` (tamanho do texto, sem
  compressão); o limite por minuto ainda usa `pg_column_size`.
- **Contagens de uso (`usage_daily`):** conferido no código que `event` e `dim` vêm de listas
  fechadas, exceto a versão do site, que só aceita o formato `x.y.z`; o número de linhas é
  limitado pelos limites de envio por origem e global de `record_usage`.

## 12. Song Deck nos decks (2026-12-05, versão 1.0.0)

Migração `supabase/migrations/20261205000000_deck_song_zone.sql`. **Aplicar no Supabase ANTES do
deploy da 1.0.0.** Todo deck salvo pela 1.0.0 tem a zona `song`; sem a migração o banco recusa o
envio (`deck.zones: unknown zone`) e a sincronização de decks termina com erro (nada se perde no
navegador).

- **O que muda:** só `user_records_limits()` (`create or replace`): `"song"` em `zones` e
  `schemaVersions.deck` 5 → 6. `ur_zones_problem` já lê a lista de zonas desse JSON. Um teste
  (`apps/web/test/record-limits.test.ts`) confere que nada mais mudou.
- **Compatibilidade:** decks do esquema 5 (apps anteriores, sem a zona) continuam aceitos. Um app
  anterior que baixe um deck do esquema 6 o recusa com a mensagem de versão mais nova, sem apagar
  (como na zona `tokens`, esquema 3); a atualização do app resolve.
- **Casos:** `supabase/checks/20261205_deck_song_zone_tests.sql` (deck real com Casella e
  Chromatic aceito; zona song vazia aceita; esquema 5 sem a zona aceito; zona desconhecida e
  quantidade 100 recusadas).
- **Verificado sem banco (2026-12-05):** migração e casos passam no parser do PostgreSQL
  (libpg-query 17); os corpos PL/pgSQL não foram analisados.
- **Produção (2026-12-05):** migração aplicada pelo mantenedor no Supabase, antes do deploy. Casos de
  `supabase/checks/20261205_deck_song_zone_tests.sql` rodados no banco real pelo mantenedor
  (2026-12-05): **5 de 5 "ok"** (zona desconhecida recusada com `deck.zones: unknown zone`;
  quantidade 100 com `deck.zones: invalid card entry`).

## 11. Binders (2026-12-03, versão 0.15.0)

Migração `supabase/migrations/20261203000000_user_records_binder.sql`. **Aplicar no Supabase ANTES do
deploy da 0.15.0.** Sem ela, o banco recusa as linhas `binder` (`kind` fora da lista): os binders
ficam só no navegador e aparecem como recusados no menu da conta, sem perda.

- **O que muda:** `user_records.kind` aceita `'binder'`; `user_records_limits()` ganha os tetos do
  binder (nome 200, notas 10.000, até 4.000 entradas, observação 120, quantidade 1–999; as mesmas
  chaves de topo do app, `RECORD_KEYS.binder`); nova função `ur_binder_problem(d)` (ids de carta e de
  edição no formato oficial, acabamento em `normal`/`foil`/`curio-foil`, condição em
  `NM`/`LP`/`MP`/`HP`/`DMG`); `user_records_problem` (`create or replace`) passa a chamá-la. O limite
  de 2.000 registros e de 20 MB por conta vale para todos os tipos juntos. Um teste
  (`apps/web/test/record-limits.test.ts`) confere o JSON e as listas fechadas da migração contra o
  app.
- **Ordem:**
  1. Rode `supabase/migrations/20261203000000_user_records_binder.sql` no SQL Editor.
  2. Rode `supabase/checks/20261203_user_records_binder_tests.sql`: tabela com "ok"/"FALHOU" por caso
     (binder real aceito, esquema mais novo aceito, 4.000 entradas aceitas; quantidade 1e15/1000/0,
     acabamento e condição fora da lista, `cardId` inválido, `editionId` nulo, chave desconhecida,
     4.001 entradas, observação e notas longas, ~5 MB, recusados; wantlist ainda aceita; `kind`
     desconhecido recusado).
  3. Faça o deploy da 0.15.0.
- **Compatibilidade:** um app anterior à 0.15.0 ignora as linhas `binder` (`syncAll` filtra por
  `kind`; teste em `core/sync/sync.test.ts`).
- **Verificado sem banco (2026-12-03):** os comandos SQL da migração e dos casos passam no parser do
  PostgreSQL (libpg-query 17); os corpos PL/pgSQL **não** foram analisados nesta entrega.
- **Produção (2026-12-03):** migração aplicada pelo mantenedor no Supabase, antes do deploy da 0.15.0.
  Casos de `supabase/checks/20261203_user_records_binder_tests.sql` rodados no banco real pelo
  mantenedor (2026-12-05): **18 de 18 "ok"** (entradas inválidas recusadas com
  `binder.entries: invalid entry`; 4.001 entradas com `not a list or too many`; chave de topo
  desconhecida com `unknown field`; notas longas com `binder.notes`; ~5 MB com
  `content: too large`; `kind` desconhecido com `kind: unknown`).

## 13. Políticas com duas contas e `anon` (2026-12-05)

Pendência dos links curtos e das fotos de torneio: conferir no banco real que uma conta
não enxerga nem altera os dados de outra e que o visitante sem login (`anon`) só abre um link pelo
id.

- **Pela API pública, como `anon` (2026-12-05, com a chave publicável do site):**
  leitura recusada (`42501`) em `user_records`, `shared_links`, `user_profiles`, `user_storage`,
  `user_write_rate`, `admins`, `feedback`, `feedback_rate`, `usage_daily` e `usage_visitors`;
  execução recusada em `admin_dashboard`, `am_i_admin`, `delete_my_account`, `record_usage`,
  `submit_feedback`, `share_preview_upload_allowed`, `tournament_photo_upload_allowed`,
  `user_records_limits` e nos `ur_*_problem`; `get_shared_link` com id inexistente devolve `[]`;
  listar `share-previews` e `tournament-photos` devolve `[]`; URL pública de `tournament-photos`
  não serve arquivo.
- **Duas contas:** `supabase/checks/20261205_rls_two_accounts_tests.sql`, no mesmo modelo dos
  outros casos (subtransação sempre desfeita; nada fica gravado). A = conta mais antiga, com os
  dados criados como A; B = id aleatório; `anon`. Cobre registros, links (tabela e
  `get_shared_link`, que não devolve dono nem id), imagens das prévias, fotos de torneio, perfil,
  painel e tabelas internas.
- **Primeira rodada (2026-12-05, pelo mantenedor no banco real): 32 de 35 "ok", nenhuma falha de
  segurança.** As 3 falhas e 2 acertos pelo motivo errado vieram do script:
  - "A lista a própria imagem" contou 3: a conta A já tinha 2 imagens reais de links curtos.
  - "B não apaga" (prévias e fotos) deu erro: o Supabase proíbe qualquer `DELETE` direto em
    `storage.objects` ("Direct deletion from storage tables is not allowed"), então a política
    de exclusão não roda por SQL.
  - "B não grava/cria em nome de A" passou, mas pela chave estrangeira de `user_write_rate` (B
    era um id inexistente), não pela RLS.
- **Script revisado (mesmo dia):** B é a segunda conta real; recusa por permissão (`42501`) sai
  como `negado` e qualquer outro motivo como `erro` (a chave estrangeira faria o caso falhar);
  o caso da imagem conta só o arquivo do teste; a exclusão no Storage é provada pelas políticas
  (`pg_policies`): o filtro da exclusão é igual ao da leitura, já testada, e vale só para
  `authenticated`.
- **Segunda rodada (2026-12-05, pelo mantenedor no banco real): 40 de 40 "ok".** B é uma conta
  real; as gravações em nome de A (registro e link) agora são barradas pela própria RLS ("new
  row violates row-level security policy"), não pela chave estrangeira; a imagem da prévia
  conta 1; as exclusões no Storage saem `negado` pelo gatilho do Supabase e as políticas de
  exclusão têm o mesmo filtro da leitura e valem só para `authenticated`.

## 14. Apps conectados (conector MCP; 2026-12-17, versão 3.0.0)

A conta pode ser conectada ao Claude pelo servidor MCP do Archivist (`/mcp`). O login usa o
servidor OAuth 2.1 do próprio Supabase, e o consentimento é a tela `#/connect`. Detalhes,
segurança e configuração em [`MCP.md`](MCP.md).

- **Banco:** `20261217000000_connected_apps_read_only.sql`. Tokens de app conectado (com
  `client_id`) só leem: políticas restritivas em `user_records`, `user_profiles`, `shared_links`
  e `storage.objects`, e `delete_my_account` recusa. Verificação:
  `supabase/checks/20261217_connected_apps_tests.sql`, com 15 de 15 "ok" num Postgres local com
  `auth`/`storage` simulados. Falta rodar no banco real.
- **Painel:** *Authentication → OAuth Server* ligado, *Authorization Path* `/oauth/consent` e
  registro dinâmico de clientes ligado (`MCP.md` §6). Os endereços de retorno do login não mudam.
