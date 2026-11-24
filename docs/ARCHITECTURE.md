# Arquitetura

> Estado: **Fase 3 concluída — criação, edição e persistência de decks**. Este documento descreve a estrutura atual e as decisões que
> orientam as próximas fases. Atualize-o sempre que uma decisão mudar.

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
`react-dom` (web), `@fontsource-variable/cinzel` (web: fonte dos títulos, ver §5.6) e `elysia`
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
│   │   │   ├── main.tsx, App.tsx, theme.css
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
  servidor (REST) e acessa `api.gatcg.com` apenas para imagens de cartas (Fase 2).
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
   sincronização periodicamente. Falhas mantêm o snapshot anterior. Detalhes em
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

| Módulo | Responsabilidade | Fase |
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
| `core/moderation` | Filtro de palavrões nos nomes (`checkName`, lista de termos, allowlist; `DECK-VALIDATION.md` §8) | — |
| `web/ui/NameProblem.tsx` | Aviso do filtro ao digitar e bloqueio de exportação com nome recusado | — |
| `web/features/damage-counter`, `web/ui/useWakeLock.ts` | Contador de dano de dois jogadores (`#/counter`, §5.12): lógica pura, persistência local, tela cheia, tela sempre acesa | — |
| `web/features/feedback` | Formulário de contato (diálogo, rascunho, contexto técnico, atalhos nas telas de erro) | — |
| `core/prices` | Tipos do snapshot de preços, tabela set → grupo do TCGplayer (e inferência de sets novos), casamento edição → produto, preço do deck (centavos), moeda local (§5.16) | 17 |
| `prices-api` | Clientes do TCGCSV (User-Agent, 100 ms entre requisições) e do Frankfurter, com validação de JSON | 17 |
| `server/prices` | Busca, montagem do snapshot, `PriceService`, build estático que nunca falha, rotas `/api/prices*` | 17 |
| `web/prices`, `web/features/prices` | Carga e cache dos preços, preferência de moeda; bloco de preço no detalhe e painel "Preço do deck" | 17 |
| `web/ui/InfoTip.tsx` | Balão de informação acessível (mouse, foco, toque; Esc esconde), usado no Sideboard em pontos e nos preços | 16/17 |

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
  validação (Fase 4) — um deck em construção pode estar temporariamente ilegal.
- **Zona `tokens`** (decisão do usuário, 2026-11-13): categoria de apoio, não oficial, para
  cartas geradas pelo jogo ou fora dos decks — tipos **TOKEN, MASTERY e STATUS** (47 cartas no
  catálogo de 2026-11-13). Existe em todos os formatos, não conta para a legalidade e não entra
  em exportações competitivas por padrão.
- Todas as zonas existem em todo deck (listas vazias). **A zona `pantheon` só existe em decks
  criados no formato PANTHEON** (decisão do usuário, 2026-11-13): o formato Pantheon é escolhido
  na criação e não pode ser trocado depois, nem para outro formato nem a partir de outro, para que
  cartas da zona Pantheon nunca fiquem escondidas. Trocas entre STANDARD e DRAFT são livres.
- **Destino ao adicionar** (revisado pelo usuário em 2026-11-13): o padrão "Deck" coloca cada
  carta na zona que o **ruleset oficial** do formato aceita (Pantheon → Material → Main, nessa
  ordem; ver `GAME-RULES.md` §4.4) e, por fim, TOKEN/MASTERY/STATUS em Tokens. Sideboard e
  Maybeboard são escolhidos explicitamente. "Mover" oferece apenas zonas que aceitam a carta;
  decks antigos com carta em zona proibida mostram "zona incorreta". Sem catálogo (sem ruleset),
  nada é restringido — exceto a troca direta **Main ↔ Material**, sempre bloqueada
  (`checkZoneMove` em `core/rules/zone-eligibility.ts`; pedido do usuário em 2026-11-19).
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

### 5.4 Validação (Fase 4)
Baseada no **ruleset oficial em JSON** (`GET /omnidex/decklist-validator?format=`), já incluído no
snapshot do catálogo. Chaves desconhecidas ⇒ "validação incompleta", nunca "deck legal".
Implementada e conferida contra o validador oficial com 26 decklists reais
(`DECK-VALIDATION.md`). Roda no navegador, a cada alteração, sem chamadas de rede.

