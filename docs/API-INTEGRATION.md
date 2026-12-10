# Integração com a API oficial

- Documentação: https://api-docs.gatcg.com/ (OpenAPI 1.1.0; índice em `/llms.txt`)
- Base: `https://api.gatcg.com`
- Implementação: `packages/gatcg-api`
- Última verificação com respostas reais: **2026-11-13**
- A API oficial não tem preço, `productId` nem nenhum campo do TCGplayer. Os preços vêm do
  TCGCSV e o câmbio do Frankfurter: ver [`PRICES.md`](PRICES.md).

## 1. Características verificadas

| Item | Observado |
| --- | --- |
| Autenticação | Nenhuma para leitura |
| CORS | `access-control-allow-origin: *` em JSON e imagens; métodos GET/POST/OPTIONS |
| Compressão | Brotli. Página de 50 cartas: ~490 KB de JSON, ~27 KB transferidos |
| Cache HTTP | JSON: `public, max-age=0, must-revalidate`. Imagens: `public, max-age=14400` (4 h) |
| Limites de taxa | Não documentados. Nenhum 429 observado com 4 requisições simultâneas |
| Volume | **2.535 cartas**, **5.032 edições**, 51 páginas de 50 |
| Tempo | Sincronização completa (51 páginas, concorrência 4): **~47 s** |
| Infraestrutura | Vercel + Cloudflare (`x-vercel-id`, `cf-ray`) |

## 2. Endpoints utilizados

| Método/rota | Uso | Função em `GatcgApi` |
| --- | --- | --- |
| `GET /` | Saúde/metadados (`message`, `db`, `commit_hash`, `deploy_hash`, `request_received`) | `getMeta()` |
| `GET /cards/search` | Catálogo e busca paginada | `searchCards(params)` |
| `GET /cards/{slug}` | Carta individual; 404 → `{"error":"Not found"}` | `getCardBySlug(slug)` |
| `GET /option/search` | Listas oficiais: `class`, `element`, `type`, `subtype`, `rarity`, `set`, `gameFormat`, `language`, `stat`… | `getOptions()` |
| `GET /omnidex/decklist-validator?format=` | Ruleset oficial de construção (STANDARD, DRAFT, PANTHEON) | `getDeckRuleset(format)` |
| `GET /cards/images/{edition_uuid}.jpg` | Imagem da edição (500×700 JPG, ~125 KB) | `imageUrl(path)` |

Outros endpoints conhecidos e ainda não usados: `/cards/autocomplete?name=` (até 10 resultados,
edições resumidas), `/cards/random`, `/cards/edition/{edition_slug}`,
`/cards/{set_prefix}/{collector_number}`, `/champions/`, `/featured-sets`, `/changelog/list`,
`POST /omnidex/decklist-validator` (validação de uma lista — ver `DECK-VALIDATION.md`).

### `/cards/search` — parâmetros relevantes
Filtros: `name` (similar), `slug` (exato), `type[]`, `element[]` (`"null"` = sem elemento),
`class[]`, `subtype[]` (cada um com `*_logic` AND/OR), `speed[]` (`fast|none|slow`), `stats`,
`effect`, `prefix[]`, `rarity`, `collector_number`, `legality_format` + `legality_state`/`legality_limit`,
`last_update`/`edition_last_update` (data `YYYY-MM-DD`, "maior que").
Ordenação: `sort` (`collector_number` padrão, `name`, `cost_memory`, `cost_reserve`, `level`,
`life`, `power`, `durability`, `rarity`) e `order` (`ASC|DESC`).
Paginação: `page` (≥1), `page_size` (1–50). Resposta: `data`, `has_more`, `page`, `page_size`,
`paginated_cards_count`, `total_cards`, `total_pages`, `sort`, `order`.
Listas são enviadas como parâmetros repetidos (`type=ACTION&type=ALLY`).

## 3. Modelo de carta e mapeamento

O mapper (`src/mappers.ts`) converte o JSON para `CatalogCard` (`@ga-deckbuilder/core`):

