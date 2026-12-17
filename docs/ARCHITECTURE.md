# Arquitetura

> Este documento descreve a estrutura atual e as decisões que orientam o projeto. Atualize-o
> sempre que uma decisão mudar.

## 1. Stack

Segue a stack preferencial definida nas instruções do projeto:

| Camada | Tecnologia | Situação |
| --- | --- | --- |
| Runtime, gerenciador de pacotes, workspaces, testes | **Bun** (`bun install`, `bun test`) | Em uso |
| Frontend | **React 19 + TypeScript** | Em uso |
| Build/dev do frontend | **Vite** (`@vitejs/plugin-react`) | Em uso |
| Backend | **ElysiaJS + TypeScript** (`apps/server`) | Em uso — serve o catálogo |
| Comunicação front ↔ back | REST (`/api/*`) | Em uso |
| Lint/format | ESLint (flat config, typescript-eslint, react-hooks) + Prettier | Em uso |
| Type-check | `tsc --noEmit` (TypeScript 5.8, modo estrito) | Em uso |

Princípio: **nenhuma dependência sem justificativa**. Dependências de runtime: `react` e
`react-dom` (web), `@fontsource-variable/cinzel` e `@fontsource/alice` (web: fontes da marca e
dos títulos, ver §5.6) e `elysia`
(servidor). Validação de JSON externo, cliente HTTP, cache
(IndexedDB), roteamento (hash), comunicação entre abas (`BroadcastChannel`) e compressão usam
APIs nativas do navegador/Bun.

Dependências só de desenvolvimento com justificativa específica:
- `fake-indexeddb` (web): implementação de IndexedDB em memória para testar o repositório de
  decks real no `bun test` (o Bun não tem IndexedDB).
- `playwright-core` (raiz): driver do protocolo do Chromium para os testes ponta a ponta em
  `e2e/`; usa o Edge/Chrome já instalado (não baixa navegadores).
- `axe-core` (raiz): motor de regras WCAG para a auditoria de acessibilidade em `e2e:a11y`.

## 2. Organização (monorepo com Bun workspaces)

```
.
├── apps/
│   ├── web/                     # @ga-deckbuilder/web — React + Vite (somente UI)
│   │   ├── src/
│   │   │   ├── main.tsx, App.tsx
│   │   │   ├── styles/          # CSS por área (tokens, base, layout, telas…); index.css importa na ordem da cascata
│   │   │   ├── routing.ts       # navegação por hash (#/ início, #/decks, #/decks/:id, #/catalog, #/wants, #/wants/:id)
│   │   │   ├── services.ts      # instâncias compartilhadas (cache, servidor, repositórios de decks e wantlists)
│   │   │   ├── account/         # conta opcional (Supabase): login, menu, sincronização em segundo plano
│   │   │   ├── catalog/         # cliente REST, cache IndexedDB, contexto e status do catálogo
│   │   │   ├── prices/          # preços do TCGplayer: cliente REST, cache IndexedDB próprio, contexto, moeda
│   │   │   ├── persistence/     # banco do usuário (decks e wantlists), salvamento automático, avisos entre abas
│   │   │   ├── features/
│   │   │   │   ├── catalog-browser/  # busca, filtros, grade e detalhe (com modo "adicionar ao deck")
│   │   │   │   ├── decks/            # lista de decks e ações (criar, renomear, duplicar, excluir)
│   │   │   │   ├── deck-editor/      # editor: painel do deck, indicador de salvamento
│   │   │   │   ├── export/           # exportação do deck e peças comuns (imagem, copiar, baixar)
│   │   │   │   └── wantlists/        # seção Wantlist: lista, editor, exportação, adicionar pelo catálogo/deck
│   │   │   ├── lib/idb.ts       # utilitários do IndexedDB
│   │   │   └── ui/              # componentes genéricos (ChipGroup, CardImage, Modal)
│   │   └── test/                # testes do repositório e do salvamento automático
│   └── server/                  # @ga-deckbuilder/server — Bun + Elysia
│       ├── src/
│       │   ├── index.ts         # bootstrap (config, serviços, listen)
│       │   ├── app.ts           # rotas REST (Elysia)
│       │   ├── config.ts        # variáveis de ambiente
│       │   ├── catalog/         # sincronização, serviço em memória, persistência do snapshot
│       │   └── prices/          # preços: busca no TCGCSV/Frankfurter, casamento, serviço, build estático
│       └── test/
├── packages/
│   ├── core/                    # @ga-deckbuilder/core — domínio puro
│   │   ├── src/
│   │   │   ├── domain/          # Card, Deck, zonas, funções puras
│   │   │   ├── catalog/         # snapshot, carregamento (cache/servidor), busca, facetas, imagens
│   │   │   ├── interchange/     # contratos de importadores/exportadores
│   │   │   └── sync/            # sincronização com a conta (motor puro; ver ACCOUNTS.md)
│   │   └── test/fixtures/       # decklists de exemplo (Omnidex)
│   ├── gatcg-api/               # @ga-deckbuilder/gatcg-api — integração com api.gatcg.com
│   │   ├── src/                 # config, http, errors, dto, parse, mappers, client
│   │   └── test/                # testes + fixtures reais da API
│   └── prices-api/              # @ga-deckbuilder/prices-api — TCGCSV (preços) e Frankfurter (câmbio)
│       ├── src/                 # tcgcsv, frankfurter
│       └── test/                # testes + fixtures reais
├── e2e/                         # testes ponta a ponta em navegador headless (bun run e2e)
├── docs/
└── package.json                 # workspaces e scripts raiz
```

Pacotes consomem o código-fonte TypeScript uns dos outros diretamente (`exports` aponta para
`src/index.ts`); não há etapa de build intermediária. Bun e Vite transpilam o TS na hora.

### Regras de dependência

```
apps/web    ──► @ga-deckbuilder/core
apps/server ──► @ga-deckbuilder/gatcg-api ──► @ga-deckbuilder/core
apps/server ──► @ga-deckbuilder/prices-api ──► gatcg-api (HttpClient, leitores de JSON), core
```

- `core` **não importa nada** do projeto nem de frameworks (React, Elysia, HTTP, IndexedDB).
  A regra é imposta pelo ESLint (`no-restricted-imports`).
- `gatcg-api` depende apenas de `core` e de APIs web padrão (`fetch`). Exporta também o
  `HttpClient` (com cabeçalhos extras opcionais e `requestText`) e os leitores de JSON de
  `parse.ts`, reutilizados por `prices-api` para não duplicar timeout, novas tentativas e erros
  tipados.
- `prices-api` depende de `core` (tipos) e `gatcg-api`; só o servidor/build o usa. O navegador
  nunca fala com o TCGCSV nem com o Frankfurter (§5.16).
- **Somente o servidor fala com a API oficial** para dados de catálogo. O frontend fala com o
  servidor (REST) e acessa `api.gatcg.com` apenas para imagens de cartas.
- Tipos trocados entre servidor e frontend (`CatalogSnapshot`, `CatalogMeta`, `PriceSnapshot`,
  `PriceMeta`) ficam em `core`.

## 3. Fluxo do catálogo

```
api.gatcg.com ──(51 páginas, ~48 s)──► server: syncCatalog ──► CatalogService (memória + disco)
                                                                    │  GET /api/catalog/meta
                                                                    │  GET /api/catalog (gzip, ETag)
web: loadCatalog ◄──────────────────────────────────────────────────┘
  └─ IndexedDB (cache local) ──► UI
```

1. **Servidor** (`apps/server`): na inicialização carrega o snapshot salvo em disco; se não
   existir ou tiver mais de `CATALOG_REFRESH_HOURS`, sincroniza com a API oficial. Repete a
   sincronização periodicamente. Falhas mantêm o snapshot anterior; se ainda não
   houver snapshot nenhum, tenta de novo em 30 s, dobrando até 15 min. Detalhes em
   `API-INTEGRATION.md` §5.
2. **Frontend** (`loadCatalog`, em `core`): entrega imediatamente o snapshot do IndexedDB, consulta
   `/api/catalog/meta` e só baixa `/api/catalog` (~640 KB gzip) se a versão mudou. Sem
   servidor, segue com o cache ("modo offline"); sem cache e sem servidor, mostra erro com
   opção de tentar novamente.
3. Busca e filtros rodam **em memória** sobre o snapshot (2.535 cartas): `buildCardIndex`
   pré-calcula texto normalizado, palavras de tipos/classes/subtipos, raridades, sets e a
   edição padrão; `searchCatalog` filtra, ordena e devolve cada carta com a **edição exibida**
   (§3.1); `buildFacets` monta as opções de filtro a partir das listas oficiais. A UI usa
   `useDeferredValue` para manter a digitação fluida e renderiza a grade em lotes de 60.
   - **Texto livre** (F02, 2026-11-19): cada palavra precisa aparecer no nome (trecho de
     palavra; no efeito também, se ativado) **ou** ser uma palavra inteira de um tipo, classe
     ou subtipo (`ally`, `guardian`, `spell`; `GREATER BOON` vale como `greater` e `boon`).
     Palavras combinam com E: `guardian ally` = Allies da classe Guardian. Na ordenação
     padrão (nome ↑), quem casa só pelo nome vem antes de quem precisou de tipo/classe/
     subtipo (`textMatch`); outra ordenação escolhida é aplicada sem essa regra. Os valores
     vêm da API em inglês: em pt-BR também se digita "ally", não "aliado".

### 3.1 Edição exibida (2026-11-19)

Uma carta tem várias edições (coleções, raridades e artes diferentes). Coleção e raridade são
**filtros de edição** e valem para a mesma edição: "SP2 + raridade 2" só traz cartas com uma
edição SP2 de raridade 2 (antes, cada filtro era testado contra todas as edições, e Aesan
Protector entrava sem ter essa edição).

- **Regra única** (`resolveDisplayEdition`, `core/domain/card.ts`): entre as edições que atendem
  ao critério, a edição padrão (`getDefaultEdition`) se ela atender; senão, a de menor número de
  colecionador pela parte numérica (`018` antes de `041`), depois o número completo (`048A`
  antes de `048B`) e, em empate, o `id`. Usada pelo catálogo (`displayEditionFor`, critério =
  todos os filtros de edição) e pelo filtro de coleção da wantlist (`editionInSet`).
- **Sem filtro de edição:** a edição padrão, como antes.
- **Onde vale:** arte e brilho foil da grade (`CardGrid`, também no painel de busca dos editores),
  edição inicial do detalhe aberto pelo catálogo, e a ordenação por coleção/número e por
  raridade. O detalhe aberto por uma entrada do deck continua na edição do deck; adicionar pelo
  "+" ou arrastando não fixa a edição exibida.
- **Dupla-face:** a face de trás vem da própria edição exibida (`otherFaces`), então o verso
  acompanha a coleção.
- **Custo:** o índice guarda a edição padrão; a edição exibida só é resolvida para as cartas que
  passam nos outros filtros, e só quando há filtro de edição (busca < 0,25 ms no catálogo
  inteiro).

## 4. Módulos e responsabilidades

