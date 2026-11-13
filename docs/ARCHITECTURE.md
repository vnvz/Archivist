# Arquitetura

> Estado: **Fase 2 concluída — pesquisa e visualização de cartas**. Este documento descreve a estrutura atual e as decisões que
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
`react-dom` (web) e `elysia` (servidor). Validação de JSON externo, cliente HTTP, cache
(IndexedDB) e compressão usam APIs nativas do navegador/Bun.

## 2. Organização (monorepo com Bun workspaces)

```
.
├── apps/
│   ├── web/                     # @ga-deckbuilder/web — React + Vite (somente UI)
│   │   └── src/
│   │       ├── main.tsx, App.tsx, theme.css
│   │       ├── services.ts      # instâncias compartilhadas (cache, cliente do servidor)
│   │       ├── catalog/         # cliente REST, cache IndexedDB, contexto e status do catálogo
│   │       ├── features/
│   │       │   └── catalog-browser/  # busca, filtros, grade e detalhe da carta
│   │       └── ui/              # componentes genéricos (ChipGroup, CardImage)
│   └── server/                  # @ga-deckbuilder/server — Bun + Elysia
│       ├── src/
│       │   ├── index.ts         # bootstrap (config, serviços, listen)
│       │   ├── app.ts           # rotas REST (Elysia)
│       │   ├── config.ts        # variáveis de ambiente
│       │   └── catalog/         # sincronização, serviço em memória, persistência do snapshot
│       └── test/
├── packages/
│   ├── core/                    # @ga-deckbuilder/core — domínio puro
│   │   ├── src/
│   │   │   ├── domain/          # Card, Deck, zonas, funções puras
│   │   │   ├── catalog/         # snapshot, carregamento (cache/servidor), busca, facetas, imagens
│   │   │   └── interchange/     # contratos de importadores/exportadores
│   │   └── test/fixtures/       # decklists de exemplo (Omnidex)
│   └── gatcg-api/               # @ga-deckbuilder/gatcg-api — integração com api.gatcg.com
│       ├── src/                 # config, http, errors, dto, parse, mappers, client
│       └── test/                # testes + fixtures reais da API
├── docs/
└── package.json                 # workspaces e scripts raiz
```

Pacotes consomem o código-fonte TypeScript uns dos outros diretamente (`exports` aponta para
`src/index.ts`); não há etapa de build intermediária. Bun e Vite transpilam o TS na hora.

### Regras de dependência

```
apps/web    ──► @ga-deckbuilder/core
apps/server ──► @ga-deckbuilder/gatcg-api ──► @ga-deckbuilder/core
```

- `core` **não importa nada** do projeto nem de frameworks (React, Elysia, HTTP, IndexedDB).
  A regra é imposta pelo ESLint (`no-restricted-imports`).
- `gatcg-api` depende apenas de `core` e de APIs web padrão (`fetch`).
- **Somente o servidor fala com a API oficial** para dados de catálogo. O frontend fala com o
  servidor (REST) e acessa `api.gatcg.com` apenas para imagens de cartas (Fase 2).
- Tipos trocados entre servidor e frontend (`CatalogSnapshot`, `CatalogMeta`) ficam em `core`.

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
   pré-calcula texto normalizado, raridades e sets; `searchCards` filtra e ordena; `buildFacets`
   monta as opções de filtro a partir das listas oficiais. A UI usa `useDeferredValue` para
   manter a digitação fluida e renderiza a grade em lotes de 60.

## 4. Módulos e responsabilidades

| Módulo | Responsabilidade | Fase |
| --- | --- | --- |
| `core/domain` | `CatalogCard`, `Deck`, `DeckEntry`, zonas, helpers puros | 0 |
| `core/catalog` | `CatalogSnapshot`/`CatalogMeta`, guardas estruturais, `loadCatalog` | 1 |
| `core/interchange/types.ts` | Contratos `DeckExporter`, `DeckImporter`, `CardLookup` | 0 (impl. na 5) |
| `gatcg-api` | HTTP (timeout, retry, erros tipados), validação de JSON, mapeamento | 0 |
| `server/catalog` | Sincronização completa, serviço com refresh periódico, snapshot em disco | 1 |
| `server/app.ts` | Rotas REST (`/api/health`, `/api/catalog/meta`, `/api/catalog`) | 1 |
| `core/catalog/search.ts`, `facets.ts` | Índice, busca, filtros, ordenação e facetas | 2 |
| `web/catalog` | Cliente REST, cache IndexedDB, `useCatalog` (com novas tentativas), contexto, status | 1–2 |
| `web/features/catalog-browser` | Tela de catálogo: busca, filtros, grade, diálogo de detalhes | 2 |
| `web/ui` | Componentes genéricos reutilizáveis | 2 |
| `core/validation` | Motor que interpreta o ruleset oficial | 4 |
| `core/interchange/*` | Omnidex, texto, JSON, imagem | 5 |
| `core/stats` | Estatísticas por zona | 6 |
| `web/persistence` | Repositório de decks (IndexedDB), migrações, backup | 3 |

