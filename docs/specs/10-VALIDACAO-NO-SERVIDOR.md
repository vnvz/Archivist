# 10 — Validação no servidor (Supabase) e endurecimento de segurança

Status: **especificado e implementado em 2026-11-29 (versão 0.14.2)**. Decisões da §11: cota de
20 MB; moderação filtrada na saída de `/s/:id`; tetos folgados (99 cópias, 500 cartas por zona,
notas de 10.000 caracteres); o usuário roda o SQL em produção (diagnóstico antes, verificação
depois: `docs/ACCOUNTS.md` §10.4). Migração aplicada e verificada em produção pelo usuário (2026-11-29, 25 de 25 casos ok;
`docs/ACCOUNTS.md` §10.5). É uma correção de segurança
(hotfix: sobe o `z` da versão beta, ver `CHANGELOG.md`), não uma fase nova do ROADMAP, salvo se o
usuário preferir registrá-la como fase.

Origem: um usuário de teste usou uma extensão para editar o IndexedDB e gravou conteúdo arbitrário
na nuvem. A auditoria de 2026-11-29 (código lido, nada executado) confirmou a causa e achou
problemas relacionados. Este documento é autocontido: leia-o inteiro, **confira o código atual**
(ele pode ter mudado desde 2026-11-29) e siga o fluxo do `CLAUDE.md` §3 antes de codar.

## 1. Problema

O "servidor" que guarda os dados de conta é o Supabase (PostgREST + Storage), acessado direto
pelo navegador com o token da pessoa. O RLS isola as contas corretamente, mas **o banco não valida
o conteúdo**: a própria migração `20261118000000_user_records.sql` diz que "o banco só garante
dono, tamanho e versão; a validação do conteúdo fica no app". Quem altera o IndexedDB, ou chama a
API REST com o próprio token, contorna toda validação do cliente (`parseStoredDeck`, `checkName`,
`validateDeck`).

Não é possível impedir a adulteração do IndexedDB (é do navegador da pessoa). A defesa é: **o
servidor não confia no que o cliente grava**, e **o cliente trata o que lê como não confiável**.

## 2. Objetivo

1. O banco recusa registros e links fora de formato e de limites sensatos, para qualquer cliente.
2. O que é público (`/s/:id`, imagens de prévia) não depende de filtro que só roda no navegador.
3. O cliente não trava nem consome memória demais com dados adulterados no IndexedDB.
4. Cada correção tem teste, e os limites têm uma fonte única que um teste confere.

**Fora de escopo** (decisões já tomadas em `CLAUDE.md` §7 e §10): validar legalidade de deck no
servidor (as regras de formato mudam e a validação atual é informativa; não declarar deck legal
sem informação suficiente), verificar se um `cardId` existe no catálogo (o catálogo vem da API
oficial e não está no Supabase) e adicionar backend ou banco novo.

## 3. Fatos verificados (leitura do código, 2026-11-29)

Arquivos lidos: `supabase/migrations/*.sql` (todas), `apps/server/src/{app,share/handler,
feedback/handler,usage/handler,client-errors/report}.ts`, `apps/web/src/account/{supabase-remote,
shared-links}.ts`, `packages/core/src/{sync/collections,domain/deck-schema,interchange/{deck-code,
share-link},moderation/name-check}.ts`, `vercel.json`.