### 5.5 Exportação de imagem (Fase 5)
Canvas 2D nativo + `canvas.toBlob()`. Imagens da API com CORS `*` (`crossOrigin = 'anonymous'`).
Visual do tema do site (redesenho de 2026-11-15): as cores são uma cópia dos tokens de
`theme.css` em `PALETTES` (`deck-image.ts`), em versão escura e clara, porque o canvas não lê
as variáveis CSS de um tema que não está aplicado. Ao mudar os tokens, atualize as duas.
Qualidade (2026-11-24): canvas sempre em 2× (`IMAGE_SCALE`, layout em unidades lógicas com
`setTransform`), cartas reduzidas em etapas com `imageSmoothingQuality = 'high'`
(`image-resample.ts`, testado em `web/test/image-resample.test.ts`) e arte do cabeçalho desfocada
de propósito. Detalhes e medições em `IMPORT-EXPORT.md` §4.

### 5.6 Tema visual "Arquivo noturno" (2026-11-14)
- Todas as cores, sombras e raios são tokens CSS em `apps/web/src/theme.css` (`:root`). Três
  temas: **claro**, **escuro** e **Midnight** (2026-11-19). O botão do cabeçalho
  (`src/ui/ThemeToggle.tsx`) percorre claro → escuro → Midnight, grava `ga-theme` no
  `localStorage` e define `<html data-theme="light|dark|midnight">`. Regras em
  `src/ui/theme.ts` (`resolveTheme`, `nextTheme`, `chooseTheme`).
- **Sem escolha salva**, o app segue o sistema: claro com o sistema claro; escuro com o sistema
  escuro — **no celular, o escuro padrão é o Midnight**. "Celular" = toque como ponteiro
  principal e o menor lado da tela < 600 px (`PHONE_DEVICE_QUERY`): vale em pé e deitado, e
  tablets e janelas estreitas no desktop ficam no escuro.
- **Midnight:** `--bg: #000000` (pixels apagados em OLED/AMOLED economizam bateria),
  superfícies quase pretas (`#0c0c0f`…), sem os brilhos ambientes; texto, destaque e estados
  iguais aos do escuro. A imagem exportada usa a variante escura. O bloco escolhido e o padrão
  do celular repetem os mesmos valores (CSS não une seletor e media query); `test/theme.test.ts`
  confere que são iguais e que CSS, `index.html` e `prefs-init.js` usam a mesma media query e
  as mesmas cores.
- `public/prefs-init.js` aplica a escolha antes da primeira pintura (sem "piscar"), inclusive a
  cor da barra do navegador (`<meta name="theme-color">`; o Midnight padrão do celular tem uma
  meta própria). É um arquivo externo, não inline, porque a CSP só permite scripts da própria
  origem.
- Fonte dos títulos: **Cinzel** (OFL-1.1) via `@fontsource-variable/cinzel`, empacotada pelo
  Vite e servida pelo próprio site (sem Google Fonts: nada de requisição a terceiros nem
  mudança na CSP). Só o subconjunto latino é baixado (~26 KB, `font-display: swap`); o texto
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
- Contraste conferido pelo `e2e:a11y` (axe, WCAG 2.1 AA) nos três temas, inclusive com o tema
  trocado pelo botão e com o Midnight padrão do celular.
