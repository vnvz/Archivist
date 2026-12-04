# 13 — Exportar para o Claude (auxiliar de metagame) e link do painel no menu da conta

Status: **implementada em 2026-12-04.** Parte A na versão 0.15.1 (migração aplicada pelo usuário
em 2026-12-04); parte B na versão 0.16.0 (Fase 29), com a tela chamada **Metagame** em `#/metagame`
(pedido do usuário; a interface não cita o Claude, só o nome do arquivo). Respostas do §B.5
(2026-12-04): Maybeboard ligado por padrão e marcado; torneios e binders todos de uma vez; tierlists
fora. O e2e ficou em `e2e/metagame.e2e.mjs`. Função **pessoal do mantenedor**: só contas
da lista `admins` veem. Duas entregas separadas: **A** (hotfix, `0.15.1`) e **B** (fase nova,
`0.16.0`).

## 1. Problema

O mantenedor quer discutir metagame, estratégias, decklists e regras com o Claude a partir dos
próprios dados: decks, wantlists, log de torneios e binders. Isso tem que funcionar **sem custo
extra**, sem chave de API e sem expor nada a outros usuários.

Ligar o site à API da Anthropic foi descartado: a cobrança é por uso, a chave ficaria no servidor e
a rota poderia ser abusada. O app do Claude também não consegue ler os decks no site publicado:

- os dados ficam no IndexedDB e, com conta, no Supabase atrás de RLS;
- o link `#/share/…` leva o deck num fragmento, que nunca é enviado ao servidor;
- a página `/s/<id>` só tem metadados Open Graph e um redirecionamento.

A ponte, então, é um **arquivo**:

```
Archivist ──(pacote .md)──► Projeto "GA Metagame" no app do Claude
                              (instruções §8 + regras + pacote; pesquisa na web)
Archivist ◄──(texto Omnidex)── Claude sugere uma lista → Decks → Importar decklist (já existe)
```

Nenhum servidor, migração de dados de usuário ou dependência nova na parte B.

## 2. Decisões do usuário (2026-12-04)

1. O pacote inclui **decks, wantlists, log de torneios e binders**.
2. **Só a conta do mantenedor**, pela lista `admins` que já existe (`docs/ADMIN.md`).
3. **O usuário escolhe quais decks** entram no pacote.
4. Hotfix junto: o menu da conta (aberto pela foto do perfil) passa a mostrar o link para o
   **painel de administração** (`#/admin`) para administradores. Hoje esse painel não tem link no
   app.
5. Sem chamada à API da Anthropic. A conversa acontece num Projeto do app do Claude.

## 3. Fatos verificados no código (2026-12-04)

- `apps/web/src/account/AccountMenu.tsx`: com conta, o painel tem foto, estado da
  sincronização, "Sincronizar agora", "Meus links", "Sair" e "Excluir conta". Os itens usam
  `className="more-menu__item"`.
- `apps/web/src/features/admin/admin-data.ts`: quem é admin só se descobre chamando a RPC
  `admin_dashboard` (o erro `42501`/`forbidden` vira `AdminForbiddenError`). **Não existe consulta
  barata do tipo "sou admin?"**. Chamar `admin_dashboard` a cada abertura do menu seria pesado.
- `supabase/migrations/20261128000000_usage_and_admin.sql`: a tabela `public.admins (user_id,
  note, created_at)` tem RLS ligado e `revoke all` para `anon` e `authenticated`. O cliente não
  consegue ler a tabela diretamente.
- `apps/web/src/routing.ts`: `#/admin` existe ("sem link no app").
- Exportadores reaproveitáveis em `packages/core/src/interchange/`:
  - `exportOmnidexText({ deck, lookup, ruleset, zones, locale })`, que devolve `ExportResult` com
    avisos;
  - `exportWantlistText(wantlist, getCard, locale, set, ruleset)`;
  - `tournamentText(tournament, labels, options)`, com `includeOpponentNames` e `includeListCode`
    desligados por padrão;
  - `exportBinderText(binder, getCard)`.
- Estatísticas reaproveitáveis:
  - `core/stats/tournament-stats.ts`: `matchRecord`, `gameRecord`, `tournamentStats`, `allRounds`;
  - `core/stats/deck-stats.ts`;
  - `core/rules/validate-deck.ts`.
- Versão atual: `0.15.0` (Fase 28, Binder).

**Confira de novo antes de codar**, porque o código pode ter mudado (fluxo do `CLAUDE.md` §3).

---

## Parte A — Hotfix: link do painel no menu da conta (`0.15.1`)

### A.1 Banco (migração nova)

