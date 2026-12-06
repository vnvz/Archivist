# Painel de administração e contagens de uso

> Estado: **implementado (2026-11-28, versão 0.14.0)**. Testes unitários passam; falta aplicar a
> migração no Supabase, cadastrar o administrador e conferir no navegador (§6). Nada aqui foi
> validado com dados reais ainda.

## 1. O que é

Uma página, `#/admin`, para o mantenedor ver **como o site está sendo usado e se está saudável**.
É **somente leitura** e mostra só **números agregados**: nenhum e-mail, nome, deck ou texto de
relato.

- **Link só para administradores (0.15.1, spec 13 parte A).** O menu da conta (foto do perfil)
  mostra "Painel de administração", depois de "Meus links", apenas quando a função
  `am_i_admin()` responde `true` para a conta logada. O site pergunta **uma vez por login**
  (`apps/web/src/account/admin-status.ts`), guarda a resposta em memória e a esquece ao sair ou
  trocar de conta. Qualquer erro (sem rede, função não aplicada, `42501`) esconde o link. Quem
  digita o endereço sem ser administrador continua vendo "esta conta não tem acesso".
- **Quem pode ver é decidido pelo banco**, não pela tela (§4). Esconder o link é só conforto.
- Migração `20261204000000_am_i_admin.sql` **aplicada no Supabase pelo usuário em 2026-12-04**, com
  os casos de `supabase/checks/20261204_am_i_admin_tests.sql` conferidos ("tudo certo").

### 1.1 Outras funções de administrador: Metagame (0.16.0, spec 13 parte B)

O menu da conta também mostra **"Metagame"** (`#/metagame`) para administradores: monta o pacote
Markdown para o projeto de metagame do mantenedor (`docs/IMPORT-EXPORT.md` §9). Aqui o bloqueio é
**só de interface** (`useAdminStatus`: sem conta, conta comum ou erro → "esta conta não tem acesso"), e
isso é aceitável: a tela lê apenas os dados deste aparelho (IndexedDB) e não chama nenhum servidor, então
não há nada a proteger no banco. Quem burlar a tela só exporta os próprios dados. Ela também não conta
uso (`page_view` nem `feature`).

Escolhas do usuário (2026-11-28): contagens anônimas agregadas (em vez de usar só os dados que já
existem no banco) e login Google/Discord com lista de administradores no banco (em vez de token).

## 2. O que o painel mostra

| Bloco | Origem | Observações |
| --- | --- | --- |
| Visitantes por dia, telas abertas | contagens de uso | Visitante = único **por dia** (a mesma pessoa em dois dias conta duas vezes) |
| Funções usadas | contagens de uso (`feature`) | Deck criado/importado, imagem, texto Omnidex, link de compartilhamento, código do deck, mão de exemplo, link curto |
| Telas abertas | contagens de uso (`page_view`) | Só o nome da tela, nunca o id do deck |
| Público | contagens de uso (`ctx_*`) | Aparelho, tema, idioma, app instalado × navegador, versão do site; **uma vez por abertura do site** |
| Contas e dados | banco (`auth.users`, `user_records`, `shared_links`) | Total, ativas em 7/30 dias, novas por dia, provedor, itens sincronizados por tipo, links curtos |
| Saúde | `/api/catalog/meta`, `/api/prices/meta`, contagens | Idade do catálogo e dos preços (marcados se > 48 h), erros do navegador por dia e por tela |
| Feedback | banco (`feedback`) | Só contagens (abertos, por tipo). As mensagens continuam no Supabase (Table Editor → feedback) |

Os dias são em **UTC**. Período: 7, 30 ou 90 dias. Cada gráfico tem a tabela com os mesmos números
(recolhida) e distingue as séries por traço, não só por cor.

**Limites do que dá para saber:** o servidor só vê o que o site envia. Funções que não estão na
lista (§5) não aparecem. Quem ativa "Do Not Track"/"Global Privacy Control" não é medido, e
bloqueadores de anúncio podem barrar `/api/usage`: os números são um **piso**, não um censo.

## 3. Como funciona

```
navegador ──(lote de eventos, sendBeacon)──► POST /api/usage ──(chave secreta)──► record_usage()
                                              valida · limita · HMAC                │
                                                                                    ▼
                                                                       usage_daily (contagens)
                                                                       usage_visitors (2 dias)

navegador (conta admin) ──(sessão Supabase)──► admin_dashboard() ──► só números
                                               recusa quem não está em `admins`
```