| Módulo | Responsabilidade | Etapa |
| --- | --- | --- |
| `core/domain` | `CatalogCard`, `Deck`, `DeckEntry`, zonas, helpers puros | 0 |
| `core/domain/deck-ops.ts` | Operações puras de deck (adicionar, quantidade, mover, renomear, formato, duplicar) | 3 |
| `core/domain/deck-schema.ts` | Leitura validada e migração de decks salvos (`schemaVersion`) | 3 |
| `core/domain/deck-repository.ts` | Contrato `DeckRepository`, controle de revisão, implementação em memória | 3 |
| `core/catalog` | `CatalogSnapshot`/`CatalogMeta`, guardas estruturais, `loadCatalog` | 1 |
| `core/interchange/types.ts` | Contratos `DeckExporter`, `DeckImporter`, `CardLookup` | 0 (impl. na 5) |
| `gatcg-api` | HTTP (timeout, retry, erros tipados), validação de JSON, mapeamento | 0 |
| `server/catalog` | Sincronização completa, serviço com refresh periódico, snapshot em disco | 1 |
| `server/app.ts` | Rotas REST (`/api/health`, `/api/catalog/meta`, `/api/catalog`) | 1 |
| `core/catalog/search.ts`, `facets.ts` | Índice, busca, filtros, ordenação e facetas | 2 |
| `core/rules/zone-eligibility.ts` | Zonas que aceitam cada carta, segundo `whitelist`/`blacklist` do ruleset oficial | 3 |
| `web/catalog` | Cliente REST, cache IndexedDB, `useCatalog` (com novas tentativas), contexto, status | 1–2 |
| `web/features/catalog-browser` | Tela de catálogo: busca, filtros, grade, diálogo de detalhes | 2 |
| `web/ui` | Componentes genéricos reutilizáveis | 2 |
| `core/rules/validate-deck.ts` | Validação do deck pelo ruleset oficial (status válido/inválido/incompleto, erros por regra e carta) | 4 |
| `web/features/deck-editor/validation.tsx` | Painel de validação, selos por carta e status na lista de decks | 4 |
| `core/interchange/omnidex-text.ts`, `card-lookup.ts` | Importação do texto do Omnidex (prévia, ambiguidades, sugestões, criação do deck) | 5 |
| `core/interchange/omnidex-text-export.ts` | Exportação no texto do Omnidex | 5 |
| `core/interchange/deck-code.ts` | Código do deck (`GADB1`): exportar e importar o deck inteiro | 5 |
| `core/stats/deck-stats.ts` | Estatísticas por zona: curva de custo e tipo de custo, elementos, tipos, raridade (pela edição escolhida), cópias por carta, Floating Memory | 5/6 |
| `web/features/import` | Tela de importação com prévia (texto do Omnidex ou código) | 5 |
| `web/features/export` | Diálogo Exportar: imagem (canvas), Omnidex e código | 5 |
| `web/features/deck-editor/stats.tsx` | Painel "Estatísticas" do editor (uma zona por vez, escolhida pelo usuário) | 6 |
| `web/features/stats/element-colors.ts` | Cores por elemento (só visual), usadas no painel e na imagem | 5/6 |
| `web/persistence` | Repositório IndexedDB, `DeckSaver` (salvamento automático), avisos entre abas | 3 |
| `web/features/decks`, `deck-editor` | Lista de decks (favoritos, pastas, tags, filtros) e editor (diálogo de versões) | 3/7 |
| `web/features/home` | Página inicial (`#/`): apresentação, atalhos e decks recentes | 13 |
| `web/features/share` | Deck aberto por link (`#/share/<código>`), só leitura, "Salvar uma cópia" (`IMPORT-EXPORT.md` §3.1) | 7 |
| `web/lib/edit-history.ts` | Desfazer/refazer genérico (editor de deck e de wantlist); `ui/HistoryButtons.tsx` com botões e atalhos | 11/12 |
| `web/pwa`, `apps/web/pwa/sw.js` | App instalável: registro do service worker, aviso de versão nova, "Instalar app"; modelo do service worker gerado no build (`DEPLOYMENT.md` §1.1) | 8 |
| `web/account/user.ts`, `avatar-image.ts` | Provedor do último login; foto de perfil preparada no navegador (`ACCOUNTS.md` §2.6) | 13 |
| `core/domain/deck-organize.ts` | Pastas, tags, versões salvas e comparação de conteúdos | 7 |
| `core/domain/deck-grouping.ts` | Agrupar e ordenar as cartas de uma zona para exibição (§5.17) | 18 |
| `core/rules/opening-hand.ts` | Spirits nível 0 do Material e quantas cartas cada um compra ao entrar (lido do texto On Enter) (§5.19) | 19 |
| `core/stats/draw-odds.ts` | Compras por turno por formato e probabilidade hipergeométrica exata (§5.19) | 19 |
| `core/stats/sample-hand.ts` | Main Deck embaralhado (Fisher–Yates, aleatoriedade injetável) (§5.19) | 19 |
| `core/domain/tierlist.ts` | Tierlists: modelo, operações puras (cada carta uma vez), cores e contraste do rótulo (§5.22) | 21 |
| `core/domain/tierlist-repository.ts` | Leitura segura e regra de revisão das tierlists gravadas (§5.22) | 21 |
| `core/interchange/tierlist-code.ts` | Código `GATL1`, montagem a partir do código e texto da tierlist (§5.22) | 21 |
| `core/interchange/share-link.ts` | Links curtos: título e resumo da prévia, escape de HTML e código para embutir (§5.23) | 22 |
| `core/interchange/print-sheets.ts` | Folhas de impressão de proxies: cópias, zonas, Vault, dupla-face e páginas de 9 (§5.21) | 20 |
| `core/table/play-table.ts` | Estado da mesa de teste: arranjo inicial, compras por turno e movimento livre entre zonas (§5.20) | 19 |
| `server/web.ts` | Entrega opcional do frontend compilado (CSP, cache, gzip) e CORS para frontend em outro domínio | 8 |
| `core/domain/wantlist.ts`, `wantlist-repository.ts` | Wantlists: modelo, operações (versão, observação, deck → wantlist), leitura segura e contrato de persistência | 12 |
| `core/interchange/wantlist-text.ts` | Wantlist em texto simples (formato próprio, `IMPORT-EXPORT.md` §5) | 12 |
| `web/persistence/user-db.ts` | Banco do usuário (versão e object stores) e operações comuns de registros com revisão | 12 |
| `web/features/wantlists` | Seção Wantlist (lista, editor, exportação) e "Adicionar à wantlist" no catálogo e no editor de deck | 12 |
| `core/sync` | Motor de sincronização local ⇄ nuvem (plano puro, conflito sem perda, bases por conta) | 13 |
| `web/account` | Conta opcional (Supabase, carregado sob demanda), menu no cabeçalho, quando sincronizar | 13 |
| `web/persistence/sync-base-store.ts` | Bases da sincronização no banco do usuário (versão 3) | 13 |
| `core/feedback` | Esquema, limites e saneamento dos relatos do formulário de contato (§5.11) | — |
| `server/feedback`, `api/feedback.ts` | `POST /api/feedback`: validação, limite de envios, Supabase e e-mail ao mantenedor (§5.11) | — |
| `server/client-errors`, `api/client-error.ts`, `web/errors/report-errors.ts` | `POST /api/client-error` (2026-11-27): erros não tratados do código do site, só em produção, no máximo 5 por visita, sem dados pessoais (rota sem ids, arquivo e linha, versão, idioma, navegador); viram uma linha `client-error` no log da Vercel, nada em banco. Política de privacidade atualizada | — |
| `core/moderation` | Filtro de palavrões nos nomes (`checkName`, lista de termos, allowlist; `DECK-VALIDATION.md` §8) | — |
| `web/ui/NameProblem.tsx` | Aviso do filtro ao digitar e bloqueio de exportação com nome recusado | — |
| `web/features/damage-counter`, `web/ui/useWakeLock.ts`, `web/ui/useFullscreen.ts` | Contador de dano de dois jogadores (`#/counter`, §5.12): lógica pura, persistência local, tela cheia, tela sempre acesa | — |
| `web/features/feedback` | Formulário de contato (diálogo, rascunho, contexto técnico, atalhos nas telas de erro) | — |
| `core/prices` | Tipos do snapshot de preços, tabela set → grupo do TCGplayer (e inferência de sets novos), casamento edição → produto, preço do deck (centavos), moeda local (§5.16) | 17 |
| `prices-api` | Clientes do TCGCSV (User-Agent, 100 ms entre requisições) e do Frankfurter, com validação de JSON | 17 |
| `server/prices` | Busca, montagem do snapshot, `PriceService`, build estático que nunca falha, rotas `/api/prices*` | 17 |
| `web/prices`, `web/features/prices` | Carga e cache dos preços, preferência de moeda; bloco de preço no detalhe e painel "Preço do deck" | 17 |
| `web/ui/InfoTip.tsx` | Balão de informação acessível (mouse, foco, toque; Esc esconde), usado no Sideboard em pontos e nos preços | 16/17 |
| `core/domain/binder.ts`, `binder-repository.ts`, `binder-view.ts` | Binder: entradas (carta, edição, acabamento, condição), operações, limites, leitura segura e filtro/ordenação (§5.28) | 28 |
| `core/prices/binder-price.ts` | Valor de referência do binder pela edição e acabamento de cada entrada, inclusive Curio Foil (§5.28) | 28 |
| `core/interchange/binder-text.ts`, `binder-csv.ts` | Texto e CSV do binder; importação com prévia (`IMPORT-EXPORT.md` §8) | 28 |
| `web/features/binders`, `web/features/prices/BinderValue.tsx` | Seção Binder (lista, editor, exportar/importar), "Adicionar ao Binder" no detalhe da carta, valor de referência | 28 |
| `web/account/admin-status.ts` | "Esta conta é admin?" (`am_i_admin()`, uma vez por login; erro = não) para o menu da conta e a tela Metagame (§5.29) | 0.15.1 |
| `core/interchange/claude-pack.ts` | Pacote Markdown de metagame (decks escolhidos, wantlists, torneios, binders) reaproveitando os exportadores e estatísticas (`IMPORT-EXPORT.md` §9) | 29 |
| `web/features/metagame` | Tela Metagame (`#/metagame`, só admin, carregada sob demanda): escolha dos decks, opções, resumo, baixar e copiar (§5.29) | 29 |
| `server/mcp`, `api/mcp.ts` | Conector MCP (`/mcp`): protocolo, login pelo servidor OAuth do Supabase, catálogo e registros da conta, seis ferramentas só de leitura (§5.31, `MCP.md`) | 3.0.0 |
| `web/features/connect` | Tela de consentimento (`/oauth/consent` → `#/connect`) para um app conectado ler a conta (§5.31) | 3.0.0 |

## 5. Decisões principais

### 5.1 Modelo de deck
- `DeckEntry` referencia a carta pelo **`uuid` oficial** (`cardId`), com quantidade separada.
  A zona é a lista onde a entrada está (`deck.zones[zone]`), nunca texto livre.
- `nameSnapshot` guarda o nome da carta ao ser adicionada: o deck continua legível e exportável
  em texto mesmo sem catálogo. O catálogo segue sendo a fonte da verdade.
- `editionId` opcional guarda a impressão preferida (versão alternativa/arte), usada na imagem do
  deck e futuramente na exportação visual; `null` = edição padrão do catálogo. É escolhida no
  detalhe da carta aberto a partir do deck ("Usar esta edição em {zona}"), por entrada (zona).
  Se a edição sumir do catálogo, a exibição volta à padrão sem alterar o deck. Nomes e regras não
  dependem da edição.
- `schemaVersion` permite migrações seguras na persistência (atual: **5**; a versão 1 não tinha
  `revision`, a 2 não tinha a zona `tokens`, a 3 não tinha `favorite` e a 4 não tinha `folder`,
  `tags` e `versions`; os valores novos entram vazios/desmarcados).
- Organização pessoal (`core/domain/deck-organize.ts`): uma pasta por deck (`folder`), várias
  `tags`, e `versions` — cópias do formato e das zonas salvas manualmente ("Salvar versão"), até
  50 por deck, guardadas no próprio registro. Pastas não existem à parte: a lista de pastas é a
  dos decks. Favorito, pasta e tags não alteram `updatedAt`; uma cópia do deck mantém pasta e
  tags, mas não o favorito nem as versões. Migrações em `core/domain/deck-schema.ts`, testadas.
- `revision`: número de gravações; o repositório só grava se a revisão armazenada for a esperada
  (detecta edição em outra aba e prepara sincronização futura).
- **Uma entrada por carta em cada zona**; quantidades inteiras ≥ 1. A mesma carta pode estar em
  zonas diferentes. As operações não impõem regras do jogo (limites de cópias etc.): isso é
  validação — um deck em construção pode estar temporariamente ilegal.
- **Zona `tokens`** (decisão de projeto, 2026-11-13): categoria de apoio, não oficial, para
  cartas geradas pelo jogo ou fora dos decks — tipos **TOKEN, MASTERY e STATUS** (47 cartas no
  catálogo de 2026-11-13). Existe em todos os formatos, não conta para a legalidade e não entra
  em exportações competitivas por padrão.
- Todas as zonas existem em todo deck (listas vazias). **A zona `pantheon` só existe em decks
  criados no formato PANTHEON** (decisão de projeto, 2026-11-13): o formato Pantheon é escolhido
  na criação e não pode ser trocado depois, nem para outro formato nem a partir de outro, para que
  cartas da zona Pantheon nunca fiquem escondidas. Trocas entre STANDARD e DRAFT são livres.
- **Destino ao adicionar** (revisado pelo mantenedor em 2026-11-13): o padrão "Deck" coloca cada
  carta na zona que o **ruleset oficial** do formato aceita (Pantheon → Material → Main, nessa
  ordem; ver `GAME-RULES.md` §4.4) e, por fim, TOKEN/MASTERY/STATUS em Tokens. Sideboard e
  Maybeboard são escolhidos explicitamente. "Mover" oferece apenas zonas que aceitam a carta;
  decks antigos com carta em zona proibida mostram "zona incorreta". Sem catálogo (sem ruleset),
  nada é restringido — exceto a troca direta **Main ↔ Material**, sempre bloqueada
  (`checkZoneMove` em `core/rules/zone-eligibility.ts`; pedido do mantenedor em 2026-11-19).
- **Arrastar e soltar** (2026-11-19, `deck-editor/card-drag.ts`): com mouse, cartas do catálogo
  podem ser arrastadas para qualquer zona (adiciona 1 cópia) e cartas do deck entre zonas (move
  todas as cópias; com Shift, uma). Usa a API nativa do navegador (sem dependência) e as mesmas
  regras do "Mover" (`ZoneTargeting.dropCheck`): durante o arraste as zonas que aceitam a carta
  ficam destacadas, as demais esmaecidas, e ao passar sobre uma zona bloqueada aparece o motivo.
  É um atalho: os botões "+" e o seletor "Mover…" continuam sendo o caminho por teclado e toque
  (no celular, catálogo e deck ficam em abas separadas). Cada soltura entra no desfazer.
- **Editor:** catálogo à esquerda e deck à direita (mais largo), separado por zona (Material,
  Main, Pantheon, Sideboard, Tokens, Maybeboard), com imagens oficiais, cópias empilhadas e quantidade;
  alternativa em lista compacta (preferência guardada no navegador).
- Sem catálogo, o deck é exibido e editado pelo `nameSnapshot`; com catálogo, nomes alterados
  (errata) são atualizados automaticamente e cartas ausentes são marcadas "fora do catálogo".

### 5.2 Catálogo servido pelo backend (decidido em 2026-11-13)
A carga completa direto da API oficial leva ~48 s (51 requisições de até 50 cartas). O servidor
Elysia mantém um snapshot enxuto e o entrega em uma requisição (~4,4 MB de JSON, ~640 KB com
gzip). Versão = hash do conteúdo, usada como ETag e para o cache do cliente.

### 5.3 Persistência
- **Servidor:** snapshot do catálogo em arquivo JSON (`CATALOG_SNAPSHOT_PATH`), gravado de forma
  atômica. Não há banco de dados.
- **Navegador:** IndexedDB com bancos separados: `ga-deckbuilder-cache` (catálogo, descartável)
  e `ga-deckbuilder-user` (dados do usuário: object stores `decks` e `wantlists`, chave `id`).
  Apagar o cache nunca afeta os dados do usuário. A versão do banco (`user-db.ts`; 1 = `decks`,
  2 = `wantlists`, 2026-11-16) cuida só da estrutura; a forma de cada registro é versionada pelo
  próprio `schemaVersion` e migrada na leitura. Decks e wantlists compartilham uma conexão
  (`services.ts`) e o mesmo código de leitura/gravação com revisão (`IndexedDbRecordStore`).
- **Registros ilegíveis** (corrompidos ou gravados por versão mais nova do app) aparecem na lista
  como "Deck ilegível" e nunca são apagados ou sobrescritos automaticamente.
- **Salvamento automático (`RecordSaver`, com `DeckSaver` para decks; também usado pelas
  wantlists):** grava ~400 ms após a última alteração; gravações
  serializadas (sempre o estado completo); salva também ao ocultar/fechar a página; falhas são
  repetidas com espera crescente (1 s, 3 s, 10 s, 30 s) e as alterações ficam na aba, com aviso
  ao tentar fechar. Leitura da revisão e gravação ocorrem na mesma transação.
- **Várias abas:** `BroadcastChannel` avisa as outras abas a cada gravação. Uma aba sem alterações
  pendentes recarrega sozinha; com alterações, a gravação detecta o conflito e pausa até o usuário
  escolher "carregar a versão salva" ou "manter as alterações desta aba".
- O app pede `navigator.storage.persist()` para reduzir o risco de remoção automática dos dados.
- **Wantlists** seguem as mesmas regras (registro ilegível preservado, revisão, conflito entre
  abas, salvamento automático no editor). Ações fora do editor (catálogo, envio de um deck) leem
  a versão atual e gravam exigindo essa revisão: nunca sobrescrevem uma alteração feita em outro
  lugar.
- O navegador continua sendo a fonte de verdade da interface. Com conta (opcional), a
  sincronização (§5.10) copia decks e wantlists de/para a nuvem pelos mesmos repositórios.
  Banco do usuário versão 3 (2026-11-18): object store `syncBases`.