`supabase/migrations/20261204000000_am_i_admin.sql`, no mesmo padrão de carimbo dos arquivos que
já existem.

```sql
-- Diz só se a conta logada está em `admins`. Não revela quem mais está.
create function public.am_i_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

revoke all on function public.am_i_admin() from public, anon, authenticated;
grant execute on function public.am_i_admin() to authenticated;
```

- **Não** abrir `select` na tabela `admins`.
- Teste em `supabase/checks/`, no mesmo padrão dos arquivos que já existem:
  - `anon` não executa;
  - conta comum recebe `false`;
  - conta admin recebe `true`.
- `docs/DEPLOYMENT.md`: a migração precisa ser aplicada no painel do Supabase. **O usuário aplica**;
  não marque como feito sem confirmação.

### A.2 Site

- `apps/web/src/account/admin-status.ts` (novo):
  - `useIsAdmin(): boolean` chama `am_i_admin()` **uma vez por sessão de login**;
  - guarda o resultado em memória e limpa ao sair ou trocar de conta;
  - em qualquer erro (sem rede, função ainda não aplicada `PGRST202`/404, `42501`) devolve `false`.
    Na dúvida, esconde.
- `AccountMenu.tsx`: para admin, um item **"Painel de administração"** que navega para `#/admin` e
  fecha o menu. Ele fica depois de "Meus links", com o mesmo estilo `more-menu__item`.
- O item também abre a parte B, item **"Exportar para o Claude"**, quando ela existir.
- Esconder o link é só conforto. **Quem decide o acesso continua sendo o banco** (`admin_dashboard`
  recusa quem não é admin), como no `ADMIN.md` §1.
- Textos em `en.ts` e `pt-BR.ts`: "Admin dashboard" / "Painel de administração".

### A.3 Testes e entrega

- Teste unitário do `useIsAdmin`, ou da função pura que interpreta a resposta: `true`, `false`,
  erro → `false`.
- e2e no padrão do `e2e:account`, com o Supabase simulado:
  - admin vê o item e ele abre `#/admin`;
  - conta comum não vê;
  - RPC com erro não vê.
- `bun run check`, `bun run e2e`, `ADMIN.md` (§1: agora há link para admins), `CHANGELOG.md`
  (`0.15.1`), versão em `apps/web/package.json`.

---

## Parte B — Exportar para o Claude (`0.16.0`, Fase 29)

### B.1 Domínio (`packages/core/src/interchange/claude-pack.ts`)

Função pura, sem React, rede ou armazenamento. Recebe o locale (o `core` não importa os
dicionários do site).

```ts
interface ClaudePackInput {
  readonly decks: readonly Deck[];            // só os escolhidos, na ordem da lista
  readonly wantlists: readonly Wantlist[];    // vazio = seção omitida
  readonly tournaments: readonly Tournament[];
  readonly binders: readonly Binder[];
  readonly lookup: CardLookup;                // catálogo (getById, findByName)
  readonly rulesets: (format: string) => DeckRuleset | null;
  readonly options: ClaudePackOptions;
  readonly meta: { generatedAt: string; siteVersion: string; catalogDate: string | null };
  readonly locale: Locale;
}

interface ClaudePackOptions {
  readonly includeMaybeboard: boolean;     // padrão: true (ver §B.5)
  readonly includeDeckNotes: boolean;      // padrão: true
  readonly includeOpponentNames: boolean;  // padrão: false (são dados de outras pessoas)
}

function buildClaudePack(input: ClaudePackInput): { markdown: string; warnings: ExportWarning[] };
```

#### Estrutura do Markdown

