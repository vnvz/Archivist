# Conector MCP (Claude e outros apps)

> Estado (2026-12-17, versão 3.0.0): implementado e testado localmente. Para funcionar em
> produção, falta a configuração única no Supabase (§6). Os testes com um cliente real (Claude) só
> podem ser feitos depois disso (§8).

## 1. O que é

O Archivist publica um servidor [MCP](https://modelcontextprotocol.io) em
`https://archivist.moe/mcp`. Com ele, o Claude (no site, nos apps ou no Claude Code) consulta o
catálogo oficial e os dados da conta de quem conectou: decks, wantlists, binders e log de
torneios. O caso principal é o estudo de metagame do mantenedor, que antes dependia de um arquivo
exportado à mão (a tela Metagame, `ARCHITECTURE.md` §5.29, que continua existindo).

Tudo é **só leitura**. Nenhuma ferramenta grava, altera ou apaga dados, e o banco recusa gravações
com o token do app mesmo que alguém tente usá-lo direto (§3.3). Para trazer uma lista sugerida
de volta, o caminho continua o importador (Decks → Importar decklist).

Não há custo por uso: quem roda o modelo é a conta do Claude da pessoa. O servidor só responde a
chamadas de ferramenta, numa função da Vercel.

## 2. Arquitetura

```
Claude ──(POST /mcp, Bearer token)──► api/mcp.ts (Vercel) ──► apps/server/src/mcp/
   │                                        ├─ confere o token: GET <supabase>/auth/v1/user
   │                                        ├─ catálogo: GET /api/catalog (mesmo snapshot do site)
   │                                        └─ registros: GET <supabase>/rest/v1/user_records (RLS)
   │
   └─(login OAuth 2.1)──► Supabase Auth (servidor OAuth) ──► archivist.moe/oauth/consent
                                                              └─► #/connect (tela de consentimento)
```

| Parte | Onde | O que faz |
| --- | --- | --- |
| Protocolo | `apps/server/src/mcp/protocol.ts` | JSON-RPC 2.0 sem estado: `initialize`, `ping`, `tools/list`, `tools/call`; versões 2025-11-25, 2025-06-18 e 2025-03-26 |
| HTTP | `apps/server/src/mcp/handler.ts` | Transporte Streamable HTTP só com respostas JSON (sem SSE nem sessão); login, origem, tamanho, versão |
| Login | `apps/server/src/mcp/auth.ts` | Metadados do recurso protegido (RFC 9728), desafio `WWW-Authenticate`, verificação do token |
| Dados | `apps/server/src/mcp/data.ts` | Catálogo em memória (renovado a cada hora) e leitura dos registros com o token da pessoa |
| Ferramentas | `apps/server/src/mcp/tools.ts` | As seis ferramentas (§5), todas sobre o `core` |
| Função | `api/mcp.ts`, `apps/server/src/mcp/vercel.ts` | Entrada da Vercel e leitura das variáveis |
| Consentimento | `apps/web/src/features/connect/` | `/oauth/consent` → `#/connect`, permitir ou recusar |
| Banco | `supabase/migrations/20261217000000_connected_apps_read_only.sql` | Tokens de app conectado só leem |

Sem dependências novas: o protocolo é pequeno o bastante para ser escrito e testado aqui, e a
verificação do token usa a API do próprio Supabase. A rota existe só na Vercel, como os links
curtos (`DEPLOYMENT.md` §2.3); o servidor Bun das opções A e B não a monta, e a prévia local
(`bun run preview:static`) também não.

## 3. Login e segurança

### 3.1 Fluxo

1. O Claude chama `POST /mcp` sem token e recebe `401` com
   `WWW-Authenticate: Bearer resource_metadata="https://archivist.moe/.well-known/oauth-protected-resource/mcp"`.
2. Os metadados (`/.well-known/oauth-protected-resource/mcp`, também em
   `/.well-known/oauth-protected-resource`) apontam o servidor de autorização:
   `https://<projeto>.supabase.co/auth/v1`. O Claude lê
   `https://<projeto>.supabase.co/.well-known/oauth-authorization-server/auth/v1`, registra-se
   pelo registro dinâmico de clientes e abre o login (código com PKCE).
3. O Supabase manda a pessoa para a *Site URL* + *Authorization Path*:
   `https://archivist.moe/oauth/consent?authorization_id=…`. A Vercel serve o `index.html`, e o
   app guarda o código na sessão da aba e troca o endereço por `#/connect`
   (`consent-request.ts`).
4. Sem login no site, a tela oferece Google e Discord. O retorno do login volta para `#/connect`
   pelo mesmo mecanismo das outras telas.
5. Com login, a tela pede os detalhes (`auth.oauth.getAuthorizationDetails`) e mostra o nome do
   app, a conta, o que ele poderá fazer e para onde a resposta volta. **Permitir** e **Recusar**
   chamam `approveAuthorization`/`denyAuthorization` e seguem o `redirect_url` devolvido. Se o
   app já tinha permissão, o Supabase devolve o retorno direto, sem perguntar de novo.
6. O Claude troca o código pelo token e o envia em cada chamada. O token expira em 1 hora; o
   Claude renova sozinho.

### 3.2 Retornos aceitos

Com o registro dinâmico ligado, qualquer um pode registrar um "app" com qualquer nome. Para que
um link de conexão falso não entregue a conta de alguém, a tela só oferece **Permitir** quando o
retorno é do Claude (`https://claude.ai`, `https://claude.com`) ou do próprio computador
(`http://localhost`, `http://127.0.0.1`, `http://[::1]`, usados pelo Claude Code). Com outro
retorno, ela avisa e mostra só **Recusar** (`isTrustedRedirect`, testado em
`apps/web/test/connect.test.ts`). Um código entregue ao computador da própria pessoa não chega a
terceiros. Para aceitar outro cliente, acrescente o endereço dele ali.

### 3.3 Só leitura, garantido pelo banco

O token emitido para o app é um token da própria pessoa, com a declaração extra `client_id`.
Escopos do Supabase não limitam o acesso ao banco, então, sem mais nada, o app teria os mesmos
poderes da sessão do site. A migração `20261217000000_connected_apps_read_only.sql` cria
`public.is_connected_app()` (token com `client_id`) e políticas **restritivas** que barram
inserir, alterar e apagar em `user_records`, `user_profiles`, `shared_links` e
`storage.objects`. Ela também faz `delete_my_account` recusar o pedido. A sessão do site não
muda. A verificação `supabase/checks/20261217_connected_apps_tests.sql` cobre os 15 casos e
passou num Postgres local com esquemas `auth` e `storage` simulados. **Rodar de novo no SQL Editor
do projeto** depois de aplicar.

### 3.4 Verificação do token no servidor MCP

- Só `Authorization: Bearer`. Sem token, `401` com o desafio. Com token recusado, `401` com
  `error="invalid_token"`, o que faz o Claude pedir login de novo.
- Antes de consultar o Supabase, o servidor recusa sem `client_id`, o que barra o token da sessão
  do site, e recusa se já expirou (`exp`).
- Depois, `GET /auth/v1/user` com o token: o Supabase confere a assinatura e se a sessão ainda
  existe. Isso funciona com chaves simétricas ou assimétricas. O `id` devolvido precisa ser o
  `sub` do token. O resultado fica em memória por até 60 s, limitado ao `exp`, para não consultar
  o Supabase a cada mensagem.
- A leitura dos registros usa o mesmo token: a RLS limita às linhas da pessoa.
- Pedidos com cabeçalho `Origin` de navegador só passam se forem do próprio site, de
  `claude.ai` ou de `claude.com` (proteção contra DNS rebinding pedida pela especificação).
- Corpo de no máximo 256 KB, sem lotes JSON-RPC. `MCP-Protocol-Version` desconhecida → `400`.
- Erros inesperados de ferramenta voltam como `isError` com texto genérico. O detalhe vai só para
  o log da função.

### 3.5 Limites conhecidos

- O servidor OAuth do Supabase está em **beta**.
- O Supabase ainda não implementa os indicadores de recurso (RFC 8707). O token não fica preso a
  `https://archivist.moe/mcp`: qualquer token OAuth do projeto com `client_id` é aceito. Hoje este
  é o único recurso do projeto, então isso não abre nada além do que a própria pessoa autorizou.
- Desconectar: remover o conector no Claude não revoga a permissão no Supabase. Os tokens de
  acesso expiram em 1 hora, mas a renovação continua possível até a permissão ser revogada. Ainda
  não há tela de "apps conectados" no Archivist. O caminho documentado para revogar é
  `auth.oauth.revokeGrant`, que apaga os tokens de renovação do app, e `getUserGrants` lista as
  permissões. Outro meio de revogar (sair da conta, painel) ainda não foi verificado.

## 4. Dados

- **Catálogo:** o mesmo snapshot do site, lido de `/api/catalog` no próprio domínio (ou de
  `MCP_CATALOG_URL`), validado com `isCatalogSnapshot` e mantido em memória por 1 hora. Se a
  renovação falhar, o anterior continua valendo.
- **Conta:** `user_records` com `deleted = false`, só dos tipos que a ferramenta usa, em páginas
  de 1000, lidos pelos mesmos `parseStored…` do app (migrações de esquema incluídas). Registros
  de uma versão mais nova do app são contados e avisados, nunca descartados em silêncio.
- **Só o que sincronizou:** decks que existem só num navegador sem login não aparecem.
  `list_decks` avisa isso quando a conta está vazia.

## 5. Ferramentas

Todas com `readOnlyHint: true` e `destructiveHint: false`. Os textos saem em inglês, com os nomes
oficiais das cartas. A instrução do servidor (`SERVER_INSTRUCTIONS`) pede para conferir textos
com `get_card`, validar listas com `validate_decklist` antes de sugerir e devolver decks no
formato de texto do Omnidex.

| Ferramenta | Entrada | Saída |
| --- | --- | --- |
| `search_cards` | `query`, `search_text`, `types`, `elements`, `classes`, `costs`, `cost_kind`, `set`, `legal_in`, `limit` (1–50, padrão 20) | Uma linha por carta (tipo, elemento, classe, custo, atributos) e o texto. Filtros aceitam o valor oficial ou o rótulo; valor desconhecido volta como erro com a lista válida. Busca tolerante a erros de digitação (`searchCatalogTolerant`) |
| `get_card` | `name` | Carta completa: tipo, atributos, texto, flavor, limites por formato, impressões e rulings. Nome aproximado com um único candidato é aceito; senão, sugestões |
| `list_decks` | — | Decks da conta, editados por último primeiro: id, nome, formato, Champion, contagens, status da validação, favorito, pasta e tags |
| `get_deck` | `deck` (id ou nome) | Seção do pacote de metagame para o deck (`buildClaudePack` com `sectionsOnly`): validação, curva, elementos, tipos, notas, lista Omnidex, Tokens e Maybeboard marcado |
| `validate_decklist` | `decklist` (texto Omnidex), `format`, `name` | Linhas não lidas (carta desconhecida com sugestões, nome ambíguo, linha malformada, zona fora do formato) e a mesma seção de `get_deck` para o que foi lido. Nada é salvo |
| `metagame_pack` | `decks`, `wantlists`, `tournaments`, `binders`, `opponent_names` | O pacote completo da tela Metagame (`IMPORT-EXPORT.md` §9). Sem `decks`, entram os favoritos ou, sem favoritos, os 10 editados por último. Nomes de oponentes só com `opponent_names: true` |

## 6. Configuração (uma vez)

1. **Banco:** no *SQL Editor*, rodar
   `supabase/migrations/20261217000000_connected_apps_read_only.sql` e depois
   `supabase/checks/20261217_connected_apps_tests.sql` (todas as linhas "ok"). **Antes** do
   passo 2.
2. **Servidor OAuth:** em *Authentication → OAuth Server*:
   - ligar o servidor OAuth 2.1;
   - *Authorization Path*: `/oauth/consent` (a *Site URL* já é `https://archivist.moe`);
   - ligar o **registro dinâmico de clientes** (o Claude se registra sozinho).
3. **Endereços de retorno do login:** nada a fazer. `https://archivist.moe/**` já está na lista
   (`ACCOUNTS.md` §3).
4. **Vercel:** as variáveis `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` já existem por causa dos
   links curtos. Opcionais: `MCP_PUBLIC_ORIGIN` (padrão: a origem do pedido) e `MCP_CATALOG_URL`
   (padrão: `/api/catalog` do mesmo site). Sem as do Supabase, `/mcp` responde `503`.
5. **Deploy** (a função `api/mcp.ts` e as reescritas já estão no `vercel.json`). Conferir:
   - `curl -s https://archivist.moe/.well-known/oauth-protected-resource/mcp` mostra o
     `authorization_servers` do projeto;
   - `curl -si -X POST https://archivist.moe/mcp` responde `401` com o `WWW-Authenticate`.
6. **Chaves de assinatura (recomendado, não obrigatório):** o Supabase recomenda chaves
   assimétricas para OAuth (*Settings → JWT Keys*). O servidor MCP funciona com as duas.

### Conectar

- **Claude (site e apps):** *Settings → Connectors → Add custom connector*, nome "Archivist",
  URL `https://archivist.moe/mcp`. Depois *Connect*, login no Archivist e **Permitir**. Num
  Projeto, ative o conector na conversa.
- **Claude Code:** `claude mcp add --transport http archivist https://archivist.moe/mcp` e
  depois `/mcp` para fazer o login.

## 7. Testes

- `apps/server/test/mcp.test.ts`: HTTP (metadados, 401 com desafio, token recusado, 503, 405,
  origem, versão do protocolo, JSON inválido, lote, notificação), protocolo (`initialize`,
  `tools/list`, erros) e as seis ferramentas com fixtures reais do catálogo e do Omnidex. Também
  cobre a verificação do token com `fetch` falso (cache, sessão do site sem `client_id`,
  expirado, outra conta, erro do servidor), a leitura paginada dos registros, o cache do catálogo
  e as variáveis.
- `apps/server/test/static-publish.test.ts`: reescritas e função no `vercel.json`.
- `apps/web/test/connect.test.ts`: `/oauth/consent` → `#/connect`, código malformado e retornos
  aceitos ou recusados.
- `packages/core/src/interchange/claude-pack.test.ts`: `sectionsOnly`.
- `supabase/checks/20261217_connected_apps_tests.sql`: políticas (§3.3).

## 8. Pendências

- [ ] Configuração do §6 no projeto do Supabase (mantenedor).
- [ ] Testar de ponta a ponta com o Claude (site e Claude Code) depois do deploy: registro,
      consentimento, renovação do token e as seis ferramentas. Registrar aqui o resultado.
- [ ] Tela de apps conectados no menu da conta, com revogação (§3.5).
- [ ] Ferramentas de gravação (ex.: salvar uma lista sugerida como deck novo). Fora desta versão
      por decisão de projeto; exigiriam afrouxar a §3.3 só para `insert` de decks novos.