- **Versão 6 (2026-12-03, Binder):** object store `binders`. O teste
  `apps/web/test/indexeddb-binder-repository.test.ts` abre um banco v5 com deck, wantlist, tierlist,
  torneio, foto e base de sincronização e confere que tudo continua lá depois da atualização.

### 5.4 Validação
Baseada no **ruleset oficial em JSON** (`GET /omnidex/decklist-validator?format=`), já incluído no
snapshot do catálogo. Chaves desconhecidas ⇒ "validação incompleta", nunca "deck legal".
Implementada e conferida contra o validador oficial com 26 decklists reais
(`DECK-VALIDATION.md`). Roda no navegador, a cada alteração, sem chamadas de rede.

### 5.5 Exportação de imagem
Canvas 2D nativo + `canvas.toBlob()`. Imagens da API com CORS `*` (`crossOrigin = 'anonymous'`).
Visual do tema do site (redesenho de 2026-11-15): as cores são uma cópia dos tokens de
`styles/tokens.css` em `PALETTES` (`deck-image.ts`), em versão escura e clara, porque o canvas não lê
as variáveis CSS de um tema que não está aplicado. Ao mudar os tokens, atualize as duas.
Qualidade (2026-11-24): canvas sempre em 2× (`IMAGE_SCALE`, layout em unidades lógicas com
`setTransform`), cartas reduzidas em etapas com `imageSmoothingQuality = 'high'`
(`image-resample.ts`, testado em `web/test/image-resample.test.ts`) e arte do cabeçalho desfocada
de propósito. Detalhes e medições em `IMPORT-EXPORT.md` §4.

### 5.6 Tema visual "Arquivo noturno" (2026-11-14)
- **CSS por área** (2026-11-27): o antigo `theme.css` único (~8.400 linhas) virou 34 arquivos
  em `apps/web/src/styles/` (tokens, base, layout, controles, catálogo, editor, preços, conta,
  página inicial, contador, mão de exemplo, impressão, tierlists, microinterações…), cada um com
  um trecho contínuo do original. `styles/index.css` os importa **na mesma ordem**, então a
  cascata não mudou (o CSS do build saiu idêntico byte a byte). Regra nova entra no arquivo da
  área; arquivo novo entra no ponto certo da ordem em `index.css`.
- Todas as cores, sombras e raios são tokens CSS em `apps/web/src/styles/tokens.css` (`:root`). Três
  temas: **claro**, **escuro** e **Nightframe** (2026-11-19, chamado de Midnight até
  2026-11-27; o nome homenageia a carta Nightframe, e o id interno continua `midnight` para
  não perder escolhas já salvas). O **menu de tema** do cabeçalho (`src/ui/ThemeMenu.tsx`,
  2026-11-27, no lugar do botão que percorria os temas) lista Sistema, Claro, Escuro,
  Nightframe e Automático, só com o nome traduzido e um ícone, e a opção atual marcada
  (`aria-pressed`); o botão mostra o ícone da opção e o nome dela no rótulo ("Tema: Claro").
  Escolher um tema anima a troca: o tema novo se revela num círculo que nasce do botão
  (420 ms, borda esfumada por máscara radial; View Transitions API como na troca de telas, só a máscara de uma foto da página,
  sem layout; transições de cor desligadas durante a troca). Sem suporte, com "reduzir
  movimento" ou na troca automática das 7h/19h, a mudança é imediata.
  Grava `ga-theme` (`light|dark|midnight|time`) no `localStorage` e define
  `<html data-theme="light|dark|midnight">`; **Sistema** apaga a chave, remove o `data-theme` e
  devolve a cada `<meta name="theme-color">` a cor da sua media query (`systemBarColor`). Regras
  em `src/ui/theme.ts` (`resolveTheme`, `THEME_OPTIONS`, `chooseTheme`).
- **Automático** (`time`, 2026-11-27): claro das 7h às 19h (`DAY_START_HOUR`/`DAY_END_HOUR`,
  fuso do aparelho); à noite, escuro — Nightframe no celular, como no padrão do sistema. O menu
  agenda a troca para a próxima virada (`msUntilNextThemeChange`) e confere de novo quando a aba
  volta a ficar visível (temporizadores atrasam com o aparelho suspenso). Horários fixos, sem
  configuração, para manter o menu simples.
- **Microinterações** (2026-11-27, `styles/microinteractions.css`): fade da
  imagem da carta ao carregar, "pulo" da quantidade no deck e "pop" da estrela de favorito
  (`ui/Bump.tsx`: só anima quando o valor muda depois de montado, nunca ao abrir a tela),
  entrada das cartas na zona, barras de estatística por recorte (`clip-path` com `--fill`,
  transiciona sem recalcular layout), cor do selo de validade, "Copiado" com ✓, cartas da mão
  de exemplo distribuídas (40 ms entre cartas, só as novas) e botões que afundam ao
  pressionar. Segunda passagem: entrada de cartões das listas, cartas da wantlist e da
  tierlist e versões salvas; fade nas abas do Exportar, na troca Deck/Buscar do celular e nos
  preços que chegam; balão de ajuda; alvos de soltar com transição; "pulo" do total da
  importação; fade no estado do salvamento. Só `transform`, opacidade, cor e recorte, de 100 a 300 ms, nada contínuo; a
  regra global de "reduzir movimento" desliga todas.
- **Sem escolha salva**, o app segue o sistema: claro com o sistema claro; escuro com o sistema
  escuro — **no celular, o escuro padrão é o Nightframe**. "Celular" = toque como ponteiro
  principal e o menor lado da tela < 600 px (`PHONE_DEVICE_QUERY`): vale em pé e deitado, e
  tablets e janelas estreitas no desktop ficam no escuro.
- **Nightframe:** `--bg: #000000` (pixels apagados em OLED/AMOLED economizam bateria),
  superfícies quase pretas (`#0c0c0f`…), sem os brilhos ambientes; texto, destaque e estados
  iguais aos do escuro. A imagem exportada usa a variante escura. O bloco escolhido e o padrão
  do celular repetem os mesmos valores (CSS não une seletor e media query); `test/theme.test.ts`
  confere que são iguais e que CSS, `index.html` e `prefs-init.js` usam a mesma media query e
  as mesmas cores.
- `public/prefs-init.js` aplica a escolha antes da primeira pintura (sem "piscar"), inclusive a
  cor da barra do navegador (`<meta name="theme-color">`; o Nightframe padrão do celular tem uma
  meta própria). É um arquivo externo, não inline, porque a CSP só permite scripts da própria
  origem.
- Fontes (OFL-1.1), empacotadas pelo Vite e servidas pelo próprio site (sem Google Fonts:
  nada de requisição a terceiros nem mudança na CSP), só o subconjunto latino (`unicode-range`,
  `font-display: swap`). **Cinzel** (`@fontsource-variable/cinzel`, ~26 KB, `--font-display`)
  na marca e nos numerais romanos das rubricas: emblema e nome do cabeçalho, nome grande da
  página inicial e inicial do avatar. **Alice** (`@fontsource/alice`, ~26 KB, `--font-heading`, desde
  a 2.0.0) nos títulos de página, diálogo e seção. A Alice só tem o peso normal: os títulos
  usam `font-weight: 400` e `font-synthesis: none` (negrito sintético borraria). O texto
  corrido continua na fonte do sistema.
- Lista de decks: a faixa de cada cartão mostra a arte do Champion de maior nível do Material
  Deck (`features/decks/deck-champion.ts`, mesmo critério da exportação em imagem), usando a
  edição escolhida no deck. Desde 2026-11-24 (`ui/BannerArt.tsx`, também na lista de
  wantlists): a ilustração recortada pelo tamanho da imagem (124%), sem `transform` nem zoom
  animado, que faziam o navegador desenhá-la em baixa qualidade (pixelada). Em telas de alta
  densidade, onde a imagem de 500×700 é ampliada (~2,5× num celular), ela é redesenhada num
  canvas na resolução física com filtro cúbico (`imageSmoothingQuality = 'high'`), mais limpo que
  o bilinear do `<img>`; o canvas só existe perto da tela (memória) e o `<img>` fica por baixo
  como base. Medido com 14 decks em DPR 3 e CPU 4× mais lenta: rolagem igual (~7 ms por quadro)
  e ~20–30 ms a mais para a lista aparecer.
- **Escala do texto no celular (0.13.2, 2026-11-28):** `--ui-scale` (0,9 abaixo de 600 px) reduz a
  fonte raiz em percentual (`base.css`), e com ela tudo o que é medido em `rem`; alturas de
  controles e alvos de toque são em px e não mudam. Cabeçalho e menus seguem a escala; só a barra
  de abas em pílula do rodapé divide a escala de volta (`styles/phone-scale.css`, último da
  cascata), a pedido do mantenedor. Os
  campos de texto ficam em 16 px (o Safari do iPhone amplia a página ao focar campos menores).
- Contraste conferido pelo `e2e:a11y` (axe, WCAG 2.1 AA) nos três temas, inclusive com o tema
  trocado pelo menu, com o menu aberto e com o Nightframe padrão do celular.