```markdown
# Archivist — pacote para o Claude
Gerado em 2026-12-04 · Archivist 0.16.0 · catálogo de 2026-12-03 · idioma pt-BR

## Como ler e devolver listas
(bloco fixo, ver abaixo)

## Decks (N)
### <nome do deck>
- Formato: Standard · Champion: <nome> · Status de validação: <legal | N erros | incompleta>
- Contagens: Main 60 · Material 12 · Sideboard 15 · Maybeboard 6
- Erros/avisos de validação: (lista, se houver)
- Curva (Main): 0:4 · 1:10 · 2:14 …  ·  Elementos: …  ·  Tipos: …
- Notas: (texto do deck, se a opção estiver ligada)

```text
(texto Omnidex do deck: # Material Deck / # Main Deck / # Sideboard)
```

Maybeboard (não faz parte do deck):
- 2 <carta>
…

## Wantlists (N)
### <nome>
```text
(exportWantlistText)
```

## Log de torneios (N torneios, R rodadas)
### Retrospecto geral
- Partidas: V-D-E (byes, no shows) · Jogos: V-D-E
- Por Champion adversário: <Champion>: V-D-E · …   (contagem de partidas)
- Por deck usado: <deck>: V-D-E · …

### <torneio> — <data>
(tournamentText, com includeOpponentNames conforme a opção e includeListCode: false)

## Binders (N)
### <nome> — <total> cartas
(exportBinderText)
```

O **bloco fixo "Como ler e devolver listas"** diz ao Claude, no idioma escolhido:

1. Os nomes das cartas são os oficiais, em inglês, e os textos das cartas não estão no pacote.
2. A validação veio do Archivist e pode estar incompleta, conforme o status de cada deck.
3. Para sugerir um deck ou uma mudança, ele deve devolver uma lista completa no **formato de texto
   do Omnidex**, com seções `# Material Deck`, `# Main Deck` e `# Sideboard` e linhas
   `<quantidade> <nome exato da carta>`, num bloco de código. Use como exemplo o formato que o
   próprio exportador gera (`IMPORT-EXPORT.md` §2), sem inventar.
4. O usuário cola esse texto em **Decks → Importar decklist**.

#### Regras

- **Reaproveitar** os exportadores e estatísticas existentes. Não duplicar a lógica de composição
  (`CLAUDE.md` §9).
- Retrospecto por Champion adversário: use `tournamentStats` se ele já agrega por Champion. Senão,
  crie uma função pura em `core/stats/tournament-stats.ts`, com teste.
  - O bye **não** entra no "por Champion" (não há oponente).
  - Rodadas sem Champion registrado entram como "(não registrado)".
- Cartas fora do catálogo saem com o `nameSnapshot` e a marca "(fora do catálogo)", além de um
  aviso. **Nunca somem.**
- Ordem estável, igual à das listas na tela, para o arquivo não mudar à toa entre exportações.
- **Nunca incluir:**
  - fotos de torneios;
  - e-mails ou ids de conta;
  - preços (ficam de fora nesta versão: mudam todo dia e só aumentariam o arquivo).
- Escapar o que for texto do usuário (nomes, notas, comentários) para não quebrar o Markdown.
  Sem cercas de código abertas: neutralize `` ``` `` dentro das notas.

### B.2 Site

- **Rota** `#/claude` em `routing.ts`, no comentário de rotas: "pacote para o Claude, só admin; sem
  link fora do menu da conta". A tela fica em `apps/web/src/features/claude-pack/` e é carregada sob
  demanda, como as outras (`ui/lazy.ts`).
- **Acesso:**
  - sem conta ou não admin (`useIsAdmin` da parte A): a tela mostra "esta conta não tem acesso",
    com o mesmo texto e estilo do painel;
  - o item "Exportar para o Claude" do menu da conta só aparece para admin.
  - O bloqueio é **só de interface**, e isso é aceitável aqui: a exportação lê apenas os dados
    locais da própria pessoa e não chama servidor, então não há o que proteger no banco. Registre
    isso no `ADMIN.md`.
- **Tela**, em uma coluna e responsiva:
  1. **Decks:**
     - lista com caixa de seleção, nome, Champion e formato;
     - busca por nome e filtro por pasta (reaproveite o filtro da lista de decks, se for simples);
     - "Marcar todos" e "Desmarcar todos";
     - começa **sem nenhum marcado**.
  2. **Incluir:** wantlists, log de torneios e binders. Cada um é uma caixa ligada por padrão,
     com a contagem ao lado, por exemplo "Wantlists (3)". Torneios e binders entram todos; não há
     seleção individual nesta versão.
  3. **Opções:**
     - Maybeboard dos decks (ligado);
     - notas dos decks (ligado);
     - nomes dos oponentes (**desligado**, com a explicação curta de que são dados de outras
       pessoas).
  4. **Resumo:** tamanho estimado (KB e caracteres) e avisos (cartas fora do catálogo). Acima de
     ~500 KB, aviso de que o Projeto pode ficar pesado e sugestão de tirar os binders.
  5. **Ações:**
     - **Baixar `.md`** (nome `archivist-claude-AAAA-MM-DD.md`, `text/markdown;charset=utf-8`);
     - **Copiar** (reaproveite `features/export/copy-button.tsx`).
- **Estados:**
  - catálogo carregando: desativar as ações com o motivo;
  - nada selecionado (nenhum deck e nenhuma seção): ações desativadas com "Escolha algo para
    exportar";
  - sucesso: avisar por `aria-live`.
- **Dados:** os mesmos repositórios IndexedDB das telas de lista. Funciona sem rede, desde que o
  catálogo esteja em cache.
- **Contagens de uso:** **não** registrar evento novo (`core/usage`). É uma função pessoal.
- **Textos** todos em `en.ts` e `pt-BR.ts`. O bloco fixo do pacote vem do `core`, por locale.

### B.3 Testes

- **`core`** (`claude-pack.test.ts`), com as fixtures reais que já existem (Silvie e outras):
  - um deck: título, contagens, bloco Omnidex idêntico ao `exportOmnidexText` do mesmo deck;
  - Maybeboard ligado e desligado; notas ligadas e desligadas;
  - nomes de oponentes ligados e desligados (o nome não aparece em lugar nenhum quando desligado);
  - retrospecto por Champion, com bye, rodada sem Champion e no show;
  - carta fora do catálogo: aparece marcada e gera aviso;
  - nota com `` ``` `` e `#`: não quebra a estrutura;
  - seções vazias são omitidas; nenhuma seleção dá Markdown só com o cabeçalho;
  - mesma entrada dá a mesma saída (determinismo), em `en` e `pt-BR`.
- **e2e** (`e2e/claude-pack.e2e.mjs`, padrão `e2e:account` com o Supabase simulado):
  - admin abre pelo menu, marca dois decks, baixa o arquivo, e o conteúdo tem os dois decks e as
    seções;
  - não admin em `#/claude` vê "sem acesso";
  - axe nos três temas, celular 360 px.
- `bun run check` e `bun run e2e`.

### B.4 Documentação e versão

- `IMPORT-EXPORT.md`: §9 "Pacote para o Claude", com formato, opções e o que nunca entra.
- `ADMIN.md`: funções de admin no menu e bloqueio só de interface na exportação.
- `ARCHITECTURE.md`: módulo novo.
- `ROADMAP.md`: Fase 29.
- `docs/specs/README.md`: status.
- `CHANGELOG.md` (`0.16.0`) e versão.

### B.5 Dúvidas em aberto (resolver com o usuário antes da parte afetada)

1. **Maybeboard ligado por padrão.** O `CLAUDE.md` manda deixá-lo fora das exportações
   *competitivas* por padrão. Este pacote não é competitivo e o Maybeboard serve à discussão, por
   isso a proposta é ligado e marcado como "não faz parte do deck". Confirmar.
2. **Escolha de torneios e binders.** Proposta: todos de uma vez nesta versão. Escolher um a um
   (como os decks) fica para depois, se fizer falta.
3. **Tierlists.** O usuário não as pediu; ficam fora. Incluir?

### B.6 Ordem de implementação

1. Parte A completa e entregue (`0.15.1`); o usuário aplica a migração.
2. `claude-pack.ts` com testes.
3. Rota, tela e i18n.
4. Item no menu da conta.
5. e2e, documentação e versão (`0.16.0`).

---

## 8. Apêndice: instruções do Projeto "GA Metagame" (fora do código)

Para o usuário colar nas instruções de um Projeto novo no app do Claude. **Não** faz parte do
site. Arquivos sugeridos para o conhecimento do Projeto:

- o pacote `.md` mais recente (substitua o anterior a cada exportação);
- as regras oficiais (Comprehensive Rules);
- o *Tournament Rules Guide*.

```text
Você é meu auxiliar de metagame de Grand Archive TCG. Meus dados estão no arquivo
"archivist-claude-*.md" mais recente deste Projeto: decks (com validação e curva),
wantlists, log de torneios (meus confrontos reais) e binders (minha coleção).

Como trabalhar:
- Para metagame, decklists, resultados de torneios, banlist e discussões da comunidade,
  pesquise na web (r/GrandArchiveTCG, Omnidex, sites de torneios, Discord público quando
  indexado) e cite os links. Diga a data das fontes; o meta muda rápido.
- Nunca invente winrates, resultados ou listas. Se não achar dado, diga que não achou.
  Diferencie dado publicado de opinião da comunidade e da sua própria análise.
- Use meu log de torneios para falar dos meus matchups reais, deixando claro o tamanho
  da amostra (poucas partidas não provam nada).
- Para dúvidas de regras, consulte os documentos de regras do Projeto e cite a seção.
  Se a regra não estiver clara, diga isso em vez de supor.
- Ao sugerir cartas, considere o que já tenho no binder e o que está nas wantlists.
- Ao propor um deck ou mudança, entregue a lista completa no formato de texto do Omnidex
  (seções "# Material Deck", "# Main Deck", "# Sideboard"; linhas "<qtd> <nome exato>"),
  num bloco de código, para eu importar no Archivist.
- Responda em português.
```