| # | Fato | Onde |
| --- | --- | --- |
| F1 | `user_records.data` é `jsonb` com `check` só de tamanho (`pg_column_size(data) <= 1000000`) e `kind` em uma lista; nenhum check de estrutura. `id` só tem `char_length 1..100`. | `20261118000000`, `20261124000000`, `20261127000000` |
| F2 | O cliente grava com `client.from('user_records').insert/update` (PostgREST direto): nada do servidor da Vercel/Elysia está no caminho. | `supabase-remote.ts` |
| F3 | `parseStoredDeck` valida estrutura, mas não limita: `quantity` aceita qualquer inteiro seguro ≥ 1; `name`, `notes`, `folder`, `tags`, `versions` e o nº de entradas por zona não têm teto; `cardId` só precisa ser texto não vazio. | `deck-schema.ts` |
| F4 | Quota de 2000 registros por conta e 1 MB por registro (≈ 2 GB por conta no pior caso); limite de 300 gravações e 10 MB por minuto. Não há cota total em bytes por conta. | `20261118000000`, `20261118000200` |
| F5 | `shared_links.title` e `description` só têm limite de tamanho. O filtro de nomes (`checkName`) roda só no cliente. A página `/s/:id` publica os dois em `og:title`, `og:description` e `<title>` sem filtrar. (`SharedDeck` já refiltra o nome do deck ao abrir; a página `/s/:id` não.) | `20261124000100`, `share/handler.ts`, `SharedDeck.tsx` |
| F6 | `shared_links.image_path` é texto livre até 200 caracteres. A página monta `…/share-previews/<image_path>` com `split('/').map(encodeURIComponent)`, que **não** neutraliza segmentos `..`. | `20261124000100`, `share/handler.ts` |
| F7 | `shared_links.code` só tem limite de 20000 caracteres, sem exigir o prefixo `GADB1;`. | `20261124000100` |
| F8 | O bucket público `share-previews` limita o MIME (`image/jpeg`) e 400 KB, mas as políticas de storage só conferem a pasta `<uid>/`, não o nome do arquivo, e não há cota de arquivos nem limite de gravações por minuto (o `tournament-photos` tem os dois). | `20261124000100` vs `20261127000100` |
| F9 | As cotas (2000 registros, 200 links) contam com `select count(*)` num trigger `before insert`; inserts simultâneos podem passar do limite. | `20261118000000`, `20261124000100` |
| F10 | `POST /api/client-error` não confere `content-type` nem tem limite de envios; cada chamada vira uma linha de log. | `client-errors/report.ts`, `app.ts` |
| F11 | `clientIp` usa `x-real-ip` e, na falta, `x-forwarded-for`. Na Vercel isso é definido pela plataforma; fora dela é forjável e burla o limite de envios do formulário. | `feedback/handler.ts` |
| F12 | A CSP tem `connect-src https://*.supabase.co` (qualquer projeto Supabase, não só o do site). | `vercel.json` |

**Pontos conferidos e corretos (não mexer):** RLS por conta e `anon` sem acesso em `user_records`,
`shared_links`, `user_profiles`; `user_profiles.avatar` com regex e sem SVG; `tournament-photos`
privado com cota; HTML de `/s/:id` todo escapado e com CSP própria; `record_usage`,
`submit_feedback` e `admin_dashboard` só por `service_role`/`admins`.

**Não verificado** (confirme antes de classificar, e registre o resultado no `docs/ACCOUNTS.md`):
- Se `pg_column_size(jsonb)` mede o valor comprimido (TOAST) ou o bruto dentro de um `check`; se
  mede o comprimido, o limite de 1 MB não vale para JSON muito repetitivo. Teste no projeto de
  desenvolvimento com um `jsonb` de ~5 MB de `"a"` repetido.
- Como o Supabase Storage entrega um arquivo enviado como `image/jpeg` que não é JPEG
  (cabeçalhos `content-type` e `x-content-type-options`).
- As configurações de Auth no painel (confirmação de e-mail, limite de cadastros por IP, provedores
  habilitados), que também limitam o abuso de cota.
- `packages/core/src/usage/usage.ts` (esquema do lote de uso): confira se `event` e `dim` vêm de
  listas fechadas; se não vêm, o nº de linhas de `usage_daily` pode crescer sem teto.

## 4. Decisões já tomadas

- **Onde validar:** no Postgres (migração nova, trigger `before insert or update`), porque vale
  para qualquer cliente e não cria infraestrutura. O teste da §9.2 mantém SQL e `core` em acordo.
- **Não apagar nem reescrever dados existentes.** A migração só valida de agora em diante; antes
  dela, rode a consulta de diagnóstico da §5.4 e mostre o resultado ao usuário.
- **Limites são sanidade, não regra de jogo.** Ex.: quantidade 1..99 no banco não é "limite de
  cópias" (esse é do `validateDeck` e depende do formato).
- Nada de dependência nova.

## 5. Mudanças no banco

Uma migração: `supabase/migrations/20261129000000_server_side_validation.sql`, com cabeçalho no
estilo das anteriores (o que faz, ordem de aplicação, compatibilidade com versões antigas do app).
**Aplique antes do deploy** do app que a acompanha; apps antigos devem continuar funcionando
(se um limite novo recusar dado legítimo de um app antigo, o limite está errado).

### 5.1 `user_records`: função e trigger de validação

Crie `public.user_records_validate()` (`language plpgsql`, `set search_path = ''`, `immutable`
onde couber) e um trigger `before insert or update` **depois** de `user_records_stamp` e antes dos
de cota e limite de taxa (triggers rodam em ordem alfabética: confira os nomes e a ordem real).
Ela ignora `deleted = true` (com `data` nulo) e, caso contrário, exige:

Para **todos** os tipos:
- `jsonb_typeof(data) = 'object'`; `data->>'id' = id`; `data->'schemaVersion'` é número inteiro
  ≥ 1; `octet_length(data::text) <= 1000000` (troca o `pg_column_size`; ver §3 "Não verificado").
- Nenhuma chave de primeiro nível fora da lista conhecida do tipo (leia o tipo no `core` para
  montar a lista; chave desconhecida só passa se a `schemaVersion` for maior que a que o banco
  conhece, para não bloquear um app mais novo que o banco).

Para `kind = 'deck'` (contrato em `packages/core/src/domain/{deck,deck-schema,zones}.ts`):
- `zones` é objeto; chaves ⊂ `main, material, sideboard, pantheon, tokens, maybeboard`; cada zona
  é array com **no máximo N entradas** (proposta: 200; confirme contra o maior deck real e contra
  `deck-ops.ts`).
- Cada entrada: objeto com `cardId ~ '^[0-9A-Za-z]{10}$'` (formato do uuid oficial, já usado em
  `deck-code.ts`), `quantity` inteiro entre 1 e 99, `nameSnapshot` texto ≤ 200,
  `editionId` nulo ou `~ '^[0-9A-Za-z]{10}$'`.
- `name` ≤ 100 (confira o teto que o app já aplica ao criar/renomear), `format` ≤ 50,
  `notes` ≤ 10000, `folder` nulo ou ≤ 100, `tags` array ≤ 20 de texto ≤ 50,
  `versions` array ≤ 50 (confira `MAX_VERSIONS` ou equivalente no `core`), cada versão com as
  mesmas regras de `zones`.
- **Os números acima são propostas.** Antes de fixar cada um, procure a constante correspondente
  no `core`/`web` e use o mesmo valor ou um pouco maior (margem para uso legítimo). Se o app não
  tem teto, **introduza o teto no app primeiro** (§6) e só então no banco.

Para `wantlist`, `tierlist` e `tournament`: mesma abordagem (objeto, `id`, `schemaVersion`, chaves
conhecidas, tetos de texto e de arrays, quantidades inteiras limitadas). Leia
`wantlist-repository.ts`, `tierlist-repository.ts`, `tournament-repository.ts` e os tipos
correspondentes para extrair o contrato; **não invente campos**.

Erro: `raise exception '…' using errcode = 'P0001', hint = 'invalid_record'`, e trate o `hint` em
`toError` (`supabase-remote.ts`) como um motivo próprio (hoje cairia em `server`), para a
sincronização não tentar de novo para sempre um registro que o banco nunca vai aceitar (decida e
documente: marcar o registro como "recusado pela nuvem" e mostrar na conta, sem perdê-lo no
navegador).

### 5.2 `user_records`: cota total e corrida

- Cota de bytes por conta (proposta: 100 MB somando `octet_length(data::text)` dos registros não
  excluídos, ou um contador mantido por trigger; **prefira o contador** para não somar tudo a cada
  gravação). Confirme o valor com o usuário (§11).
- Corrida nas cotas (F9): serialize por conta com `pg_advisory_xact_lock(hashtextextended(
  new.user_id::text, 0))` no início de `user_records_quota` e de `shared_links_quota`.

### 5.3 `shared_links` e `share-previews`

- `check (code ~ '^GADB1;')` (além do tamanho).
- `check (image_path is null or image_path = user_id::text || '/' || id || '.jpg')`: fecha F6 e a
  troca por imagem de outra conta. Lembre que `image_path` é preenchido num `update` depois do
  `insert` (ver `create` em `shared-links.ts`): o check precisa aceitar `null` na criação.
- Políticas de `storage.objects` do `share-previews`: `insert`/`update` só quando
  `name = (select auth.uid()::text) || '/' || <id de um link do próprio usuário> || '.jpg'`
  (`exists (select 1 from public.shared_links l where l.user_id = auth.uid() and
  l.id = split_part(name, '/', 2)…)` — ajuste: o nome tem a extensão). Atenção à ordem: o app
  **cria a linha, depois envia a imagem** (`create`), o que combina com essa política.
- Cota de arquivos por conta no bucket e a mesma janela de gravações por minuto de
  `tournament_photo_upload_allowed()` (reaproveite o padrão; 200 links ⇒ 200 imagens).
- Os `update` da imagem (`upsert: true`) também passam pela política de `update`.