| API | Domínio | Observação |
| --- | --- | --- |
| `uuid` | `id` | Identificador estável (10 caracteres) |
| `slug`, `name` | `slug`, `name` | **Nomes não são únicos** (ex.: 18× "Nameless Champion") |
| `types`, `subtypes`, `classes`, `elements` | idem | Valores em maiúsculas (`CHAMPION`, `FIRE`) |
| `cost {type, value}` | `cost {kind, value}` ou `null` | `value` string numérica ou `"X"`; `type: none` ⇒ `null` |
| `speed` (boolean\|null) | `'fast' \| 'slow' \| null` | `true` = Fast |
| `effect_raw` / `effect` | `effectText` / `effectMarkup` | `effect` é template com marcação (`**…**`, `CARDNAME`) |
| `legality` | `legality` | **Real:** `{"STANDARD":{"limit":0}}` (docs dizem número) |
| `rule[]` | `rulings[]` | `title: ""` normalizado para `null` |
| `default_edition` | `defaultEditionId` | |
| `editions[]` | `editions[]` | `image`, `set{id,name,prefix,language,release_date}`, `collector_number`, `rarity`, `configuration`, `orientation`, `other_orientations` |
| `last_update` | `lastUpdate` | Base da sincronização incremental |

Ignorados de propósito: campos deprecados (`cost_memory`, `cost_reserve`, `element`,
`effect_html`), `circulations`, `thema_*`, `graphics`, `references`/`referenced_by` (podem ser
adicionados quando houver uso).

### Divergências entre documentação e respostas reais
1. `legality`: objeto `{limit}` por formato, não número.
2. `edition_id` na carta: listado como obrigatório nas docs, **ausente** nas respostas.
3. `legality_state=RESTRICTED` retorna o mesmo conjunto que `ANY` com limite (149 cartas): não há
   distinção prática de "restrita".
4. `/option/search` → `set[].value` é o prefixo do set (ex.: `"PRD 1st"`, `"DOA Alter"`), não um ID.
5. **2026-12-05** (atualização geral do índice em 2026-12-04): `cost.type` ganhou `"aria"`
   (Songs, ex.: `chromatic`; `cost_memory`/`cost_reserve` nulos) e `legality` pode trazer um
   formato com valor `null` (`dielectric-prelate`: `{"DRAFT": null, "STANDARD": {"limit": 0}}`).
   Antes da correção, as 8 cartas eram descartadas (`rejectedCards`). Agora `aria` é um `kind`
   de custo e o formato nulo é tratado como ausente (sem limite próprio). **Dúvida em aberto:** o
   significado do `null` não está documentado. Fixture: `cards-2026-12.sample.json`.
   Opções novas no mesmo dia: tipo `UNLOCKABLE`, subtipos `PROGRAM`, `SIGNATURE` e `SONG`, sets
   `CBL`, `CBL 1st`, `CBLP`, `CBLEVP`, `CBLOS`, `PD-SKY`, `PD-HMO`, `ReC-SKY` e `ReC-MST`; o
   ruleset ganhou a zona `song` (`GAME-RULES.md` §2).

### Coleções (`editions[].set`), verificado no snapshot de 2026-11-18
- 64 coleções. O `id` é o identificador estável; o `prefix` é único por `id` (nenhum prefixo
  compartilhado) e é o que vem impresso no rodapé da carta.
- Promos (`P22`…`P26`), kits e demos, 1st Edition, Alter, Starter Decks, Armaments, Event Packs,
  Re:Collection etc. são coleções próprias, com `id` e prefixo próprios. A API não informa a qual
  coleção "principal" cada uma pertence.
- `release_date` existe em todas, mas três (`P26`, `PRDEVP`, `SP4`) vêm com `1970-01-01T00:00:00`
  (valor de preenchimento; o app não corrige).
- Uma carta pode ter mais de uma edição na mesma coleção (172 pares carta/coleção), às vezes com
  o mesmo número de colecionador e raridades diferentes. Números de colecionador nem sempre são
  só dígitos (`044A`, `069KS`).
- Uso no app: filtro de coleção da exportação de wantlist (`docs/IMPORT-EXPORT.md` §5.3).

## 4. Validação de respostas e tratamento de erros