- **Botões** (revisão de 2026-11-19): ação ou navegação de interface usa `.button` (principal),
  `.button--secondary` ou `.button--ghost` (discreta: ações em cartões, listas e diálogos;
  `.button--danger-text` para excluir); `.button--compact` reduz a altura para ações dentro de
  avisos, textos e cabeçalhos ("Voltar", "Tentar agora", "Abrir", "Limpar filtros"). Texto
  sublinhado (`.link-button`) fica só para links no meio de uma frase (rodapé, termos, "explore o
  catálogo" das boas-vindas). Nomes de carta clicáveis em listas usam `.text-button`.

### 5.7 Idiomas da interface (2026-11-14)

> **Textos sem detalhes técnicos** (decisão do usuário, 2026-11-24): a interface não cita como as
> coisas funcionam por dentro (serviços, bibliotecas, "API", "servidor", "IndexedDB", "cache",
> endereços como `api.gatcg.com`). Diz o que importa para quem usa ("dados oficiais de Grand
> Archive", "salvo neste aparelho"). Marcas que a pessoa reconhece e usa ficam (TCGplayer,
> Omnidex, Google, Discord). Exceção: Privacidade e Termos, que precisam nomear os serviços.
- **Inglês por padrão** (decisão do usuário), com português (pt-BR) no seletor do cabeçalho, ao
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

### 5.8 Conforto de uso (Fase 11, 2026-11-14)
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

Seção própria (`#/wants`), decidida pelo usuário: várias wantlists com nome; cada carta pode
pedir **qualquer versão** ou uma **edição oficial** (coleção + número de colecionador, com a arte
certa), mais uma **observação livre** para o que a API não informa (foil, idioma, estado — a API
não tem campo de acabamento). Sem validação nem estatísticas (decisão do usuário: estatísticas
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

### 5.10 Contas e sincronização (Fase 13, 2026-11-18)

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
relatos de segurança, já que o repositório passou a ser privado. Decisões do usuário
(2026-11-19): relatos gravados no Supabase e lidos pelo painel; **todos** também vão por e-mail
ao mantenedor (no início, só os de Segurança; mudado a pedido do usuário no mesmo dia). O e-mail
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
Champion ou validação. Especificação do usuário (2026-11-19).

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
- **Visual** (2026-11-19, pedido do usuário): cada jogador tem uma cor (`--player`: jogador 1
  `--focus`, azulado; jogador 2 `--accent`, dourado) que aparece como uma "fumaça" atrás do
  número — nuvens de `radial-gradient` desfocadas, como o brilho ambiente do site —, sobre o fundo
  do tema (no Midnight, o resto da tela continua preto puro). Vidro na linguagem do site: o número
  numa placa de vidro, − e + em lentes, botão do meio e "Desfazer" em vidro, com blur real onde há
  suporte; com "reduzir transparência", placas e lentes ficam opacas e a fumaça continua (é ela
  que identifica o jogador). Vale nos três temas; contraste conferido pelo axe em cada um.
- **Toque:** `touch-action: none`, sem seleção de texto nem menu do toque longo, sem rolagem da
  página atrás. **Acessibilidade:** botões com rótulo ("Jogador 1: aumentar dano"), Enter/Espaço,
  foco visível, valor anunciado em `aria-live`, instruções para leitores de tela; menu e nomes em
  `<dialog>` nativo. Nomes passam pelo filtro de nomes (`DECK-VALIDATION.md` §8).
- **Testes:** `web/test/damage-counter.test.ts` e `e2e/counter.e2e.mjs` (celular e desktop, axe).

### 5.13 Modos Editar / Visualizar (F01, 2026-11-19)

Editor de deck e de wantlist. O seletor "Modo: Editar | Visualizar" (`ui/EditModeToggle.tsx`)
fica na barra acima da lista, ao lado de "Exibir: Imagens | Lista" (no cabeçalho ele quebraria a
linha no desktop; no celular em Editar, fica na aba do deck).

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
  próprio: `y` = atualização grande (fase nova do ROADMAP), `z` = melhorias, correções gerais e
  hotfixes. A 1.0.0 é o lançamento com domínio próprio; daí em diante, `maior.geral.hotfix`.
  Começou em `0.1.0` na primeira publicação; as versões anteriores a 0.4.5 foram atribuídas pelo
  histórico da `main`.
- **Fonte única:** `version` de `apps/web/package.json`. O `vite.config.ts` injeta
  `__APP_RELEASE__` (versão) e `__APP_VERSION__` (commit curto da Vercel); `web/src/version.ts`
  os lê com valor `dev` fora do Vite.
- **Onde aparece:** última linha do rodapé ("Versão 0.4.6") e no contexto técnico do formulário
  de contato como `0.4.6 (abc1234)`.
- **Testes:** `web/test/version.test.ts` (formato e entrada no CHANGELOG) e `e2e/ajustes.e2e.mjs`.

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

### 5.16 Preços do TCGplayer (Fase 17, 2026-11-23)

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
  Foil, link, data, moeda e balão de "não encontrada"); `PricePanel` no editor e no deck compartilhado (total das zonas
  oficiais com a edição exibida; Tokens e Maybeboard fora do total); `WantPricePanel` no editor
  da wantlist (versão escolhida ou a mais barata, com o preço em cada carta). Nunca entra nas
  exportações.
- **Moeda:** pela região do idioma do navegador (sem geolocalização nem IP), com seletor e
  preferência em `localStorage`.
- **Testes:** `core/prices/*.test.ts` (fixtures reais), `prices-api/test`,
  `server/test/prices.test.ts`, `web/test/prices.test.ts` e `e2e/prices.e2e.mjs`.

## 6. Execução e implantação

- **Desenvolvimento:** `bun run dev` inicia servidor (porta 3000) e Vite (5173). O Vite encaminha
  `/api` para o servidor (`apps/web/vite.config.ts`).
- **Produção (Vercel, decisão do usuário em 2026-11-16):** sem servidor contínuo. O build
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
5. Documentação e `ROADMAP.md` atualizados; limitações registradas.