- **Domínio** (`packages/core/src/usage/usage.ts`): lista fechada de eventos e dimensões,
  validação, sinais de privacidade e agregações do painel. Testes ao lado.
- **Coleta** (`apps/server/src/usage/`, `api/usage.ts`): mesmo padrão do formulário de contato.
- **Banco** (`supabase/migrations/20261128000000_usage_and_admin.sql`).
- **Site** (`apps/web/src/usage/usage.ts`) e **painel** (`apps/web/src/features/admin/`).

## 4. Segurança e privacidade

**Quem lê (administração)**

- `admins` só é editável pelo SQL Editor: RLS ligado e nenhum privilégio para `anon` nem
  `authenticated`.
- `am_i_admin()` (`20261204000000_am_i_admin.sql`) é `security definer` e responde só sobre a
  própria conta (`auth.uid()`): não revela quem mais é admin e não abre `select` em `admins`.
  `anon` não executa. Casos de teste em `supabase/checks/20261204_am_i_admin_tests.sql`.
- `admin_dashboard()` é `security definer`, devolve só contagens e levanta `forbidden` (`42501`)
  se `auth.uid()` não estiver em `admins`. Chamá-la direto pela API com outra conta não devolve
  nada. `anon` não tem permissão de execução.
- Tudo é leitura. Não existe função, rota nem botão que altere dados a partir do painel.
- A página não esconde nada no navegador: ela só pede e desenha o que o banco entregou.

**Quem escreve (coleta)**

- Só o servidor grava (`record_usage` é executável apenas pela `service_role`). A chave secreta
  nunca vai ao navegador.
- O corpo é limitado a 2 KB e a 20 eventos; evento ou dimensão fora da lista é descartado. Texto
  livre (busca, nome, id) **não passa**.
- Limites no banco: 120 requisições/hora e 600/dia por origem, 50 000/dia no total. Excedeu:
  responde 429 e nada é somado. Reaproveita `feedback_rate_hit`.
- Quem poderia inflar os números: qualquer um que envie lotes válidos, até esses limites. Os
  números são para tendência, não para auditoria.

**Privacidade**

- Guardam-se **só totais por dia e evento** (`usage_daily`). Nunca um registro por pessoa.
- Sem cookies e sem identificador no aparelho.
- Visitantes únicos: o servidor calcula `HMAC(sal, "usage-visitor|dia|IP|navegador")`. Muda todo
  dia, não liga um dia ao outro, é apagado após 2 dias (como o código de origem do formulário de
  contato) e o IP nunca é guardado. O sal é o `FEEDBACK_ORIGIN_SALT`.
- `Do Not Track` e `Global Privacy Control` desligam a medição no site **e** no servidor.
- A **Política de Privacidade** foi atualizada junto (seção "Usage counts" / "Contagens de uso"; a
  frase "não usamos ferramentas de análise" passou a dizer "de terceiros"). **Atualize-a sempre
  que um evento novo mudar o que é medido.**

## 5. Eventos medidos

Lista fechada em `packages/core/src/usage/usage.ts` (`USAGE_EVENTS`):

| Evento | Dimensão | Quando |
| --- | --- | --- |
| `page_view` | tela (`decks`, `deck`, `catalog`, …) | A cada troca de tela; `admin`, `metagame` e `feedback` não contam |
| `feature` | `deck-create`, `deck-import`, `export-image`, `export-omnidex`, `export-link`, `export-code`, `sample-hand`, `short-link-create` | Ação **concluída** (cópia feita, arquivo baixado, deck salvo) |
| `client_error` | tela ou `other` | Erro não tratado do código do site (o mesmo gatilho de `/api/client-error`) |
| `ctx_device` / `ctx_theme` / `ctx_locale` / `ctx_mode` / `ctx_version` | aparelho, tema, idioma, instalado, `x.y.z` | Uma vez por abertura do site |
| `visitor` | — | **Só o servidor cria**: primeiro envio do dia de cada código |