### 5.4 Consulta de diagnóstico (rodar **antes** de aplicar, no SQL Editor)

Entregue em `docs/ACCOUNTS.md` (ou comentário no topo da migração) consultas somente leitura que
contam, por `kind`, quantos registros violariam cada regra nova (ex.: `cardId` fora do formato,
`quantity` > 99, zona acima do teto, `data->>'id' <> id`) e quantos links violariam o `image_path`
e o `code`. Mostre ao usuário o resultado e decida com ele o que fazer com o que já existe; **não
apague nada por conta própria.**

## 6. Mudanças no `core` e no app

1. **Constantes de limite em um lugar**: `packages/core/src/domain/limits.ts` (ou o arquivo que já
   concentre limites; confira), exportando `RECORD_LIMITS` (tetos de texto, de arrays, de
   quantidade, de bytes). O `parseStoredDeck` (e os parsers de wantlist, tierlist e tournament) passam a
   recusar o que passa dos tetos com o mesmo mecanismo de erro de hoje (`invalid`), preservando o
   registro original como "ilegível" (comportamento já descrito no cabeçalho de `deck-schema.ts`;
   **nunca descartar cartas em silêncio**). Cuide para não recusar decks legítimos já salvos: use
   os mesmos valores da migração e rode os testes existentes (fixtures reais).
2. **Entrada pela interface** respeita os mesmos tetos (nome, notas, quantidade) para que o
   usuário comum nunca esbarre no banco; mensagens nos dicionários `en.ts` e `pt-BR.ts`
   (`CLAUDE.md` §1.1).
3. **Leitura da nuvem e do IndexedDB como não confiável**: confira que o parse roda sobre tudo o
   que entra por `collection.parse` (sync) e `repo.list/get` (IndexedDB), e que um registro acima
   dos tetos vira "ilegível" em vez de travar a lista (teste com 1 milhão de entradas simuladas
   por parse, medindo que o parse recusa cedo, antes de materializar tudo).
4. **`/s/:id` filtra na saída (F5)**: em `share/handler.ts`, antes de montar o HTML, passe `title` e
   `description` pelo `checkName` (e, se necessário, um filtro de descrição equivalente em
   `core/moderation`); se recusados, use o título genérico (`siteName`) e uma descrição neutra,
   como `SharedDeck` já faz para o nome. Mesmo teste de `share-page.test.ts`.
5. **`/s/:id` valida o caminho da imagem (F6)**: só aceite `image_path` que case com
   `^<uuid>/[0-9A-Za-z]{10}\.jpg$` e comparado ao `id` do link; caso contrário, sem imagem
   (`twitter:card` `summary`). Defesa em profundidade, mesmo com o `check` do banco.
6. **Servidor**: `POST /api/client-error` exige `content-type: application/json` e ganha limite
   de envios (reaproveite `feedback_rate_hit` por origem, ou um limite simples em memória na
   função; escolha o mais simples e documente a limitação se for em memória, que na Vercel é por
   instância). `clientIp`: só confie em `x-forwarded-for` quando houver sinal de que está atrás da
   Vercel (ex.: `x-vercel-id`/`process.env.VERCEL`); senão, `unknown` ou o IP direto.
7. **CSP (F12)**: troque `https://*.supabase.co` pelo host exato do projeto. O host vem de
   `VITE_SUPABASE_URL`, que é conhecido em build/deploy, mas `vercel.json` é estático: avalie
   gerar o cabeçalho no build (já existe `build:static`) ou, se for complicado demais, mantenha o
   curinga e registre a decisão e o motivo em `docs/QUALITY.md` §4. **Não** quebre o login.

## 7. O que NÃO fazer

- Não validar legalidade de deck nem existência de carta no banco.
- Não adicionar Edge Function, tabela de catálogo ou serviço novo sem pedir ao usuário (§11).
- Não portar o `checkName` inteiro (normalização, leetspeak) para SQL: a moderação de saída da §6.4
  cobre o caso público.
- Não aplicar migração em produção por conta própria: entregue o arquivo e a ordem de aplicação.
- Não afirmar que testes, build ou o SQL foram executados se não foram (`CLAUDE.md` §3).

## 8. Interface

Sem tela nova. Só: mensagem para registro "recusado pela nuvem" e para "limite da conta atingido"
(bytes), nos dicionários, no padrão de erros da sincronização existente. Acessibilidade e foco
como nas demais mensagens da conta.

## 9. Testes