## 5. Decisões principais

### 5.1 Modelo de deck
- `DeckEntry` referencia a carta pelo **`uuid` oficial** (`cardId`), com quantidade separada.
  A zona é a lista onde a entrada está (`deck.zones[zone]`), nunca texto livre.
- `nameSnapshot` guarda o nome da carta ao ser adicionada: o deck continua legível e exportável
  em texto mesmo sem catálogo. O catálogo segue sendo a fonte da verdade.
- `editionId` opcional guarda a impressão preferida (para imagem/exportação visual).
- `schemaVersion` permite migrações seguras na persistência.
- Todas as zonas existem em todo deck (listas vazias), inclusive `pantheon`, que só é exibida
  e validada no formato PANTHEON.

### 5.2 Catálogo servido pelo backend (decidido em 2026-11-13)
A carga completa direto da API oficial leva ~48 s (51 requisições de até 50 cartas). O servidor
Elysia mantém um snapshot enxuto e o entrega em uma requisição (~4,4 MB de JSON, ~640 KB com
gzip). Versão = hash do conteúdo, usada como ETag e para o cache do cliente.

### 5.3 Persistência
- **Servidor:** snapshot do catálogo em arquivo JSON (`CATALOG_SNAPSHOT_PATH`), gravado de forma
  atômica. Não há banco de dados.
- **Navegador:** IndexedDB com bancos separados: `ga-deckbuilder-cache` (catálogo, descartável)
  e, na Fase 3, um banco próprio para os decks do usuário. Decks permanecem locais; o repositório
  de decks será uma interface para permitir sincronização remota futura.

### 5.4 Validação (Fase 4)
Baseada no **ruleset oficial em JSON** (`GET /omnidex/decklist-validator?format=`), já incluído no
snapshot do catálogo. Chaves desconhecidas ⇒ "validação incompleta", nunca "deck legal".

### 5.5 Exportação de imagem (Fase 5)
Canvas 2D nativo + `canvas.toBlob()`. Imagens da API com CORS `*` (`crossOrigin = 'anonymous'`).

## 6. Execução e implantação

- **Desenvolvimento:** `bun run dev` inicia servidor (porta 3000) e Vite (5173). O Vite encaminha
  `/api` para o servidor (`apps/web/vite.config.ts`).
- **Produção (a definir na Fase 8):** o build do frontend é estático (`apps/web/dist`). O servidor
  pode ficar na mesma origem (atrás de proxy reverso) ou em outra, informada em `VITE_SERVER_URL`
  no build — neste caso será preciso habilitar CORS no servidor.

## 7. Convenções

- **Idioma:** código e identificadores em inglês; comentários, documentação e textos de UI em
  português (pt-BR). Nomes de cartas/termos do jogo permanecem em inglês, como na API.
- **TypeScript estrito** (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `verbatimModuleSyntax`). Use `import type` para tipos.
- **Domínio imutável:** tipos `readonly`; funções retornam novos objetos.
- **Funções puras e injeção de dependências** (ex.: `now`, `fetchFn`, `sleep`, `hash`).
- **Erros:** a camada de API lança apenas `ApiError` com `kind` tipado; a UI decide a mensagem
  pelo `kind`. Dados externos inválidos geram erro com o caminho do campo, nunca valores inventados.
- **Testes:** `bun test`. Arquivos `*.test.ts` ao lado do código (`core`) ou em `test/`
  (`gatcg-api`, `server`). Fixtures apenas de dados reais, com origem e data registradas.

## 8. Critérios mínimos de qualidade por entrega

1. `bun run check` sem erros (type-check, lint, formatação, testes, build).
2. Regras de negócio novas cobertas por testes unitários em `core`.
3. Integrações novas testadas com fixtures reais e cenários de erro.
4. UI com estados de carregamento, vazio e erro; navegável por teclado.
5. Documentação e `ROADMAP.md` atualizados; limitações registradas.