- **Botões** (revisão de 2026-11-19): ação ou navegação de interface usa `.button` (principal),
  `.button--secondary` ou `.button--ghost` (discreta: ações em cartões, listas e diálogos;
  `.button--danger-text` para excluir); `.button--compact` reduz a altura para ações dentro de
  avisos, textos e cabeçalhos ("Voltar", "Tentar agora", "Abrir", "Limpar filtros"). Texto
  sublinhado (`.link-button`) fica só para links no meio de uma frase (rodapé, termos, "explore o
  catálogo" das boas-vindas). Nomes de carta clicáveis em listas usam `.text-button`.

### 5.7 Idiomas da interface (2026-11-14)

> **Textos sem detalhes técnicos** (decisão de projeto, 2026-11-24): a interface não cita como as
> coisas funcionam por dentro (serviços, bibliotecas, "API", "servidor", "IndexedDB", "cache",
> endereços como `api.gatcg.com`). Diz o que importa para quem usa ("dados oficiais de Grand
> Archive", "salvo neste aparelho"). Marcas que a pessoa reconhece e usa ficam (TCGplayer,
> Omnidex, Google, Discord). Exceção: Privacidade e Termos, que precisam nomear os serviços.
- **Inglês por padrão** (decisão de projeto), com português (pt-BR) no seletor do cabeçalho, ao
  lado do botão de tema. A escolha fica no `localStorage` (`ga-locale`); `public/prefs-init.js`
  aplica o `lang` do `<html>` antes do app carregar. Sem detecção automática do idioma do
  navegador: quem não escolheu vê inglês.
- **Sem dependência**: `apps/web/src/i18n/en.ts` é o dicionário de referência (e a fonte do tipo
  `Messages`); `pt-BR.ts` precisa ter as mesmas chaves, conferidas pelo TypeScript. Textos com
  número ou nome são funções (`deckList.showing(visible, total)`), o que tipa os parâmetros e
  resolve plurais. `store.ts` guarda o idioma num estado de módulo com `useSyncExternalStore`:
  componentes usam `useI18n()` (mensagens, `number`, `decimal`, `date`, `dateTime` via `Intl`);
  código fora de componentes (persistência, rede) usa `messages()`.
- **Domínio (`core`)**: as mensagens que ele gera (validação, importação, código do deck, avisos
  da exportação Omnidex) existem nos dois idiomas, em `rules/validation-messages.ts` e
  `interchange/messages.ts`; as funções recebem `locale` (padrão `'en'`). Erros lançados
  (`DeckOperationError`, `DeckOrganizeError`, `DeckRepositoryError`) têm `code`/`kind` e `reason`;
  a interface escolhe o texto em `i18n/deck-errors.ts` e a `message` do erro é só técnica (inglês).
- **Termos do jogo** (Main Deck, Champion, Floating Memory, Memory/Reserve, nomes e textos das
  cartas, rótulos de tipos/elementos/raridades da API) ficam em inglês nos dois idiomas.
- A imagem exportada sai no idioma da interface. Os formatos de texto (Omnidex, código do deck)
  não mudam com o idioma.
- Testes: as suítes ponta a ponta existentes rodam em português (`launchBrowser` grava `pt-BR`) e
  conferem a tradução completa; `e2e/i18n.e2e.mjs` abre como primeiro acesso (inglês), procura
  português sobrando no texto, rótulos acessíveis, títulos e placeholders das telas e diálogos
  principais (com um controle que prova que o detector acha português), roda o axe em inglês e
  testa a troca de idioma.

### 5.8 Conforto de uso (2026-11-14)
- **Desfazer/refazer** (`features/deck-editor/edit-history.ts`, funções puras com testes): cada
  operação do editor guarda o conteúdo anterior (nome, formato, cartas, notas), até 100 passos.
  Versões salvas, favorito, pasta e tags ficam fora, para que desfazer uma carta não apague uma
  versão salva depois. O histórico é da aba e recomeça ao abrir ou recarregar o deck; ajustes
  automáticos (atualizar nomes de cartas renomeadas) não entram. Atalhos Ctrl+Z, Ctrl+Shift+Z e
  Ctrl+Y (⌘ no Mac) só fora de campos de texto e de diálogos, que têm o próprio desfazer.
- **Aviso breve** (`EditNoticeToast`) após adicionar pelo catálogo ou remover a última cópia, com
  "Desfazer". Fica 6 s (pausa com o ponteiro ou o foco nele) numa região `role="status"`.
- **Celular (até 599 px, `PHONE_QUERY` em `ui/useMediaQuery.ts`)**: cabeçalho em duas linhas
  (marca + tema; navegação + status curto "2.535 cartas" + idioma só com o globo; o texto
  completo do status segue para o leitor de tela). No editor, Importar/Versões/Exportar ficam no
  menu "Mais" (`ui/MoreMenu.tsx`, padrão de divulgação: botões comuns, Esc/clique fora fecham) e
  o formato mostra só o nome. **Duplicar e Excluir** (2026-11-19) ficam sempre no menu "Mais",
  também no desktop (ações raras e, no caso de Excluir, destrutivas). Antes de duplicar o editor
  grava o pendente (`saveNow`); antes de excluir, grava e desliga o salvamento automático
  (`stopSaving`), para que uma gravação atrasada não recrie o deck. Nos testes, `editorAction()`
  (`e2e/lib.mjs`) clica na ação à vista ou abre o menu.
- **Página inicial:** sem nenhum deck, o botão principal é "Novo deck" (mesmo diálogo da lista,
  `CreateDeckDialog`); com decks, "Seus decks".
- **Atalhos e título da aba** (`ui/keyboard.ts`, `ui/useDocumentTitle.ts`): "/" foca a busca de
  cartas (catálogo e editor; com dica visível só em telas com mouse) e Esc a limpa; atalhos
  globais ficam desligados em campos de texto e com diálogo aberto. O título da aba mostra a tela
  ("Meus decks · Archivist") ou o nome do deck aberto.
- **Primeiros passos**: lista vazia mostra boas-vindas com "Começar do zero" e "Importar decklist"
  (e um link para o catálogo); o novo deck aceita nome vazio e nasce "Deck sem nome"; deck sem
  cartas mostra, antes da validação, como adicionar cartas (no celular, com botão para a aba de
  busca); a explicação de para onde "Deck" manda cada carta virou uma dica recolhível.
- **Ordem das cartas no editor** (`core/domain/card-order.ts`, apresentação, não regra de jogo):
  Main, Sideboard, Maybeboard, Tokens e Pantheon por elemento > custo > classe > velocidade
  (Slow, Fast, sem velocidade); Material com os Champions primeiro por nível (Spirit = 0, depois
  1, 2, 3), e o resto por elemento > classe > custo. Elementos: Norm, Fire, Water, Wind, depois
  os avançados em ordem alfabética; numa carta com vários elementos, Norm é ignorado. Cartas sem
  classe vêm depois das com classe; cartas fora do catálogo vão para o fim. Desempate pelo nome.
  A exportação em imagem usa a mesma ordem; o texto Omnidex segue em ordem alfabética.

### 5.9 Wantlist (2026-11-16)

Seção própria (`#/wants`), decidida pelo mantenedor: várias wantlists com nome; cada carta pode
pedir **qualquer versão** ou uma **edição oficial** (coleção + número de colecionador, com a arte
certa), mais uma **observação livre** para o que a API não informa (foil, idioma, estado — a API
não tem campo de acabamento). Sem validação nem estatísticas (decisão de projeto: estatísticas
são do deckbuilder).

- **Modelo** (`core/domain/wantlist.ts`): entrada = carta (id oficial) + versão (`editionId`,
  `null` = qualquer) + quantidade + observação; no máximo uma entrada por par carta/versão.
  Trocar a versão para uma que já existe junta as entradas.
- **Adicionar:** "+" na busca do editor (1 cópia, qualquer versão); detalhe da carta com versão,
  quantidade e observação — no editor da wantlist, no catálogo e no editor de deck (escolhendo a
  wantlist, ou criando uma; a última usada fica lembrada no navegador).
- **Deck → wantlist** (editor de deck, "Para a wantlist"): soma as zonas escolhidas por carta e
  fica com o **maior** valor entre o que já está na wantlist e o que o deck usa (reenviar o mesmo
  deck não dobra). Opcional: pedir as versões escolhidas no deck.
- **Exportação:** imagem com o mesmo motor e visual da do deck (`renderDeckImage`, selo
  "Wantlist", versão e observação sob cada carta) e texto para copiar. As partes comuns do
  diálogo ficam em `web/features/export/export-ui.tsx`. **Filtro de coleção** (2026-11-19): o
  diálogo guarda a coleção escolhida e repassa a `wantLines`/`exportWantlistText` e
  `buildWantlistImageInput`; as regras ficam em `core/domain/wantlist-sets.ts` (sem React, sem
  catálogo além do `getCard`), prontas para um filtro futuro no editor. Ver
  `docs/IMPORT-EXPORT.md` §5.3.
- **Material Deck e Main Deck** (F04, 2026-11-19): a tela e a exportação separam as cartas em
  duas seções, pela **mesma regra do deckbuilder** (`core/rules/want-sections.ts`:
  `autoZoneForCard` com o ruleset oficial do Standard; Main e Material são disjuntos). A seção é
  **calculada, nunca gravada** (decisão de 2026-11-19): o esquema persistido continua o 1, não há
  migração, aparelhos com a versão anterior do app seguem lendo as wantlists sincronizadas, e
  uma carta que entra no catálogo depois passa a ser classificada sozinha. Sem certeza (token,
  Mastery, carta fora do catálogo, regras não carregadas), a carta fica no Main com um aviso
  visível na entrada ("Seção provisória: …"); nada some. Testes com um registro do esquema 1 e
  com dados corrompidos em `core/rules/want-sections.test.ts`.
- **Celular:** com três links na navegação, o status do catálogo em dia mostra só o ponto verde
  (o resumo fica no `title` e para leitor de tela); carregando ou offline, o texto curto continua.

### 5.10 Contas e sincronização (2026-11-18)

Conta opcional com login pelo Google ou Discord (Supabase Auth, OAuth com PKCE) e sincronização
local-first de decks e wantlists com a tabela `user_records` (RLS por conta). Detalhes,
configuração e limites em [`ACCOUNTS.md`](ACCOUNTS.md).

- **Motor puro em `core/sync`:** compara a revisão local e a versão da nuvem com a "base" da
  última sincronização; envia, baixa, propaga exclusões e, em conflito, guarda as duas versões
  (a da nuvem vira cópia). Nunca envia nem substitui registros ilegíveis.
- **Sem configuração** (`VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` vazias) o botão de
  conta não aparece e nada muda. O cliente do Supabase só é baixado quando a conta é usada.
- **CSP:** `connect-src` libera `https://*.supabase.co` (`server/web.ts` e `vercel.json`).

### 5.11 Formulário de contato (2026-11-19)

Canal para qualquer visitante (com ou sem conta) reportar bugs, mandar sugestões, pedidos e
relatos de segurança, já que o repositório passou a ser privado. Decisões de projeto
(2026-11-19): relatos gravados no Supabase e lidos pelo painel; **todos** também vão por e-mail
ao mantenedor (no início, só os de Segurança; mudado a pedido do mantenedor no mesmo dia). O e-mail
é só aviso: se falhar, o relato continua gravado.

```
navegador ──POST /api/feedback──▶ função da Vercel (api/feedback.ts)   ──rpc submit_feedback──▶ Supabase
 (FeedbackDialog)                  = handler de apps/server/src/feedback      (chave secreta)      tabela feedback
                                   (Elysia no dev/opções A e B)          ──(cada relato)──▶ Resend → e-mail
```

- **Camadas:** esquema, limites e saneamento em `core/feedback` (puro, usado pelo formulário e
  pelo servidor); endpoint em `server/feedback` (`handler.ts` sobre `Request`/`Response`,
  destinos em `destinations.ts`, variáveis em `config.ts`); interface em `web/features/feedback`.
- **Produção:** a única função serverless do projeto (`api/feedback.ts`, runtime Bun,
  `vercel.json` → `bunVersion` e `functions`). O resto do site continua estático. A função
  importa o `core` por caminho relativo (sem o link simbólico do workspace) e o `includeFiles`
  garante esses arquivos no pacote.
- **Dados:** tipo, descrição (10–3000 caracteres), e-mail opcional, contexto técnico visível e
  desmarcável (versão do site e commit do build, rota reduzida ao padrão — ids viram `:id` e `#/share/…` vira
  `#/share` —, idioma, navegador, tamanho da tela) e, só se a pessoa marcar no editor, o código
  do deck aberto. Nada mais. A política de privacidade descreve isso.
- **Abuso:** campo-armadilha (robô recebe 201 e nada é gravado), corpo até 32 KB, só
  `application/json`, validação pelo esquema, texto saneado (NFC, sem controles nem invisíveis) e
  tratado sempre como texto (e-mail em texto puro). Limite no banco: 5 por hora e 20 por dia por
  origem, 200 por dia no total; a origem é um HMAC-SHA-256 do IP com sal secreto
  (`FEEDBACK_ORIGIN_SALT`), e os contadores ficam numa tabela separada dos relatos. Sem captcha.
- **Banco** (`supabase/migrations/20261119000000_feedback.sql`): `feedback` e `feedback_rate`
  com RLS ligado e sem políticas; `submit_feedback` executável só por `service_role`. Visitantes
  e contas não têm acesso nenhum.
- **Interface:** um diálogo só (`<dialog>` nativo: foco preso, Esc, foco devolvido), aberto pelo
  rodapé, pelas telas de erro (`ReportProblemButton`) e por `#/feedback` (links das páginas de
  privacidade e termos). O rascunho sobrevive a fechar e a falhas; só some após o envio.
- **Testes:** `core/feedback/feedback.test.ts`, `server/test/feedback.test.ts` (sucesso,
  validação, limite, falha no destino, e-mail), `web/test/feedback.test.ts` e
  `e2e/feedback.e2e.mjs` (destino simulado no navegador).
- **Limitações:** no servidor Bun das opções A/B atrás de um proxy reverso, todos os envios
  aparecem com o IP do proxy e dividem o limite por origem. Sem domínio verificado no Resend, o
  e-mail só pode ir para o e-mail da conta do Resend. O plano gratuito do Resend envia até 100
  e-mails por dia (o limite do formulário é 200): acima disso, os relatos continuam gravados, sem
  e-mail.

### 5.12 Contador de dano (2026-11-19)

Ferramenta de mesa para o celular: dano de dois jogadores, de 0 a 99, sem ligação com decks,
Champion ou validação. Especificação do mantenedor (2026-11-19).

- **Onde fica a lógica:** `web/features/damage-counter/counter-state.ts` (puro: limites, ±1,
  repetição de ±5 em função do tempo pressionado — `holdRepeats` —, zerar e desfazer, nomes) e
  `counter-storage.ts` (persistência). Fica em `apps/web`, não no `core`: é uma ferramenta da
  interface, sem relação com o domínio de decks e cartas que o `core` modela e compartilha com o
  servidor. Constantes ajustáveis: `HOLD_DELAY_MS` (500), `HOLD_INTERVAL_MS` (400),
  `UNDO_WINDOW_MS` (5000).
- **Rota e acesso:** `#/counter`, em tela cheia por cima do app (cabeçalho e barra ficam por
  baixo). O item "Contador" da barra de abas só aparece no celular (`.app-nav__link--phone`, mesmo
  breakpoint de 599 px); a rota abre em qualquer tela. "Sair" volta para a tela anterior do app
  (`goBack` em `routing.ts`) ou para a inicial, se a página abriu direto no contador.
- **Orientação:** cada metade tem dois botões (diminuir à esquerda, aumentar à direita de quem
  joga). A metade de cima é girada 180° inteira, então a "direita" do oponente fica à esquerda da
  tela sem lógica especial, e o indicador flutuante (+1, −5) aparece na orientação dele.
- **Persistência:** `localStorage`, chave `ga-damage-counter-v1` (`{ version, damage, names }`),
  separada dos decks (IndexedDB). Leitura e gravação nunca lançam; dado corrompido volta ao
  inicial e campos inválidos são corrigidos. Nome vazio = nome padrão no idioma atual.
- **Tela acesa:** `useWakeLock` (Screen Wake Lock API) pede o bloqueio ao abrir, de novo quando a
  aba volta a ficar visível, e solta ao sair. Sem a API ou se o pedido falhar, nada muda.
- **Tela cheia de verdade** (2.2.1, 2026-12-16, pedido do mantenedor): em telas de toque
  (`pointer: coarse`), `useFullscreen` (`web/ui/useFullscreen.ts`, Fullscreen API com
  `navigationUI: 'hide'`) esconde a barra do navegador e a de status do sistema. O navegador só
  aceita o pedido logo após um gesto, então ele é feito ao abrir (vale se o toque que abriu a tela
  ainda conta) e a cada toque (`pointerup`/`click`) enquanto a página não estiver em tela cheia;
  ao sair do contador, sai da tela cheia se foi ele que entrou. No Android, o "voltar" em tela
  cheia só sai dela, sem navegar; para não exigir dois, a saída da tela cheia que não veio do
  hook chama `onSystemExit` (no contador, `goBack`). Ela só conta se a página continuar visível
  por `EXIT_SETTLE_MS` (250 ms) sem ter ficado oculta nesse meio-tempo: troca de app ou tela
  bloqueada também tiram da tela cheia, e aí o contador fica e o próximo toque volta a ela. No desktop não é pedido (um clique
  no contador não deve tomar o monitor). Sem a API (iPhone, que só tem tela cheia de vídeo) ou se
  o pedido falhar, nada muda.
- **Visual** (2026-11-19, pedido do mantenedor): cada jogador tem uma cor (`--player`: jogador 1
  `--focus`, azulado; jogador 2 `--accent`, dourado) que aparece como uma "fumaça" atrás do
  número — nuvens de `radial-gradient` desfocadas, como o brilho ambiente do site —, sobre o fundo
  do tema (no Nightframe, o resto da tela continua preto puro). Vidro na linguagem do site: o número
  numa placa de vidro, − e + em lentes, botão do meio e "Desfazer" em vidro, com blur real onde há
  suporte; com "reduzir transparência", placas e lentes ficam opacas e a fumaça continua (é ela
  que identifica o jogador). Vale nos três temas; contraste conferido pelo axe em cada um.
- **Mostrador** (2.1.0, 2026-12-15, §5.30): cada jogador passou a ter uma tinta de rubricação
  (jogador 1 `--focus`, azul; jogador 2 `--rubric`, vermelho, como as iniciais alternadas dos
  manuscritos), e o dourado ficou só no botão do meio, que é ação. A placa virou um disco de vidro
  de filete duplo com uma escala graduada de 30 traços (como a borda de um astrolábio) e um índice
  que anda um traço por ponto de dano: uma volta inteira são 30 de dano (decisão do
  mantenedor: a vida dos Champions mais resistentes; a Lorraine, Ascendant Wings, com 32, passa um
  pouco da volta); o ângulo não volta a zero em 30, para seguir em frente. O
  número é gravado em Cinzel (a exceção dos numerais das rubricas); com três algarismos, encolhe.
  O botão do meio é o selo ✧ sobre uma divisa de filete duplo. No celular deitado (altura até
  560 px), cada disco desliza para a direita de quem joga, em diagonal, e o selo fica livre: antes,
  ele cobria as duas placas, que encostavam no alto e no pé da tela.
- **Prancha de atlas** (2.1.0, 2026-12-15, pedido do mantenedor): a "fumaça" saiu (estática, ficava
  feia; e era a camada mais cara, com `blur(24px)`). Atrás de cada mostrador fica uma prancha de
  atlas celeste, na tinta do jogador: anéis concêntricos, uma pequena constelação e a órbita
  inclinada com dois planetas, a mesma língua das órbitas do hub (`Orrery`). São dois SVGs fixos
  centrados no disco (que deslizam com ele no celular deitado), um véu leve da tinta e um céu de
  estrelas em gradientes de passos diferentes no fundo da metade. Foram comparados raios de
  resplendor (moiré nos traços finos e excesso de riscas com a escala), losangos de iluminura
  (pareciam cerca), estrelas sozinhas e aguada lisa (fracas). A órbita gira uma volta a cada 240 s
  (`transform` de um elemento inteiro, composto pela GPU); com "reduzir movimento", fica parada.
  Com "reduzir transparência", a prancha continua: é ela que identifica o jogador.
- **Toque:** `touch-action: none`, sem seleção de texto nem menu do toque longo, sem rolagem da
  página atrás. **Acessibilidade:** botões com rótulo ("Jogador 1: aumentar dano"), Enter/Espaço,
  foco visível, valor anunciado em `aria-live`, instruções para leitores de tela; menu e nomes em
  `<dialog>` nativo. Nomes passam pelo filtro de nomes (`DECK-VALIDATION.md` §8).
- **Testes:** `web/test/damage-counter.test.ts` e `e2e/counter.e2e.mjs` (celular e desktop, axe).

### 5.13 Modos Editar / Visualizar (F01, 2026-11-19)

Editor de deck e de wantlist. O seletor "Modo: Editar | Visualizar" (`ui/EditModeToggle.tsx`)
fica na barra acima da lista (§5.18), ao lado da exibição em imagens ou lista (no cabeçalho ele
quebraria a linha no desktop; no celular em Editar, fica na aba do deck). O nome do grupo ("Modo")
fica só para leitores de tela.

- **Visualizar** esconde o catálogo e as abas Buscar/Deck do celular (o catálogo continua montado,
  oculto, para a busca seguir lá ao voltar) e todos os controles de edição: +/−, Mover, remover,
  arrastar, "Adicionar em" e a dica; no detalhe da carta, botões de adicionar e "Usar esta
  edição"; na wantlist, versão e observação viram texto. Notas viram texto (somem se vazias). A
  lista ocupa toda a largura. Nome, formato, desfazer e o menu do deck continuam no cabeçalho.
- **Modo inicial** (`ui/edit-mode.ts`): deck **vazio** (novo) abre em Editar — decisão de
  2026-11-19, vale também para deck importado/duplicado vazio e para wantlist vazia; os demais
  abrem no **último modo usado**, uma preferência única do navegador (`ga-deckbuilder:edit-mode`,
  não por deck), com leitura/gravação protegidas contra falha do armazenamento.
- **Testes:** `web/test/edit-mode.test.ts` e `e2e/ajustes.e2e.mjs` (desktop e celular).

### 5.14 Versão do site (2026-11-19)

- **Formato `x.y.z`**, regra e histórico em `CHANGELOG.md`. Beta (`0.y.z`) até o domínio
  próprio: `y` = atualização grande (recurso novo), `z` = melhorias, correções gerais e
  hotfixes. A 1.0.0 (2026-12-05) é o lançamento com domínio próprio; daí em diante,
  `maior.geral.hotfix`.
  Começou em `0.1.0` na primeira publicação; as versões anteriores a 0.4.5 foram atribuídas pelo
  histórico da `main`.
- **Fonte única:** `version` de `apps/web/package.json`. O `vite.config.ts` injeta
  `__APP_RELEASE__` (versão) e `__APP_VERSION__` (commit curto da Vercel); `web/src/version.ts`
  os lê com valor `dev` fora do Vite.
- **Onde aparece:** última linha do rodapé ("Versão 0.4.6") e no contexto técnico do formulário
  de contato como `0.4.6 (abc1234)`.
- **Testes:** `web/test/version.test.ts` (formato e entrada no CHANGELOG) e `e2e/ajustes.e2e.mjs`.
- **Crédito do lead dev:** existiu da 0.11.3 à 1.1.4; removido na 1.2.0 (o site e o repositório
  não citam o nome do mantenedor).

### 5.15 Catálogo recolhível (2026-11-19)

- **O quê:** a coluna do catálogo no editor de deck e na wantlist (`ui/CatalogPane.tsx`) tem um
  botão "Recolher catálogo" no topo. Recolhida, vira uma faixa estreita com "Mostrar catálogo" (o
  mesmo botão, então o foco não se perde) e a lista ganha a largura, continuando editável. O
  `CatalogBrowser` continua montado: busca e filtros ficam como estavam.
- **Onde vale:** a partir de 960 px (CSS; `data-catalog` no `.editor-layout`). Abaixo disso o
  catálogo e a lista já ficam em abas e o botão não aparece, mesmo com a escolha salva. No modo
  Visualizar (§5.13) o catálogo some de qualquer jeito.
- **Preferência** (`ui/catalog-pane.ts`): única para deck e wantlist
  (`ga-deckbuilder:catalog-collapsed`), com leitura/gravação protegidas contra falha do
  armazenamento.
- **Acessibilidade:** `aria-expanded` e `aria-controls` no botão; texto visível igual ao nome.
- **Testes:** `web/test/catalog-pane.test.ts` e `e2e/ajustes.e2e.mjs` (desktop e celular).

### 5.16 Preços do TCGplayer (2026-11-23)

Detalhes, verificações e cobertura em [`PRICES.md`](PRICES.md).

- **Fonte:** TCGCSV (espelho diário da API do TCGplayer, que não concede chaves novas) e
  Frankfurter para o câmbio. Buscados **só pelo build/servidor**, com User-Agent próprio e 100 ms
  entre requisições, e servidos pela própria origem em `/api/prices` (mesmo padrão do catálogo; a
  CSP não muda).
- **Casamento** (`core/prices/match.ts`, puro): set → grupos por tabela; número de colecionador;
  nome (nunca o preço de outra carta); raridade quando há empate ou edições irmãs; preferências
  por produto de 1ª edição e pela impressão comum. Sem certeza, "não encontrada". 90,7% das
  edições com preço em 2026-11-23. Set novo fora da tabela: grupo inferido no build
  (`core/prices/infer.ts`; só grupos livres ou o grupo do set base de uma 1ª edição).
- **Nunca bloqueia:** o build estático não falha (usa o deploy anterior por até 7 dias ou fica
  sem preços); no navegador, uma tentativa ao abrir o app, cache em banco IndexedDB próprio
  (`ga-deckbuilder-prices`) e estado "indisponível" sem afetar o resto.
- **Interface:** `PriceBlock` no detalhe da carta, num cartão (edição exibida, blocos Normal e
  Foil, link, data, moeda e balão de "não encontrada"); `PriceDetails` na faixa de resumo do editor e do deck compartilhado (§5.18; total das zonas
  oficiais com a edição exibida; Tokens e Maybeboard fora do total); `WantPricePanel` no editor
  da wantlist (versão escolhida ou a mais barata, com o preço em cada carta). Nunca entra nas
  exportações.
- **Moeda:** pela região do idioma do navegador (sem geolocalização nem IP), com seletor e
  preferência em `localStorage`.
- **Testes:** `core/prices/*.test.ts` (fixtures reais), `prices-api/test`,
  `server/test/prices.test.ts`, `web/test/prices.test.ts` e `e2e/prices.e2e.mjs`.

### 5.17 Agrupar e ordenar a lista do deck (2026-11-24)


- **O quê:** seletores "Agrupar por" (Nenhum, Tipo, Custo, Elemento, Classe, Raridade, Coleção) e
  "Ordenar por" (Padrão, Nome, Custo, Quantidade, Raridade, Coleção) na barra do editor e do deck
  compartilhado. Os grupos ficam **dentro** de cada zona, com subtítulo (`h4`) e contagem de
  cópias, nas duas exibições (Imagens e Lista) e nos modos Editar e Visualizar. Só apresentação:
  o deck, a validação e as exportações não mudam.
- **Domínio** (`core/domain/deck-grouping.ts`, puro): `groupEntries` recebe entradas já
  resolvidas (carta e edição exibida) e devolve grupos ordenados, cada um com chave estável,
  `GroupLabel` (dados, não texto) e cópias. Regras: combinação **exata** de tipos, elementos ou
  classes (decisão de projeto em 2026-11-24: a carta aparece uma vez e os grupos somam o total);
  ordem dos valores pelas listas oficiais (`/option/search`, via facetas), elementos simples antes
  das combinações; custo por reserva antes de memória, valor crescente, X depois; raridade e
  coleção pela edição exibida (coleção pela data de lançamento do set). Sem o atributo ("Sem
  custo", "Sem elemento"…) e fora do catálogo ("Sem informação") ficam por último. Dentro do grupo:
  critério escolhido, depois nome e `cardId`; "Padrão" reutiliza `compareCardsInZone`.
- **Interface:** `ui/ListOrganizationControl.tsx`: botão "Organizar" na barra (§5.18), que mostra
  o critério ativo e abre um painel suspenso com dois `<select>` nativos; fecha com Esc (o foco
  volta ao botão), clique fora ou Tab para fora. No celular, só o ícone e o critério ativo. Rótulos dos grupos
  pelas facetas do catálogo e pelos dicionários. Arrastar entre zonas continua: o grupo fica dentro
  da seção da zona, que é o alvo do arraste.
- **Preferência** (`ui/list-organization.ts`): única do navegador,
  `ga-deckbuilder:list-organization` = `{ groupBy, sortBy }`, validada ao ler (valor desconhecido
  volta ao padrão) e protegida contra falha do armazenamento. A wantlist fica de fora por ora.
- **Testes:** `core/domain/deck-grouping.test.ts` (cartas reais), `web/test/list-organization.test.ts`
  e `e2e/agrupar.e2e.mjs` (duas exibições, Visualizar, arraste com grupos, deck compartilhado,
  celular sem rolagem horizontal, axe nos três temas).

### 5.18 Topo do deck enxuto (2026-11-24)

Pedido do mantenedor: o topo do editor estava carregado (no celular, nenhuma carta na primeira tela).

- **Faixa de resumo** (`features/deck-editor/DeckSummary.tsx`): validade, estatísticas, preço e
  Mão de exemplo (§5.19) numa linha, com os itens encolhendo e o texto quebrando dentro deles (no
  celular, grade 2×2). Cada item é um botão
  (`aria-expanded`) que abre os detalhes num painel abaixo, um de cada vez:
  `ValidationDetails`, `StatsDetails` e `PriceDetails` (os antigos `ValidationPanel`,
  `StatsPanel` e `PricePanel`, sem a moldura própria). Textos curtos na faixa ("Inválido · 1 erro",
  "Main Deck: 59 cartas · custo médio 2,1", "R$ 650,88 · 3 sem preço"); o nome completo vai no
  `title` e para leitores de tela. A validação abre sozinha quando o deck fica inválido e fecha
  quando fica válido, como antes; uma região `role="status"` anuncia a mudança. Floating Memory
  saiu da faixa e continua nos detalhes. Vale no editor e no deck compartilhado.
- **Barra numa linha:** Editar/Visualizar (sem rótulo visível), "Adicionar em" com o (i) de ajuda,
  Imagens/Lista em ícones (`ui/ViewModeToggle.tsx`, nome no `aria-label` e no `title`) e
  "Organizar" (§5.17). "Para onde vai cada carta?" e a dica de arrastar (só com mouse) passaram
  para o balão do (i) (`InfoTip`). No celular: modo, exibição e Organizar na primeira linha; o
  destino na segunda, sem o rótulo visível.
- **Altura medida** (1366×900, deck válido, detalhes fechados): resumo 42 px e barra 36 px; o
  deck começa em y≈296 (antes 586). No celular (390 px), as primeiras cartas aparecem na primeira
  tela.

### 5.19 Mão de exemplo (2026-11-24)

Regras e tabela dos
Spirits em [`GAME-RULES.md`](GAME-RULES.md) §5.

- **Onde:** quarto item da faixa de resumo do deck (§5.18), no editor e no deck compartilhado
  (`features/sample-hand/`). Nada é salvo no deck: Spirit, ordem de turno, mão sorteada e cartas
  relevantes valem só enquanto o painel está aberto.
- **Mão inicial:** `startingChampions` (Spirits nível 0 do Material) e `openingDrawFor`, que lê
  só a habilidade On Enter e devolve `unknown` para qualquer forma não confirmada; nesse caso, e
  sem Spirit nível 0, a interface pede o número (1–15, sem padrão) e mostra o texto do efeito.
  Compra para a memória aparece num bloco "Memória" à parte e conta como vista.
- **Simulação:** `shuffledMainDeck` com `crypto.getRandomValues`; "Nova mão" embaralha de novo
  (não há mulligan nas regras) e "Comprar (próximo turno)" segue `cardsSeenByTurn` (quem começa
  pula a compra do turno 1 em Standard e Draft; no Pantheon, compra). Main Deck alterado gera
  outra ordem. Anúncios em `aria-live="polite"`. Avisos fixos: Glimpse e efeitos de outras cartas
  não simulados; deck menor que a mão; deck esgotado.
- **Chances:** tabela por carta (colunas da mão inicial e de cada turno até o horizonte, 1–10,
  padrão 4; turnos sem compra nova somem) e grupo de cartas relevantes (caixas na tabela e atalhos
  por tipo, elemento, classe e custo até X) com P(≥k), k = 1…4. `probAtLeast` é exata (log de
  fatoriais). Percentuais com uma casa pelo `Intl.NumberFormat` do idioma. A tabela rola dentro
  do próprio bloco no celular.
- **Formatos:** só Standard, Draft e Pantheon (`isSimulatedFormat`); nos outros o painel avisa.
- **Testes:** `core/rules/opening-hand.test.ts` (os 31 Spirits reais), `core/stats/draw-odds.test.ts`
  (valores de referência), `core/stats/sample-hand.test.ts` e `e2e/sample-hand.e2e.mjs`.

### 5.20 Mesa de teste (2026-11-24)

Pedido do mantenedor: abrir a mão de exemplo numa tela nova que simula o seu lado de uma mesa.

- **Tela:** `features/sample-hand/PlayTable.tsx`, um `<dialog>` em tela cheia aberto por "Abrir mesa"
  no painel da Mão de exemplo (as chances continuam no painel). Começa com a mesma mão do painel
  (mesmo Spirit, ordem de turno e embaralhamento). Zonas: field (com o Spirit nível 0), memória,
  mão, deck, cemitério, banimento e Material Deck. No desktop, banimento e cemitério à esquerda,
  Material Deck e deck à direita, field ao centro, memória e mão embaixo; no celular, field em
  cima, as quatro pilhas numa linha, memória e mão embaixo. Deck e Material Deck ficam virados,
  com um verso neutro em CSS (sem imitar o verso oficial).
- **Regras:** só o arranjo inicial e as compras seguem regras conferidas (`GAME-RULES.md` §5):
  `setupTable` (Spirit em campo, mão inicial pela memória ou mão, compra do turno 1 conforme o
  formato) e `nextTurn` (uma compra). Todo o resto é **movimento livre** (`moveTableCard`,
  `toggleRested`, `shuffleTableDeck`, `drawCards`): o app não confere custos, alvos nem zonas, e
  a tela diz isso. Comprar com o deck vazio avisa que, pelas regras, o jogador perderia.
- **Interação:** arrastar entre zonas com mouse; em qualquer aparelho, tocar na carta abre um menu
  (detalhes, repousar/despertar no field, mover para cada zona, topo ou fundo do deck). Esc fecha o
  menu sem fechar a mesa; pilhas abrem a lista das cartas num diálogo. Movimentos e compras são
  anunciados em `aria-live`.
- **Estado:** só na memória da tela; nada é salvo e fechar a mesa descarta a partida.
- **Diálogos aninhados:** a lista de uma pilha e o detalhe da carta abrem dentro da mesa. O evento
  `close` não sobe no DOM, mas o React o repassa aos `onClose` dos diálogos ancestrais; por isso
  `Modal`, `CardDetailDialog` e a mesa só reagem ao próprio `close` (`ui/dialog-events.ts`).
  Sem isso, fechar a lista (clique fora, Esc ou "Fechar") fechava a mesa junto (bug relatado em
  2026-11-24).
- **Menu das cartas:** `position: fixed`, calculado junto da carta (abaixo, ou acima se não couber;
  encostado à direita perto da borda) e recalculado ao rolar ou redimensionar, para não ser cortado
  pela caixa da lista nem fechar quando o navegador rola a carta tocada para a vista. O vidro dos
  diálogos (`backdrop-filter`) muda a referência do `fixed`; a origem é medida e descontada.
- **Testes:** `core/table/play-table.test.ts` e a parte "Mesa" de `e2e/sample-hand.e2e.mjs` (menu,
  arraste, repouso, turno, pilha, Esc, celular e axe nos três temas).

### 5.21 Print & Play (2026-11-24)

Saída descrita em
[`IMPORT-EXPORT.md`](IMPORT-EXPORT.md) §4.1; política de proxies em [`GAME-RULES.md`](GAME-RULES.md) §6.

- **Decisão: página de impressão, não gerador de PDF.** HTML com CSS de impressão (`@page` com o
  papel escolhido e margem 0, medidas em mm) e `window.print()`; o usuário imprime ou escolhe
  "Salvar como PDF". Nenhuma dependência nova (bibliotecas de PDF pesam centenas de KB), funciona
  nos navegadores suportados e o navegador cuida da paginação.
- **Rota** `#/print/:id` e `#/print/share/:code` (`features/print/PrintPage.tsx`); o deck
  compartilhado reaproveita `useSharedDeck`. Enquanto a tela está aberta, `html.print-route`
  faz o CSS de impressão esconder o cabeçalho, o rodapé, os avisos e as opções: só as folhas saem.
- **Medidas:** na tela, a folha encolhe para caber e as medidas internas são proporcionais ao papel
  (`--paper-w`, `--paper-h`, `--card-w`, `--card-h`); na impressão, folha e grade em mm exatos.
  A folha tem 0,5 mm a menos que o papel, para não sobrar página em branco. CSP: `style-src`
  já aceita o `<style>` do `@page`; `img-src` já aceita `api.gatcg.com`.
- **Testes:** `core/interchange/print-sheets.test.ts` (fixture real com cartas `PRXY` e
  dupla-face) e `e2e/print.e2e.mjs`: contagens e opções, carta medida em 63 × 88 mm com mídia de
  impressão (A4 e Carta), PDF gerado pelo navegador com o número de páginas da prévia, deck
  compartilhado, links inválidos, celular e axe. Falta a conferência manual com régua (`QUALITY.md` §5).

### 5.22 Tierlists (2026-11-24)

Código e imagem em
[`IMPORT-EXPORT.md`](IMPORT-EXPORT.md) §6; sincronização em [`ACCOUNTS.md`](ACCOUNTS.md) §7.

- **Modelo** (`core/domain/tierlist.ts`): tiers (1 a 10, rótulo de até 12 caracteres, **cor
  livre** `#rrggbb`, decisão de projeto), `placements` por tier e `unranked`. Invariante: cada
  carta uma vez (todas as operações a preservam; a leitura de um registro que a quebre mantém só a
  primeira posição, sem perder a carta). Cada nível de Champion é uma carta (decisão de projeto).
  O rótulo usa texto preto ou branco, o de maior contraste: com preto puro, o pior caso dá ~4,58:1
  (testado sobre toda a faixa de cinzas e cores primárias).
- **Persistência:** object store `tierlists` (banco do usuário v4, `persistence/user-db.ts`;
  teste de atualização v3 → v4 preservando decks, wantlists e bases), mesmo esquema de revisão e
  registros ilegíveis dos decks. Sincronização: `tierlistSyncCollection`; `SyncKind` ganhou
  `'tierlist'`.
- **Interface** (`features/tierlists/`): lista (`#/tierlists`, criação por assunto: Champions
  com chips de nível, ou Cartas por tipo; elemento, classe e texto nos dois; até 400 cartas de uma
  vez, com aviso), editor (`#/tierlists/:id`, salvamento automático, desfazer/refazer com
  `lib/edit-history.ts`, modos Editar/Visualizar, busca do catálogo para acrescentar cartas,
  detalhe da carta com escolha de edição), edição de tiers (rótulo, cor pelo seletor ou
  `#rrggbb`, ordem, acrescentar e excluir) e a tierlist compartilhada
  (`#/tierlists/share/:code`). Item "Tierlists" na navegação e atalho na página inicial.
- **Quadro** (`TierBoard.tsx`): mover pelo menu "Mover para…" (toque e clique), pelo teclado
  (setas entre as cartas; 1–9 para o tier, 0 para "Sem tier"; o foco acompanha a carta) e por
  arrastar com Pointer Events (mouse a partir de 6 px; toque segurando 280 ms, com a rolagem
  bloqueada só durante o arraste; Esc cancela; o arraste nativo da imagem é bloqueado para não
  cancelar os Pointer Events). Indicador de posição e anúncio em `aria-live` ("movida para A,
  posição 3"). "Sem tier" embaixo; no celular, gaveta presa acima da barra de abas.
- **Menu flutuante compartilhado** (`ui/floating-menu.ts`, também usado pela mesa de teste,
  §5.20): posição fixa calculada junto do botão, dentro da faixa livre da tela (abaixo do
  cabeçalho preso no desktop, acima da barra de abas do celular; a tela inteira dentro de
  diálogos). Para medir a origem do `position: fixed` (que um ancestral com `backdrop-filter`
  muda), o menu vai a 0,0 e o `left`/`top` anteriores são restaurados em seguida: sem isso, um
  recálculo com o mesmo resultado deixava o menu preso em 0,0 (o React não reescreve um estilo
  igual).
- **Exportação** (`TierlistExportDialog.tsx`): imagem (`ImageExportView` ganhou a opção
  `render`, para desenhos que não são o deck), texto e código/link.
- **Testes:** `core/domain/tierlist*.test.ts`, `core/interchange/tierlist-code.test.ts`,
  `core/sync/sync.test.ts` (tipo novo e app antigo), `web/test/indexeddb-tierlist-repository.test.ts`,
  `web/test/routing.test.ts` e `e2e/tierlists.e2e.mjs` (criar, menu, teclado, arrastar,
  desfazer, editar tiers, persistência, imagem, texto, link e cópia, celular e axe nos três temas).

### 5.23 Links curtos com prévia (2026-11-24)

Formato e página em
[`IMPORT-EXPORT.md`](IMPORT-EXPORT.md) §3.2; banco e Storage em [`ACCOUNTS.md`](ACCOUNTS.md) §8;
publicação em [`DEPLOYMENT.md`](DEPLOYMENT.md) §2.3.

- **Problema:** o link `#/share/<código>` leva o deck no fragmento, que nunca chega ao servidor;
  os apps de mensagem só viam a prévia genérica do site.
- **Solução:** `/s/<id>` é reescrito para a função `api/share-page.ts` (handler em
  `apps/server/src/share/`), que lê o link pela função pública `get_shared_link` e devolve as
  metatags de prévia e o redirecionamento para `#/share/<código>`. A imagem é gerada **no
  navegador** com o `renderDeckImage` existente (formato `link`, 1200×630) e enviada ao Storage:
  sem renderização no servidor nem dependência nova.
- **App:** `account/shared-links.ts` (criar, atualizar, revogar, listar, apagar as imagens da
  conta) com o cliente da conta (`accountClient()`); na aba "Link e código" da exportação de um deck salvo, um só link para compartilhar (0.10.1): com
  conta, o link curto é o principal e o link longo fica recolhido em "Link sem conta"; sem conta, o
  link longo continua à vista com o convite para entrar (`features/share/ShortLinkSection.tsx`, com o código para
  embutir); "Meus links" no menu da conta (`account/MyLinksDialog.tsx`: copiar, abrir o deck,
  revogar; "Atualizar" fica no deck, que tem o que é preciso para gerar a imagem). Excluir a conta
  apaga antes as imagens dos links. Sem conexão, os botões ficam desativados com o motivo.
- **Fora:** `<iframe>` (`/embed/:id`) e links de tierlist (decisão de projeto, 2026-11-24).
- **Testes:** `core/interchange/share-link.test.ts`, `apps/server/test/share-page.test.ts` (id
  válido, inexistente, malformado, nome com HTML, erro do Supabase, leitor REST, variáveis) e
  `e2e/sharelinks.e2e.mjs` (Supabase simulado: sem conta, criar, imagem JPEG ≤ 400 KB, código para
  embutir, reabrir, atualizar, "Meus links", revogar, limite de 200, axe).

### 5.24 Revisão de design e UX (2026-11-24)

- **Tema (`apps/web/src/styles/tokens.css`):** cores, sombras e véus sobre a arte só como variáveis no
  `:root` (exceções documentadas: brilho foil e folha do Print & Play, iguais em qualquer tema).
  Escala de controles: `--control-h` (40 px, padrão de botões, campos, seletores e trilho dos
  grupos segmentados), `--control-h-sm` (32 px: compactos, "fantasma", chips) e `--control-h-lg`
  (44 px: atalhos da página inicial); `--control-font` e `--control-font-sm`.
- **Títulos em três níveis:** página/diálogo (serifa de leitura, 1,75rem), seção (serifa de
  leitura, 1,25rem: zonas, seções da página inicial, rulings, prévia de impressão) e rótulo
  (sem serifa, maiúsculas, apagado: `.field__label`, grupos, blocos de estatística, mão de
  exemplo, mesa). Classe genérica `.section-title` para títulos de seção novos.
- **Campos:** um seletor base cobre todo campo digitável (inclusive `type="number"` e `input`
  sem `type`), para nenhum aparecer com o visual padrão do navegador.
- **Editor:** Exportar é o botão principal; Importar, Versões, Para a wantlist, Imprimir, Duplicar
  e Excluir ficam no "Mais" (separados por um filete). No detalhe da carta, tipo, atributos e
  texto vêm antes das ações; no celular (`< 760px`) as colunas viram `display: contents` e os
  blocos são reordenados com `order`.
- **Testes:** e2e atualizados onde o comportamento mudou de propósito (`comfort`, `organize`,
  `a11y`, `i18n`, `counter`, `wantlist`).
- **Cabeçalho (0.11.2):** barra fixa no topo, sem o subtítulo da marca. A partir de 1100 px, grade
  `1fr auto 1fr` (navegação, marca, preferências): a marca fica no centro da página. Abaixo disso,
  a disposição clássica (marca à esquerda). Testados e descartados pelo mantenedor: cápsula flutuante
  e subtítulo embaixo da marca. (A 2.0.0 testou de novo a cápsula flutuante e o mantenedor
  preferiu o cabeçalho de ponta a ponta; a grade passou a valer a partir de 1340 px; ver §5.30.) O Contador é item da navegação só no celular
  (`.app-nav__link--phone`); a rota abre em qualquer tela.
- **Página inicial (0.11.2):** `Home.tsx` carrega as três listas (decks, wantlists, tierlists) e
  escolhe entre a apresentação (nada salvo) e o hub. Enquanto as listas carregam, nada é mostrado,
  para não piscar a apresentação para quem já tem dados.
  - **Apresentação (`HomeIntro.tsx`):** texto e atalhos à esquerda; Champions (nível 2 ou mais)
    sorteados uma vez por visita (`pickChampions`: ponto de partida aleatório, passo fixo) — três
    em leque no topo (brilho na cor do elemento do Champion do meio; entrada "distribuída" e leque
    que se abre no hover, só com `opacity`/`transform`; a carta apontada vem para a frente com o
    brilho foil do catálogo, no mínimo o "rare" para ser visível), um na coluna de cada grupo e um no convite
    final (arte que se dissolve antes do texto, para não afetar o contraste). Molduras vazias
    enquanto o catálogo carrega. Números do catálogo contados das cartas carregadas (cartas,
    Champions, coleções e elementos). Índice de recursos vindo de `m.home.groups` (grupo → itens;
    `link` opcional mapeado para uma rota em `LINKS`). Estilo editorial: sem caixa de vidro, sem
    texto em degradê e sem grade de ícones; grupos numerados separados por filetes.
    Ao acrescentar um recurso ao site, acrescente o item nos dois dicionários.
  - **Hub (`HomeHub.tsx`):** até 4 decks em cartões, sem ações, e até 3 wantlists e 3 tierlists
    em linhas, mais recentes primeiro.

### 5.25 Log de torneios (2026-11-27)

Exportação em
[`IMPORT-EXPORT.md`](IMPORT-EXPORT.md) §7; sincronização e fotos em [`ACCOUNTS.md`](ACCOUNTS.md) §9.

- **Modelo** (`core/domain/tournament.ts`): torneio (nome, data local `YYYY-MM-DD`, formato,
  local, colocação, jogadores, anotações, deck usado, lista usada) com rodadas (rótulo, fase
  normal/playoff, oponente, Champion do oponente — carta do catálogo ou nome digitado —, deck do
  oponente, Bo1/Bo3, placar opcional em jogos, quem começou o jogo 1, resultado
  vitória/derrota/empate/bye, comentário). O tipo do resultado chama `RoundResult` (o nome
  `MatchResult` já existia no core, em preços). Rótulo vazio = "Rodada N" pela posição.
  Limites em `TOURNAMENT_LIMITS`; **limites da foto em `TOURNAMENT_PHOTO_LIMITS`** (fonte única;
  um teste confere que a migração do bucket usa os mesmos valores).
- **Regras** (`core/domain/tournament-ops.ts`, puras): bye limpa oponente, Champion, deck,
  placar e quem começou (mantém o comentário); trocar a fase ajusta `decidedBy` (dado no normal,
  colocação no playoff) e mantém `iStarted`; placar impossível para o tipo é erro, placar
  incoerente com o resultado só avisa; até 30 rodadas; duplicar não copia rodadas nem a foto.
- **Estatísticas** (`core/stats/tournament-stats.ts`): bye conta como vitória (mostrado à parte),
  % = vitórias ÷ partidas, jogos só das rodadas com placar (bye = 2-0-0 no Bo3, 1-0-0 no Bo1), por
  Champion adversário sem juntar níveis, dado só nas rodadas normais (com quantas ficaram de fora),
  começar o jogo 1 em todas as rodadas e Bo1 × Bo3 sem os byes.
- **Persistência:** banco do usuário **v5** com os stores `tournaments` e `tournamentPhotos`
  (teste de atualização v4 → v5 preservando tierlists e bases). O registro do torneio guarda só os
  metadados da foto; o arquivo fica em `tournamentPhotos` (`persistence/tournament-photo-store.ts`),
  com o estado de envio por conta e a pendência de remoção na conta.
- **Interface** (`features/tournaments/`): lista (`#/tournaments`: busca, estatísticas gerais com
  filtros de período, formato e deck, exportar, duplicar, excluir com desfazer), editor
  (`#/tournaments/:id`: salvamento automático com `RecordSaver`, desfazer/refazer — a lista usada
  fica fora do histórico, porque trocar a foto a apaga do aparelho —, Editar/Visualizar, dados do
  evento, lista usada, rodadas e estatísticas do torneio), formulário de rodada em diálogo
  (`RoundForm.tsx`: opções em `radiogroup`, placar com − e +, Champion com sugestões do catálogo e
  os já registrados primeiro, alvos de toque de 44 px). **Navegação:** item "Torneios"; no celular
  ocupa o lugar de Tierlists na barra de abas (decisão de projeto; Tierlists segue pela página
  inicial e por `#/tierlists`).
- **Lista usada:** decklist salva (cópia congelada em código GADB1, do deck atual ou de uma versão;
  abre em `#/share/:code`) ou foto (`tournament-photo.ts`: orientação certa, sem metadados, WebP ou
  JPEG, até 2000 px e ~800 KB).
- **Redesign (0.13.1, 2026-11-28)**, a partir de referências de layout do mantenedor: cartões com a
  arte do Champion (`ChampionTile.tsx`: só a ilustração, recortada da imagem oficial, com a borda
  na cor do elemento), topo do torneio com o deck e o retrospecto, rodadas em cartões com selos
  (dado, 1º/2º, resultado) e comentário recolhível, barra fixa no rodapé (foto, "Adicionar
  rodada", exportar), rodada nova numa folha em duas etapas (`modal--sheet`: tipo e dados, com
  carrossel de Champions) e botão "+" flutuante na lista do celular. Mesmo visual no desktop,
  numa coluna centralizada. **Esquema v2:** resultado `noShow` (vitória à parte, como o bye; sem
  dado, placar nem quem começou; fora das estatísticas por Champion) e `finished` (só leitura até
  reabrir; substitui Editar/Visualizar nesta tela). Decisões de projeto de 2026-11-28.
- **Imagem do torneio (0.13.2, 2026-11-28)**, referência do mantenedor: `tournament-image.ts` desenha
  no canvas com a paleta, as fontes e a escala 2× da imagem do deck (`export/deck-image.ts`, que
  ganhou as cores de derrota e empate). Largura de 1080 px lógicos e altura pelo conteúdo
  (comentários quebram em até 6 linhas). Cabeçalho com a arte do Champion usado (mesmo recorte do
  `ChampionTile`), retrospecto, nome, data, etiquetas e "Feito com Archivist"; uma faixa por
  rodada com selos e o tom do resultado; a decklist (código GADB1 congelado), se pedida.
  `TournamentImageExport.tsx` é carregado só ao abrir a exportação de um torneio (aba padrão).
- **Testes:** `core/domain/tournament-*.test.ts`, `core/stats/tournament-stats.test.ts`,
  `core/interchange/tournament-export.test.ts`, `core/sync/sync.test.ts` (tipo novo e app
  antigo), `web/test/indexeddb-tournament-repository.test.ts`, `tournament-photo*.test.ts`,
  `routing.test.ts` e `e2e/tournaments.e2e.mjs` (desktop e celular, axe).

### 5.20 Painel de administração e contagens de uso (2026-11-28)

Detalhes e passo a passo em `docs/ADMIN.md`.

- **Domínio puro** (`core/usage/usage.ts`): lista fechada de eventos e dimensões (`page_view`,
  `feature`, `client_error`, `ctx_*`), validação do lote (`parseUsageBatch`), sinais de
  privacidade (`respectsPrivacySignals`), tipo de aparelho e as agregações do painel
  (`dailySeries`, `totalsByDim`, `parseAdminDashboard`). O site só emite eventos conhecidos e o
  servidor valida de novo; texto livre nunca passa.
- **Coleta** (`apps/server/src/usage/`, `api/usage.ts`): mesmo padrão do formulário de contato
  (handler sobre `Request`/`Response`, rodando no Elysia e na função da Vercel). Responde 204;
  respeita `DNT`/`Sec-GPC`; limite de 2 KB. Calcula dois HMAC com `FEEDBACK_ORIGIN_SALT`: a
  origem (limite de envios) e o visitante do dia (inclui a data). Chama `record_usage` com a
  chave secreta; o IP nunca vai ao banco.
- **Banco** (`20261128000000_usage_and_admin.sql`): `usage_daily` (contagens), `usage_visitors`
  (códigos, apagados após 2 dias), `admins`, `record_usage` (só `service_role`) e
  `admin_dashboard` (`security definer`, só números, `forbidden` para quem não está em `admins`).
- **Site** (`apps/web/src/usage/usage.ts`): fila com envio em lote (`sendBeacon`), só em
  produção, sem cookies. Pontos de medição: troca de tela (`App.tsx`), abertura (`main.tsx`),
  erros (`errors/report-errors.ts`) e ações-chave (`deck-actions.ts`, `ImportDeck.tsx`,
  `ExportDialog.tsx` pelo `feature` do `CopyButton`, `export-ui.tsx`, `SampleHand.tsx`,
  `ShortLinkSection.tsx`).
- **Página** (`features/admin/`): rota `#/admin` carregada sob demanda, sem link no app. Pede
  `admin_dashboard` com a sessão da conta; gráficos em SVG e CSS puros (sem biblioteca), cada um
  com a tabela de dados recolhida.
- **Segurança:** a decisão de quem vê é do banco, não da tela. Esconder a rota é só conforto.

### 5.27 Validação no servidor (2026-11-29)

O cliente nunca é confiável: quem tem conta grava direto na API do Supabase com o próprio token,
e o armazenamento do navegador pode ser editado. Detalhes em `ACCOUNTS.md` §10.

- **Tetos (`core/domain/limits.ts`, `RECORD_LIMITS`):** fonte única dos limites de sanidade dos
  registros (texto, listas, quantidades, bytes). Os leitores (`deck-schema.ts`,
  `wantlist-repository.ts`, `tierlist-repository.ts`, `tournament-repository.ts`) recusam o que
  passa deles como "ilegível" (preservado, nunca descartado) e conferem o tamanho das listas antes
  de percorrê-las; as operações (`deck-ops.ts`) e a interface não deixam o usuário chegar lá.
- **Banco:** a migração `20261129000000_server_side_validation.sql` repete os tetos num JSON e
  valida cada gravação com um gatilho; um teste compara o JSON com `RECORD_LIMITS`. A validação de
  legalidade continua só no app.
- **Sincronização:** recusas do banco (`invalid_record`, `storage_quota`, `record_limit`) valem por
  registro (`SyncRemoteError` `rejected`/`quota`, `SyncSummary.refused`); o registro fica no
  navegador e aparece no menu da conta.
- **Saída pública (`server/share/handler.ts`):** `/s/:id` refiltra título e descrição com
  `checkName`, só aceita a imagem no caminho do próprio link e só redireciona para código GADB1.
- **Servidor:** `POST /api/client-error` exige JSON e tem limite de envios por origem (em memória,
  por instância); o IP só vem de `x-real-ip`/`x-forwarded-for` atrás da Vercel (`clientIp`).
- **CSP:** `apps/web/config/csp.ts` põe no `index.html` do build um `connect-src` com o host exato
  do Supabase, somado ao cabeçalho de `vercel.json`.

### 5.28 Binder (2026-12-03)

Coleção pessoal em vários binders com nome, no mesmo molde das
wantlists.

- **Modelo (`core/domain/binder.ts`):** entrada = `cardId` + `editionId` (obrigatória) + `finish`
  (`normal`, `foil`, `curio-foil`; todo padrão Curio é `curio-foil`) + `condition` (`NM`…`DMG`,
  padrão NM) + `quantity` (1–999) + `note` (até 60) + `nameSnapshot`. A chave é carta + edição +
  acabamento + condição: adicionar a mesma chave soma; trocar edição, acabamento ou condição para a
  de outra entrada junta as duas (soma; a observação do destino fica). Até **4.000 entradas** por
  binder (medido: o pior caso com 5.000 passava de 1 MB por registro).
- **Leitura (`binder-repository.ts`):** fora das listas fechadas, acima dos tetos ou com chave
  desconhecida no topo vira "ilegível" (preservado, nunca sobrescrito); entradas repetidas são
  somadas na leitura (registro marcado como migrado).
- **Persistência e sincronização:** IndexedDB v6 (`binders`), `IndexedDbBinderRepository`,
  `binder-events.ts` (BroadcastChannel), `RecordSaver` no editor; `binderSyncCollection` com
  `kind 'binder'` (precisa da migração `20261203000000_user_records_binder.sql`, `ACCOUNTS.md` §11).
- **Telas (`web/features/binders`):** lista, editor (busca do catálogo à esquerda, "+" com 1 cópia da
  edição padrão, Normal, NM; lista ou grade com a arte da edição; filtro por nome, coleção,
  acabamento e condição; ordenação por nome, coleção, raridade, custo e quantidade; desfazer/refazer;
  modo Visualizar), "Adicionar ao Binder" no detalhe da carta e até 3 binders na página inicial. O
  link "Binders" fica só na navegação do desktop (a barra do celular será reformulada à parte).
- **Valor (`core/prices/binder-price.ts`):** edição e acabamento exatos de cada entrada (Curio Foil
  pelo produto Curio do snapshot, `PRICES.md` §5.1); a condição não altera o preço; cópias sem preço
  ficam fora do total e são contadas à parte.

### 5.29 Metagame: pacote para o Claude (2026-12-04)

Função pessoal do mantenedor. A ponte com o app do
Claude é um **arquivo**: nenhuma API da Anthropic, servidor, migração ou dependência nova.

- **Domínio (`core/interchange/claude-pack.ts`):** `buildClaudePack` é puro e recebe catálogo,
  rulesets, rótulos dos torneios e `locale` (o bloco fixo de instruções vem do `core`, por idioma).
  Compõe a saída com `exportOmnidexText`, `exportWantlistText`, `tournamentText`, `exportBinderText`,
  `validateDeck`, `zoneStats` e `tournamentStats`; não duplica a composição dos decks.
  `markdownInline` e `markdownFence` protegem o texto do usuário. Formato em `IMPORT-EXPORT.md` §9.
- **Acesso:** `useAdminStatus()` (`web/account/admin-status.ts`, parte A) com três estados (`pending`,
  `yes`, `no`). Bloqueio só de interface, registrado em `ADMIN.md` §1.1: a tela só lê dados locais.
- **Tela (`web/features/metagame/MetagamePage.tsx`):** lazy (`lazyNamed`), uma coluna; lê os mesmos
  repositórios IndexedDB das telas de lista (`useDeckList` e afins), funciona sem rede com o catálogo
  em cache, desativa as ações com o motivo (catálogo carregando, nada escolhido) e avisa o sucesso por
  `aria-live` (`CopyButton` ganhou `onCopied`). Sem contagem de uso (`metagame` fora de `USAGE_PAGES`).
  Wantlists, torneios e binders guardam só os ids **deixados de fora** (`PickList`): itens novos entram
  por padrão, e sem exclusões a lista passada ao pacote é a mesma referência (nada é refeito à toa).

### 5.30 Linguagem ornamental e vidro líquido (2.0.0, 2026-12-15)

Redesenho do site inteiro (por isso a versão maior). Partiu da linguagem visual do site do
ElysiaJS (o estilo, não as cores), foi conferido contra referências históricas (impressão
de livros: Aldo Manúcio, Doves Press, Kelmscott, Tschichold, Bringhurst; rubricação de
manuscritos; atlas celestes de Cellarius e Bayer; fichários de biblioteca; os princípios de
Owen Jones em *The Grammar of Ornament*) e aplica os princípios do Liquid Glass da Apple só na
camada de navegação. A paleta continua a do "Arquivo noturno" (§5.6), com um lavanda (`--iris`).

**Regras de contenção** (o que vale para qualquer tela nova):

1. Ornamento marca a estrutura (uma seção, um canto, uma abertura), nunca existe sozinho.
   No máximo um ornamento de destaque por altura de tela; nas telas de uso, uma ideia por tela.
2. Três tintas, três funções: **dourado** para a ação e o estado ativo (botões, links, item
   atual, filetes de douração); **vermelho de rubrica** (`--rubric`) só nos numerais das seções;
   **lavanda** como segunda tinta, para detalhes (ícones dos pilares). Marcadores e filetes de
   apoio ficam neutros (`--border-strong`, `--ornament`).
3. Douração é chapada: a palavra em destaque (`.ink`) é dourado liso, sem degradê.
4. Molduras são retas, de filete duplo (como as de capa), com cantos iguais.
5. Vidro só na navegação (cabeçalho, lente, menus, diálogos). O conteúdo fica em superfícies
   firmes, que é onde mora o ornamento. Nada de vidro sobre vidro.
6. A Alice não tem versaletes nem algarismos de texto: nada de versalete ou itálico sintético.

**Primitivos** (`ui/Ornaments.tsx` + `styles/ornaments.css`, decorativos, ocultos do leitor de
tela): `Sparkle` (✧, a "marca do impressor"; também como máscara CSS `--sparkle-mask`); `Frame`
(moldura de filete duplo: borda e uma linha interna, ícone opcional no alto); `Rubric` (numeral
romano em Cinzel na tinta de rubrica, filete neutro e rótulo em maiúsculas espaçadas); `Orrery`
(planisfério inspirado na *Harmonia Macrocosmica* de Cellarius, em filete neutro e bem apagado
atrás do leque da página inicial).

**Vidro líquido** (`styles/liquid.css`):

- O cabeçalho vai de ponta a ponta da tela (uma fase de cápsula flutuante foi testada e
  descartada pelo mantenedor), com um filete especular no alto e uma linha dourada fina embaixo,
  que firma junto com a sombra quando o conteúdo passa por baixo (`animation-timeline: scroll()`,
  onde houver suporte). A grade de três colunas com a marca no centro vale a partir de 1340 px:
  mais estreito, a navegação em inglês (~560 px) não cabe na coluna dela e a marca sai do centro.
- **Lente deslizante** (`ui/nav-lens.ts`): uma só lente de vidro desliza até o link apontado
  (mouse ou foco de teclado) e volta ao da página atual. Nenhum link tem fundo próprio, nem no
  hover: um fundo de hover por cima da lente a escondia nos temas escuros. A lente usa
  `--nav-lens`, mais clara que o hover comum.
- **Cabeçalho corrente** (`ui/running-head.ts`): no editor, quando o título do deck passa por
  baixo do cabeçalho, o centro dele troca a marca por "nome do deck · formato", como o
  título no alto das páginas de um livro (só a partir de 1340 px; a marca volta ao receber foco;
  nome comprido corta com reticências). Só visual: o título continua na página.
- **Luz que segue o ponteiro** (`ui/pointer-light.ts`): no leque da página inicial e na carta do
  diálogo de detalhe, um reflexo acompanha o ponteiro e a carta inclina até ~7°, com a sombra se
  deslocando ao contrário. Um ouvinte por contêiner, atualizado uma vez por quadro, só com
  ponteiro fino; com "reduzir movimento" fica só o reflexo.
- O planisfério gira poucos graus com a rolagem (`animation-timeline: view()`).
- Acessibilidade: "reduzir transparência" deixa as superfícies opacas (glass.css); "mais
  contraste" troca o reflexo e o filete dourado por uma borda firme; "reduzir movimento" desliga
  inclinação, giro e o crescer da lente. Os testes e2e que esperam animações terminarem ignoram
  as guiadas pela rolagem (`a.timeline instanceof DocumentTimeline`), que só terminam rolando.

**Página inicial (apresentação):** "Archivist" enorme em Cinzel sob um céu estático, com o leque
de Champions logo abaixo (sem cobrir o nome); números do catálogo separados por ✧; uma declaração
em serifa com uma só expressão em dourado; quatro pilares em `Frame`, com o texto começando na
mesma altura (subgrid); o índice de recursos em **abas** (padrão de abas da WAI-ARIA, ativação
automática, setas/Home/End; as inativas "a seco", com filete sem cor, e a ativa com filete
dourado); e o convite final, sem moldura. Seções numeradas por rubricas de I a V. Em telas baixas
entre 700 e 899 px (800×600, celular deitado) o topo volta às duas colunas, para o "Novo deck"
ficar à vista.

**Hub e lista de decks:** os cartões de deck viram fichas de catálogo, com um número de chamada
decorativo (`features/decks/call-number.ts`: formato, primeira palavra do Champion e um número
estável derivado do id; oculto do leitor de tela). No hub, o furo da haste da gaveta fecha a
ficha, e cada linha (nome, Champion, data) fica sobre um filete, como as pautas das fichas
(as pautas acompanham as linhas; uma grade de fundo cruzava o texto e foi descartada). Listas
vazias do hub: um ✧ sobre uma linha em serifa. A faixa de boas-vindas usa a mesma moldura de
filete duplo, com um ferro de canto (arco e losango) em cada canto interno, o único lugar do site
com eles: na encadernação, o filete corre pelas bordas e o ferro marca os cantos.

**Wantlists, binders, tierlists e torneios (2.1.0):** os cartões de wantlist, binder e tierlist
seguem a ficha de deck: número de chamada com o código da coleção (`WNT`, `BND`, `TRL`, nos
dicionários), a primeira palavra do nome e o mesmo número estável (`listCallNumber`); ações com
ícone, e "Excluir" sempre na última coluna. Nos torneios, nomes, títulos e placares passam para
a Alice (o placar pesado em sans saiu), os raios seguem `--radius-lg` e o "Estatísticas"
recolhível ganha um ▾ que gira ao abrir. No hub, o nome de cada ficha também vai para a Alice.
**Detalhes de livro e de arquivo (2.2.0):** escolhidos pelo mantenedor de uma pesquisa em
quatro frentes (tipografia de livro e manuscrito; instrumentos e atlas; biblioteca e
encadernação; movimento), cada um ligado a um estado real:

- **¶ no texto da carta** (`CardDetailDialog.tsx`, `CardText`): com dois parágrafos ou mais, cada
  um abre com um capitulum em íris pendurado na margem (`content: '¶' / ''`, não lido). A barra
  dourada do bloco saiu: dourado é só para ação.
- **Graticule na curva de custo** (`stats.tsx`, `stats.css`): linhas finas a cada passo redondo de
  cópias (1, 2, 5, 10…; no máximo quatro), como a grade das pranchas da *Uranometria*. As colunas
  perderam o vão (agora é padding da faixa) para a grade correr contínua.
- **Corte dourado nos favoritos** (`deck-list.css`, `:has(.favorite-toggle[aria-pressed='true'])`):
  filete chapado na borda direita da ficha. **Nervuras** entre as zonas da ficha (dois filetes
  curtos; a da primeira zona de cada linha fica fora da caixa e é cortada).
- **Cul-de-lampe** no fim da grade do catálogo, quando não há mais nada a carregar.
- **Ficha pautada** no carregamento do catálogo (linhas que acendem em sequência, só
  opacidade). O brilho das imagens carregando (`background-position`, que repintava a cada
  quadro) virou um pulso de opacidade.
- **Pulo do total da zona e da aba Deck; carimbo do selo de validade** ao ficar válido
  (`Bump`, `microinteractions.css`).
- **Ex-libris na imagem do deck** (`deck-image.ts`, campo `callNumber`): plaquinha de filete duplo
  com a marca, o nome e o número de chamada da ficha; só nas imagens de deck.
- **Inicial capitular** nas notas do modo leitura com 140 caracteres ou mais, na serifa dos
  títulos e na tinta do texto (sem cor).
- **Carta voando até o detalhe** (`ui/card-morph.ts`): FLIP com Web Animations (só `transform`),
  com o resto do diálogo em fade. Foi feita primeiro com View Transitions e trocada: durante uma,
  o Chromium entrega os cliques à raiz do documento, e um clique no diálogo logo depois de abrir
  se perdia (o e2e do catálogo pegou). Pelo teclado e com "reduzir movimento", abre direto.
- **Troca de tela** (`routing.ts`, `transitions.css`): só o `.app-main` ganha
  `view-transition-name: page`, e só durante a troca de rota (`data-routing` na raiz); o
  cabeçalho fica fora do fade e parado. Nomear o próprio cabeçalho não serve: um elemento com
  `view-transition-name` vira raiz de backdrop, e o `backdrop-filter` do vidro (no `::before`)
  parava de desfocar o conteúdo atrás. A tela nova chega 6 px do lado de onde vem
  (`data-nav="forward|back"`, pela profundidade do endereço; atributo em vez de "types", que o
  Firefox não tem). A troca de tema não usa o nome e segue revelando a tela inteira.
- **Correções da mesma rodada:** os menus de tema e de conta devolvem o foco ao botão com
  `preventScroll` (trocar o tema rolava a página até o cabeçalho); o número em cima de cada
  coluna da curva de custo tem altura fixa (com `min-height`, colunas com número ficavam mais
  altas que as vazias e as faixas desalinhavam); na imagem do deck, o vão entre as cartas acompanha
  o das colunas de cima quando é parecido, a sobra vertical da grade se divide e a legenda das
  estatísticas se espalha quando ocupa todas as linhas, para as margens baterem.
- A regra global de "reduzir movimento" saiu do fim de `import.css` (onde ficou na divisão do
  CSS) e foi para `motion.css`.

Descartados na pesquisa: papel marmorizado (filtro caro, multicolorido), brilho de douração no
hover (degradê), virada de página 3D, rosa dos ventos como gráfico, lacre vermelho. Ficaram para
depois: volvelle no seletor de turnos das probabilidades e nota de procedência do deck (precisa de
campo novo no modelo).

O contador de dano vira um instrumento (§5.12): mostrador graduado em vez da placa, tintas de
rubricação nos jogadores e o selo ✧ no meio. O fundo é uma prancha de atlas (anéis, constelação e
órbita inclinada com planetas). O índice e a órbita, que dá uma volta a cada quatro minutos, são
as únicas coisas que se movem ali além de cor e opacidade (exceção desta tela, que fica parada na
mesa durante a partida); com "reduzir movimento", o índice pula direto e a órbita fica parada.

**Rodapé:** a faixa fina em todas as telas; na página inicial ela traz o aviso completo de projeto
de fã (antes repetido acima dela) e, embaixo, um colofão (✧ e o mote "Vanitas vanitatum et omnia
vanitas", marcado como latim para o leitor de tela, igual nos dois idiomas). O mapa do site que a
2.0.0 pôs ali saiu na 2.2.0, por decisão do mantenedor (a navegação já está no cabeçalho).

**Telas 4:3 e intermediárias:** de 760 a 1339 px o cabeçalho fica em uma linha, com o idioma só
no globo; até 1099 px a marca vira só o emblema e a navegação perde a trilha em volta (fica só a
lente). Isso inclui 1024×768 (antes quebrava em duas linhas) e 1100–1339 px com o botão da conta.
Conferido sem rolagem horizontal em 800×600, 844×390, 1024×768, 1100×825, 1280×800 e 1280×960;
`e2e:account` e `e2e:binders` medem o cabeçalho também em 1024 e 1099 px.

**Legendas e polimento:** as artes sorteadas do índice e do convite final levam uma legenda
(`.art-caption`, "Arte: nome da carta") no canto, sobre a arte, como a legenda do leque. Uma
auditoria de geometria (sobreposição de irmãos, filho saindo do pai, texto cortado, padding
assimétrico e conteúdo fora do centro em botões, em 1440, 1280, 1024, 800 e 390 px, temas
escuro e claro, em todas as telas principais) guiou os ajustes listados no CHANGELOG da 2.0.0.
Nas capturas de página inteira o brilho de fundo (fixo) só cobre a primeira tela, o que parece
uma "emenda" que não existe na rolagem real.

**Fontes no build:** o Vite não embute fontes como `data:` (`assetsInlineLimit` em
`vite.config.ts`): o subconjunto pequeno da Alice virava `data:` e a CSP de produção
(`font-src 'self'`) o bloqueava.

**Tokens novos** (`tokens.css`, nos três temas): `--iris`, `--wash-gold`, `--wash-iris`,
`--ornament`, `--ornament-active`, `--star`, `--rubric`, `--grain-opacity` (grão de papel só no
tema claro), `--glass-spec`, `--glass-gold-rim`, `--glass-lift-strong`, `--nav-lens`,
`--font-heading` e as durações `--dur-fast`/`--dur-base`/`--dur-slow` (140/220/420 ms).

### 5.31 Conector MCP (3.0.0, 2026-12-17)

Detalhes em [`MCP.md`](MCP.md). Resumo das decisões:

- **Onde roda:** função da Vercel (`api/mcp.ts` → `apps/server/src/mcp/`), como os links curtos;
  o handler é `(Request) => Response` puro e testado sem rede. Sem SSE nem sessão: cada `POST
  /mcp` leva uma mensagem JSON-RPC e recebe JSON.
- **Sem dependências novas:** protocolo escrito aqui (só `initialize`, `ping`, `tools/list`,
  `tools/call`). O token é conferido pelo próprio Supabase (`/auth/v1/user`), o que dispensa
  biblioteca de JWT e funciona com qualquer tipo de chave.
- **Login:** servidor OAuth 2.1 do Supabase Auth com registro dinâmico de clientes. O consentimento
  é uma tela do app (`features/connect`), que só permite retornos do Claude ou do próprio computador.
- **Só leitura em duas camadas:** as ferramentas não gravam, e o banco barra gravações de tokens
  com `client_id` (migração `20261217000000_connected_apps_read_only.sql`, políticas restritivas).
- **Reaproveitamento:** busca (`searchCatalogTolerant`), validação, importador Omnidex e o pacote de
  metagame (`buildClaudePack`, que ganhou `sectionsOnly` para devolver só as seções).
- **Dados da conta:** só o que sincronizou (`user_records`), lido com o token da pessoa e os mesmos
  `parseStored…` do app.

## 6. Execução e implantação

- **Desenvolvimento:** `bun run dev` inicia servidor (porta 3000) e Vite (5173). O Vite encaminha
  `/api` para o servidor (`apps/web/vite.config.ts`).
- **Produção (Vercel, decisão de projeto em 2026-11-16):** sem servidor contínuo. O build
  (`bun run build:static`) gera o frontend e roda a mesma sincronização do servidor
  (`syncCatalog`) uma vez, gravando `catalog/snapshot.json` e `catalog/meta.json` no `dist`. O
  `vercel.json` reescreve `/api/catalog` e `/api/catalog/meta` para esses arquivos, então o
  frontend não muda. Um workflow diário do GitHub Actions dispara um novo deploy (atualização do
  catálogo). Depois do catálogo, o build monta os preços (`build-static-prices.ts`, §5.16), sem
  nunca falhar. O servidor Elysia continua sendo usado no desenvolvimento e na publicação como
  serviço único (opção A). Detalhes em `docs/DEPLOYMENT.md`.

## 7. Convenções

- **Idioma:** código e identificadores em inglês; comentários e documentação em português
  (pt-BR). Textos de UI só nos dicionários de `apps/web/src/i18n/` (inglês e português; ver §5.7),
  nunca escritos direto nos componentes. Nomes de cartas/termos do jogo permanecem em inglês.
- **TypeScript estrito** (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `verbatimModuleSyntax`). Use `import type` para tipos.
- **Domínio imutável:** tipos `readonly`; funções retornam novos objetos.
- **Funções puras e injeção de dependências** (ex.: `now`, `fetchFn`, `sleep`, `hash`).
- **Erros:** a camada de API lança apenas `ApiError` com `kind` tipado; a UI decide a mensagem
  pelo `kind`. Dados externos inválidos geram erro com o caminho do campo, nunca valores inventados.
- **Testes:** `bun test`. Arquivos `*.test.ts` ao lado do código (`core`) ou em `test/`
  (`gatcg-api`, `server`, `web`). Fixtures apenas de dados reais, com origem e data registradas.
- **Testes ponta a ponta:** `e2e/*.e2e.mjs`, executados com `bun run e2e` contra `bun run dev`
  em execução, num Edge/Chrome instalado (`E2E_BROWSER_PATH` para outro caminho). Não fazem
  parte do `bun run check` (precisam de servidores e navegador). Capturas em `e2e/screenshots/`.

## 8. Critérios mínimos de qualidade por entrega

1. `bun run check` sem erros (type-check, lint, formatação, testes, build).
2. Regras de negócio novas cobertas por testes unitários em `core`.
3. Integrações novas testadas com fixtures reais e cenários de erro.
4. UI com estados de carregamento, vazio e erro; navegável por teclado.
5. Documentação e `CHANGELOG.md` atualizados; limitações registradas.