1. **`core`** (`bun test`): cada parser recusa cada teto (um caso por limite, no limite e um
   acima); aceita os fixtures reais; `quantity` 0, negativa, fracionária, 1e15; `cardId` fora do
   formato; zona desconhecida; `id` divergente; versões e tags acima do teto.
2. **Acordo SQL ↔ `core`**, no padrão de `apps/web/test/tournament-photo-limits.test.ts`: um teste
   lê `20261129000000_server_side_validation.sql` e confere que os números (tetos, regex do
   `cardId`, tamanho) são os de `RECORD_LIMITS`; falha se divergirem.
3. **`/s/:id`** (`share-page.test.ts`): título e descrição ofensivos viram o genérico; `image_path`
   com `..`, de outra pasta ou fora do padrão não gera `og:image`; `code` sem `GADB1;`.
4. **Servidor** (`client-error.test.ts`, `feedback.test.ts`): content-type errado, excesso de
   envios, e `x-forwarded-for` forjado fora da Vercel.
5. **SQL (manual, registrado no PR/CHANGELOG)**: num projeto Supabase de desenvolvimento (ou
   `supabase start`, se o usuário tiver Docker), com `set local role authenticated` e
   `request.jwt.claims` de um usuário de teste, mostrar que cada caso abaixo é recusado e que um
   deck real continua sendo aceito: `quantity` 1e15; 100 mil entradas; `cardId` `'x'`; zona
   `'foo'`; `data.id ≠ id`; `data` ~5 MB repetitivo; link com `image_path` de outra conta e com
   `../`; `code` `'x'`; upload de `<uid>/qualquer.jpg` sem link. **Se não houver onde rodar o SQL,
   diga isso claramente na entrega e não declare a migração testada.**
6. **e2e** (`bun run e2e`, se mexeu na interface): criar, editar e sincronizar um deck normal
   continua funcionando (`e2e/account.e2e.mjs`, `e2e/decks.e2e.mjs`).

## 10. Documentação

- `docs/ACCOUNTS.md`: o que o banco valida, limites, cota em bytes, o que acontece com registro
  recusado, e o resultado das verificações "não verificado" da §3.
- `docs/ARCHITECTURE.md`: onde fica a validação (banco e `core`) e a moderação na saída de `/s/:id`.
- `docs/QUALITY.md` §4 e `SECURITY.md`: o modelo de ameaça ("o cliente nunca é confiável") e o que
  continua fora de escopo (legalidade e existência de carta).
- `docs/DECK-VALIDATION.md`: nota de que a legalidade segue informativa e só no cliente.
- `CHANGELOG.md` (versão `z` nova, `apps/web/package.json`) e `ROADMAP.md`.

## 11. Dúvidas em aberto (resolver com o usuário antes de codar a parte afetada)

1. **Cota total por conta em bytes**: qual valor? (Proposta: 100 MB, bem acima do uso real.)
2. **Moderação do que é público**: basta filtrar na saída de `/s/:id` (§6.4, recomendado) ou o
   usuário quer **impedir a gravação** do título ofensivo? Impedir exige uma função da Vercel que
   cria o link com a chave secreta (e revoga `insert`/`update` direto em `shared_links`): mais
   segurança, mais infraestrutura.
3. **Registros existentes fora dos novos limites** (resultado da consulta da §5.4): manter, marcar
   ou migrar? Não decidir sozinho.
4. **Os tetos da §5.1** (entradas por zona, versões, tags, notas): confirmar contra o uso real
   depois de ver os dados.
5. **Banco de testes para o SQL**: existe um projeto de desenvolvimento ou Docker para
   `supabase start`?

## 12. Ordem de implementação

1. Resolver §11 e rodar as verificações "não verificado" da §3 (nenhuma altera dados).
2. Consulta de diagnóstico (§5.4) e mostrar o resultado.
3. `core`: constantes, parsers com tetos, testes (§6.1, §9.1). `bun run check`.
4. `/s/:id`: filtro de saída e validação do caminho (§6.4, §6.5, §9.3).
5. Servidor: `client-error` e `clientIp` (§6.6, §9.4).
6. Migração SQL (§5), teste de acordo SQL ↔ `core` (§9.2), tratamento do novo erro na sincronização.
7. CSP (§6.7), se viável.
8. Verificação manual do SQL (§9.5), e2e (§9.6), documentação (§10), versão e `CHANGELOG`.
9. Entregar com o resumo do `CLAUDE.md` §14 e a **ordem de aplicação**: migração primeiro, depois o deploy.