**Acrescentar um evento ou função:** (1) incluir o valor em `USAGE_FEATURES` (ou criar o evento)
em `core/usage/usage.ts`; (2) chamar `track('feature', '<valor>')` no ponto onde a ação conclui;
(3) incluir o rótulo em `admin.features` nos dois idiomas (`en.ts`, `pt-BR.ts`); (4) conferir se a
Política de Privacidade ainda descreve o que é medido. O TypeScript não acusa rótulo faltando em
`features` (o painel mostra a chave crua), então confira o rótulo à mão.

## 6. Configuração (uma vez)

1. **Pré-requisito:** a migração `20261119000000_feedback.sql` já aplicada (o formulário de
   contato). A coleta usa as mesmas variáveis dele: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`,
   `FEEDBACK_ORIGIN_SALT` (≥ 16 caracteres). Nada novo a configurar na Vercel.
2. No Supabase, **SQL Editor**: rodar `supabase/migrations/20261128000000_usage_and_admin.sql`.
3. Cadastrar o administrador, com o e-mail da conta que você usa para entrar no site:

   ```sql
   insert into public.admins (user_id, note)
   select id, 'owner' from auth.users where email = 'seu-email@exemplo.com';
   ```

   Deve afetar **1 linha**. (Para remover: `delete from public.admins where user_id = '<id>';`.)
4. Publicar a 0.14.0 (de preferência num deploy de *preview* antes da `main`).
5. **Conferir:**
   - Abrir o site publicado, navegar por algumas telas e esperar ~10 s (o envio é em lote).
     No Supabase, *Table Editor → usage_daily*: aparecem linhas de hoje (`page_view`, `visitor`,
     `ctx_*`).
   - Entrar no site com a conta cadastrada e abrir `#/admin`: o painel carrega.
   - Entrar com **outra** conta (ou sem conta) e abrir `#/admin`: "não tem acesso" / pede login.
   - Com o DevTools: ativar "Global Privacy Control"/DNT e confirmar que nada é enviado.
6. **Desligar:** `USAGE_ENABLED=false` na Vercel (novo deploy) para de contar sem mexer no código.
   Para apagar o que foi guardado: `truncate public.usage_daily, public.usage_visitors;`.

## 7. Testes

- `packages/core/src/usage/usage.test.ts`: validação do lote (descarta texto livre e dimensões
  fora da lista, corta no limite), sinais de privacidade, aparelho, agregações e a leitura da
  resposta do banco.
- `apps/server/test/usage.test.ts`: o handler (204, inclusive desativado; 400, 405, 413, 415, 429, 503 na falha; DNT/GPC;
  o IP nunca chega ao destino; o código de visitante muda por dia) e o destino Supabase.
- `apps/server/test/usage-route.test.ts`: a rota `POST /api/usage` no Elysia.
- `apps/web/test/usage.test.ts`: quando o site mede e quais telas contam.
- `apps/web/test/admin-status.test.ts`: leitura da resposta de `am_i_admin` (só `true` sem erro),
  uma pergunta por conta, esquecer ao sair, resposta atrasada de outra conta descartada.
- `e2e/account.e2e.mjs`: conta comum não vê o link; admin vê e abre `#/admin`; função ausente
  (404) não vê.

- `e2e/admin.e2e.mjs` (2026-12-05, versão 1.1.0): o painel com o `admin_dashboard` simulado na
  rede do navegador, com as mesmas chaves da função SQL e a mesma recusa (`42501`). Confere os
  números de cada indicador, as seções, os nomes de provedores e tipos, a saúde com o total de
  cartas do servidor real, a troca de período (pede 7 dias ao banco), Atualizar, que a tela não
  entra nas contagens de uso, conta comum recusada, falha com Tentar novamente, sem login,
  desktop e 390 px sem rolagem horizontal e axe nos três temas.

**Não coberto ainda:** o SQL da migração (sem banco local de teste).

## 8. Pendências e ideias

- Aplicar a migração, cadastrar o admin e conferir com dados reais (§6).
- Alertas (por exemplo, e-mail se o catálogo passar de 48 h ou se os erros dispararem). Hoje o
  painel só mostra; quem avisa é você abrindo a página.
- Eventos de wantlists, tierlists e torneios (hoje só contam como telas abertas).
- Fuso de São Paulo em vez de UTC, se o corte à meia-noite UTC (21 h) atrapalhar a leitura.