- `HttpClient` (`src/http.ts`): timeout (15 s, cobre corpo), cancelamento via `AbortSignal`,
  novas tentativas **só em GET** para `network`, `timeout`, `429` e `5xx`, com backoff
  exponencial (500 ms, 1 s).
- Erros são sempre `ApiError` com `kind`: `network`, `timeout`, `aborted`, `not-found`,
  `rate-limited`, `http`, `invalid-response`.
- `parse.ts` valida o JSON em tempo de execução, sem bibliotecas. Falha ⇒ `invalid-response`
  com o caminho exato do campo (ex.: `search.data[3].editions[0].set.prefix`).
- Em páginas de busca, uma carta inválida vai para `rejected` (com motivo) e as demais seguem;
  o wrapper inválido falha a página inteira.
- Verificação ao vivo (2026-11-13): o catálogo completo foi lido pelo cliente real —
  **2.535/2.535 cartas aceitas, 0 rejeitadas**, IDs únicos.

## 5. Cache e atualização (implementado na Fase 1)

**Decisão (2026-11-13):** o catálogo é obtido pelo **servidor Elysia** (`apps/server`) e servido ao
frontend como um snapshot único. O frontend não chama a API oficial para dados de catálogo.

| Dado | Onde | Estratégia |
| --- | --- | --- |
| Catálogo (cartas, opções, rulesets) | Servidor: memória + arquivo JSON | Sincronização **completa** na inicialização (se não houver snapshot ou se tiver mais de `CATALOG_REFRESH_HOURS`, padrão 24 h) e periodicamente. Falha ⇒ mantém o snapshot anterior e registra `lastError`; sem snapshot nenhum (rotas em 503), tenta de novo em 30 s, dobrando até 15 min, até conseguir |
| Snapshot no navegador | IndexedDB `ga-deckbuilder-cache` | Mostra o cache na hora; consulta `/api/catalog/meta`; baixa `/api/catalog` só se a versão mudou |
| Imagens | Cache HTTP do navegador (4 h) | Carregadas só a 400 px da tela (`IntersectionObserver` compartilhado em `ui/CardImage.tsx`; o lazy nativo antecipava ~3× as visíveis), tamanhos fixos. A API só oferece 500×700 (~125 KB): não há miniatura oficial |

Por que sincronização completa (e não incremental por `last_update`): ~51 requisições por dia
são uma carga mínima, e a carga completa também detecta cartas removidas, o que o modo
incremental não faz. Incremental pode ser adicionado se houver necessidade medida.

Garantias da sincronização (`apps/server/src/catalog/sync.ts`) — senão nada é substituído:
- todas as páginas obtidas; aceitas + rejeitadas = `total_cards`;
- IDs únicos (detecta paginação inconsistente);
- cartas ordenadas de forma determinística; `version` = hash do conteúdo (muda só quando os dados
  mudam) e é usada como ETag.

Medições com a API real (2026-11-13), executando o código de sincronização: 2.535 cartas,
0 rejeitadas, 3 formatos, **~48 s**; snapshot de **4,38 MB** de JSON, **~641 KB com gzip**.

### Endpoints do servidor

| Rota | Resposta |
| --- | --- |
| `GET /api/health` | `{ status: 'ok', catalog: { ready, syncing, version, generatedAt, cardCount, lastError } }` |
| `GET /api/catalog/meta` | `CatalogMeta` (`schemaVersion`, `version`, `generatedAt`, `cardCount`, `formats`, `rejectedCount`); **503** antes da primeira sincronização |
| `GET /api/catalog` | `CatalogSnapshot` completo; `ETag`, `If-None-Match` ⇒ 304, gzip se aceito; **503** antes da primeira sincronização |

Tipos em `packages/core/src/catalog/types.ts`.

### Modo degradado
- API oficial fora do ar: o servidor continua servindo o último snapshot.
- Servidor fora do ar: o navegador usa o snapshot do IndexedDB e avisa "modo offline".
- Sem nenhum dos dois: o catálogo fica indisponível (mensagem e botão "Tentar novamente");
  os decks continuam acessíveis e editáveis pelo `nameSnapshot` (verificado em 2026-11-13; só a
  adição de cartas fica indisponível).
