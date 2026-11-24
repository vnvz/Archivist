# Feature: preços do TCGplayer — especificação para implementação

> Documento de construção para o Claude Code. Escrito em 2026-11-23 a partir da leitura do
> código (versão do site 0.4.6) e de pesquisa feita em 2026-11-21/23. Fase proposta: **Fase 17**,
> versão **0.5.0** (recurso novo ⇒ sobe o `y`, regra do `CHANGELOG.md`).
>
> Antes de começar: leia `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/API-INTEGRATION.md` e
> `docs/DEPLOYMENT.md`. Siga o fluxo do `CLAUDE.md` §3. Não presuma formatos externos: a seção 4
> lista o que já foi conferido e o que **ainda precisa ser conferido com respostas reais** antes
> de codar.

## 1. O que o usuário pediu

1. **Preço ao abrir a carta**: o preço aparece no detalhe da carta (`CardDetailDialog`).
2. **Preço do deck** na página do deckbuilder. **Não** entra na exportação em imagem.
3. **Edição exata**: o preço é o da edição que está sendo vista. Se a edição não for encontrada
   no TCGplayer, mostrar um **tooltip** (ao passar o mouse) dizendo que a carta não foi
   encontrada no TCGplayer.
4. **Opcional (viabilidade confirmada)**: converter para a moeda local do usuário com a cotação
   diária mais recente, atualizando no máximo **1 vez por dia**.

## 2. Decisões já tomadas

| Data | Decisão | Por quê |
| --- | --- | --- |
| 2026-11-21 | **Fonte: TCGCSV** (tcgcsv.com), espelho diário e gratuito dos dados da API do TCGplayer. **Aprovado pelo usuário.** | A API do TCGplayer não concede chaves novas ("We are no longer granting new API access", docs.tcgplayer.com/docs/getting-started). A API oficial de GA não tem nenhum campo de TCGplayer, preço ou productId. |
| 2026-11-21 | Câmbio pelo **Frankfurter** (api.frankfurter.dev): sem chave, taxas diárias de bancos centrais | Gratuito, sem cadastro, cobre BRL e moedas latino-americanas |
| 2026-11-23 | Moeda padrão **sem geolocalização e sem consulta de IP**: vem da região do idioma do navegador, com seletor | `Permissions-Policy` já bloqueia `geolocation`; IP exigiria serviço de terceiros, mudança de CSP e da política de privacidade |
| 2026-11-23 | Preços e câmbio são buscados **pelo build/servidor**, nunca pelo navegador | O CORS do TCGCSV bloqueia o navegador; a CSP (`connect-src`) também. Mesmo padrão do catálogo |
| 2026-11-23 | **Total do deck usa a edição exibida de cada entrada** (`entry.editionId ?? edição padrão`) | É a "edição exata que está sendo vista" no deck |
| 2026-11-23 | Total = zonas oficiais (`LEGALITY_ZONES`: main, material, sideboard, pantheon). **Tokens e Maybeboard aparecem à parte, fora do total** | Mesma regra de "Maybeboard não entra em nada competitivo"; tokens não são compra do deck |
| 2026-11-23 | Preço principal = `marketPrice`; se nulo, `lowPrice` (rotulado "menor preço") | `marketPrice` é nulo em produtos sem vendas recentes |
| 2026-11-23 | Normal e Foil mostrados separados no detalhe. No total do deck: **Normal**; se só existir Foil, usa Foil e marca | A API de GA não informa acabamento por entrada de deck |
| 2026-11-23 | Preço **opcional e não bloqueante**: falha de preço nunca derruba o build, o catálogo ou o app | Preço é informação acessória |

**Fora do escopo:** preço na imagem exportada, na wantlist e na lista de decks; histórico de
preços; preço por condição/idioma (o TCGCSV não tem). A wantlist fica como ideia futura no
backlog.

Estas decisões podem ser revistas pelo usuário. Se algo na implementação as contrariar (por
exemplo, a verificação da §4.3 mostrar que o casamento por edição não é confiável num tipo de
set), **registre a dúvida e pergunte antes** (`CLAUDE.md` §2.10).

## 3. Como o código funciona hoje (pontos de integração)

**Produção é estática (Vercel, plano Hobby).** Não há servidor contínuo:

- `bun run build:static` = `bun run build` + `bun apps/server/src/build-static-catalog.ts apps/web/dist`.
  - Esse script roda `syncCatalog` e grava `dist/catalog/snapshot.json` e `meta.json` (`catalog/static-files.ts`).
  - Se a sincronização falhar, o build falha e a Vercel mantém o deploy anterior.
- `vercel.json` reescreve `/api/catalog` → `/catalog/snapshot.json` e `/api/catalog/meta` → `/catalog/meta.json`.
- `.github/workflows/refresh-catalog.yml` dispara um deploy por dia às **06:17 UTC**. O TCGCSV atualiza por volta das 20h de Nova York (~01:00 UTC), então o build diário pega os preços do dia.
- `apps/server/test/static-publish.test.ts` compara as reescritas do `vercel.json` com
  `toEqual([...])` exato: **vai precisar ser atualizado**.

**Servidor Elysia** (dev e opções A/B):

- `CatalogService` (`apps/server/src/catalog/service.ts`):
  - mantém o snapshot em memória e em disco (`FileSnapshotStore`, gravação atômica);
  - sincroniza na inicialização se o snapshot tiver mais de 24 h, depois periodicamente;
  - em falha, mantém o anterior.
- Rotas em `apps/server/src/app.ts`: `/api/catalog/meta` (503 antes da 1ª sync) e `/api/catalog` (ETag, gzip, 304).
- Config: `apps/server/src/config.ts` + `.env.example`. Bootstrap: `apps/server/src/index.ts`.

**Domínio** (`packages/core`, puro, sem frameworks; regra do ESLint):

- `CatalogCard.editions[]`: `CardEdition` com `id` (uuid da edição), `collectorNumber` (string,
  ex. `044A`, `069KS`), `rarity` (número), `set.prefix` (ex. `ALC`, `HVN 1st`, `ReC-SLM`),
  `set.id`, `set.name` (`core/domain/card.ts`).
- `getDefaultEdition(card)`; rótulos de raridade em `snapshot.options.rarity`.
- `DeckEntry { cardId, quantity, nameSnapshot, editionId | null }` (`core/domain/deck.ts`).
  `ZONE_IDS` e `LEGALITY_ZONES` em `core/domain/zones.ts`.
- Tipos trocados entre servidor e web ficam no `core` (ex.: `core/catalog/types.ts`, com guardas
  `isCatalogSnapshot`/`isCatalogMeta`).

**Cliente HTTP:** `packages/gatcg-api/src/http.ts`.

- `HttpClient` tem timeout, retry só em GET (network/timeout/429/5xx), backoff e `ApiError` tipado.
- Não aceita cabeçalhos extras e não é exportado pelo pacote.

**Web:**

- Catálogo:
  - `catalog/server-remote.ts`: `fetch` com timeout de 30 s e erros tipados com mensagens do i18n;
  - `catalog/indexeddb-cache.ts`: banco `ga-deckbuilder-cache` v1, store `catalog`;
  - `catalog/useCatalog.ts` e `CatalogContext.tsx`;
  - `core/catalog/load-catalog.ts`: "cache primeiro, depois verifica a meta".
- Detalhe da carta: `features/catalog-browser/CardDetailDialog.tsx`.
  - O estado `edition` é a edição exibida, trocada pelo `<select>` de edições.
  - É usado pelo catálogo, pelo editor de deck (com `entry`) e pela wantlist.
- Editor: `features/deck-editor/DeckEditor.tsx`.
  - Renderiza `<ValidationPanel>` e `<StatsPanel deck={deck} />` acima da `deck-toolbar`.
  - `features/share/SharedDeck.tsx` reutiliza os mesmos painéis (deck compartilhado por link).
- Tooltip acessível já existente: `features/deck-editor/SideboardPoints.tsx`.
  - Botão com `aria-describedby`, abre com hover/foco/toque e fecha com Esc/blur; classes `points-tip*`.
  - **Reutilize esse padrão** (extraia um componente genérico em `ui/` se fizer sentido).
- Textos: só em `i18n/en.ts` e `i18n/pt-BR.ts` (mesmas chaves, tipadas). O componente usa
  `useI18n()` (`m`, `locale`, `number`, `date`…).
- Service worker (`apps/web/pwa/sw.js`): não intercepta `/api/*`, então não precisa mudar.
- CSP (`vercel.json` e `server/web.ts`): `connect-src 'self' …`. Como os preços são servidos pela
  própria origem, **não precisa mudar**. O link para o TCGplayer é navegação
  (`<a target="_blank" rel="noopener noreferrer">`), também sem mudança.

## 4. Fontes externas

### 4.1 TCGCSV — conferido em 2026-11-21

- Grand Archive = **categoria 74**. Endpoints:
  - `https://tcgcsv.com/last-updated.txt` (data/hora do último build);
  - `https://tcgcsv.com/tcgplayer/74/groups` (57 grupos em 2026-11-21);
  - `https://tcgcsv.com/tcgplayer/74/{groupId}/products`;
  - `https://tcgcsv.com/tcgplayer/74/{groupId}/prices`.
- Envelope: `{ totalItems, success, errors, results }`. Em `prices` **não há** `totalItems`.
- Produto:
  - `productId`, `name`, `cleanName`, `imageUrl`, `categoryId`, `groupId`, `url`, `modifiedOn`, `presaleInfo`;
  - `extendedData[]` (`{ name, displayName, value }`). Chaves vistas em Grand Archive:
    `Rarity`, `Number` (ex. `001`), `Description`, `CardType`, `CardSubtype`, `Element`, `Class`,
    `MemoryCost`, `Level`, `Life`, `Flavor Text`, `Power`, `Reserve Cost`, `Speed`, `Durability`;
  - produtos selados (boosters, caixas) **não têm** `extendedData`.
- Preço:
  - `{ productId, lowPrice, midPrice, highPrice, marketPrice|null, directLowPrice|null, subTypeName }`, em **USD**;
  - a chave é `productId` + `subTypeName`;
  - em Grand Archive, `subTypeName` ∈ {`Normal`, `Foil`};
  - no grupo 24070 (HVN), 204 produtos têm as duas linhas e 25 só uma.
- **Regras de uso** (tcgcsv.com/docs):
  - User-Agent próprio no formato `NomeDoApp/x.y.z` (ex. `Archivist/0.5.0`); genérico pode ser bloqueado;
  - 100 ms entre requisições;
  - não buscar várias vezes por dia;
  - mais de 10 mil requisições/dia pode gerar ban (a feature usa ~100);
  - não chamar a partir do navegador.
- **1ª edição e unlimited ficam no mesmo grupo** no TCGplayer (ex.: "Abyssal Heaven", grupo
  24070, só Normal/Foil). Nesses casos o preço vale para as duas edições do GA (`HVN` e
  `HVN 1st`) e a interface mostra uma nota.

### 4.2 Frankfurter — conferido em 2026-11-23

- `GET https://api.frankfurter.dev/v1/latest?base=USD`:
  - `{ amount: 1, base: "USD", date: "2026-11-20", rates: { BRL: 5.938, … } }`;
  - **29 moedas** (BCE): tem BRL, EUR, GBP, JPY, MXN, CAD, AUD, PHP; **não tem** ARS, CLP, COP.
- `GET https://api.frankfurter.dev/v2/rates?base=USD`:
  - **array** de `{ date, base, quote, rate }`, **200 entradas**, com criptomoedas (ex. `AAVE`, `ADA`);
  - a data pode variar por moeda; tem BRL, ARS, CLP, COP, MXN e PHP.
- **Recomendado: v2**, guardando só as moedas aceitas por `Intl.supportedValuesOf('currency')`
  (descarta cripto). Se a v2 se mostrar instável, use a v1 e registre a perda de cobertura.

### 4.3 Verificações obrigatórias antes de codar o casamento

Faça com requisições reais e registre os resultados em `docs/PRICES.md` (seção "Verificado com
respostas reais", como em `API-INTEGRATION.md`):

1. **`Number` por tipo de grupo.** Amostre um grupo de cada tipo:
   - set base (24070 HVN);
   - DOA 1st (23123);
   - Alter (23128);
   - promos (23133);
   - event pack (23125);
   - Re:Collection (23486) e Re:Collection Lite (24296);
   - Pantheon (24839);
   - Starter Decks (24367).

   Para cada um, confira o formato do `Number` (zeros à esquerda, sufixos `A`/`KS`, prefixo do
   set?) contra `CardEdition.collectorNumber` do snapshot.
2. **Nomes.** O TCGplayer acrescenta sufixos (ex. `(CPR)` em promos)? `cleanName` ajuda?
3. **Raridade.** Os valores de `extendedData.Rarity` correspondem aos rótulos de
   `snapshot.options.rarity`? Isso é necessário para desempatar edições com o mesmo número e
   raridades diferentes (`API-INTEGRATION.md` §3: 172 pares carta/coleção têm mais de uma edição).
4. **Re:Collection Lite** (24296, 24297). O GA não tem set "Lite" separado: confira se essas
   cartas são edições dentro de `ReC-SLM`/`ReC-SHD` ou se não existem na API de GA. Só inclua os
   grupos Lite no mapa se o casamento ficar sem ambiguidade.
5. **Link do produto.** Confirme se `url` segue `https://www.tcgplayer.com/product/{productId}/…`.
   Se sim, guarde só o `productId` e monte o link; se não, guarde `url`.
6. **Tamanho.** Meça o JSON final dos preços (estimativa: ~5 mil edições, ~300 KB cru, ~60 KB
   gzip).

## 5. Casamento edição GA → produto TCGplayer

### 5.1 Tabela de sets (estática, no `core`)

`GA_SET_TO_TCGPLAYER_GROUPS: Readonly<Record<string, readonly number[]>>`, indexada pelo
`set.prefix` do GA:

- um array vazio quer dizer "confirmado que não existe no TCGplayer";
- um prefixo **ausente** da tabela gera aviso no relatório (set novo do GA ainda não mapeado);
- grupos do TCGCSV que nenhum prefixo usa também entram no relatório (set novo do TCGplayer).

A proposta abaixo foi montada comparando os 64 sets de `/option/search` com os 57 grupos do
TCGCSV (2026-11-21). **É proposta: confirme cada linha na verificação da §4.3.**

| Prefixo GA | Grupo(s) TCGCSV | Observação |
| --- | --- | --- |
| `DOA 1st` | 23123 | |
| `DOA Alter` | 23128 | |
| `DOAp` | 23131 | |
| `DOASD` | 23124 | |
| `FTC` | 23212 | |
| `FTCA` | — | sem equivalente |
| `ALC`, `ALC 1st` | 23338 | 1ª ed. compartilhada |
| `ALC Alter` | 23996 | |
| `ALCSD` | 23340 | |
| `MRC`, `MRC 1st` | 23456 | 1ª ed. compartilhada |
| `MRC Alter` | 24295 | "Mercurial Heart Alter Edition" |
| `AMB`, `AMB 1st` | 23545 | 1ª ed. compartilhada |
| `AMB Alter` | 24605 | |
| `AMBSD` | 23544 | |
| `AMBDP` | 24074 | |
| `HVN`, `HVN 1st` | 24070 | 1ª ed. compartilhada |
| `DTR`, `DTR 1st` | 24366 | 1ª ed. compartilhada |
| `DTR Alter` | 24867 | |
| `DTRSD` | 24367 | |
| `PTM`, `PTM 1st` | 24457 | 1ª ed. compartilhada |
| `PTMEVP` | 24538 | |
| `PTMLGS` | — | sem equivalente (confirmar) |
| `RDO`, `RDO 1st` | 24590 | 1ª ed. compartilhada |
| `RDOEVP` | 24662 | |
| `RDOP` | 24594 | grupo "Radiant Origins: Pantheon" (abrev. `RDOPD`): confirmar |
| `RDOPD`, `RDOA` | — | sem equivalente (confirmar) |
| `PRD`, `PRD 1st` | 24713 | 1ª ed. compartilhada |
| `PRDP` | 24839 | |
| `PRDSD` | 24714 | |
| `PRDG` | 24840 | |
| `PRDDP` | 24838 | |
| `PRDEVP` | 24841 | |
| `ReC-SLM` | 23486 (+24296?) | Lite: ver §4.3 item 4 |
| `ReC-SHD` | 23485 (+24297?) | Lite: ver §4.3 item 4 |
| `ReC-HVF` | 24075 | "Guo Jia Re: Collection, Heaven's Favored" |
| `ReC-IDY` | 24076 | "Diao Chan Re: Collection, Idyll Corsage" |
| `ReC-BRV` | 24458 | "Merlin Re: Collection, Brilliant Vestige" |
| `ReC-AUR` | 24591 | "Mordred Re: Collection, Aurelian Regent" |
| `EVP` | 23125, 23436, 23784, 24252 | 4 grupos: o nome é obrigatório |
| `P22`, `P23`, `P24`, `P25`, `P26` | 23133 | grupo único "Promotional Cards": o nome é obrigatório |
| `KSP` | 23132 | |
| `GSC` | 23126 | "Region Exclusive Promotional Cards" |
| `PRXY` | 23532 | |
| `SLC` | 23511 | |
| `SP1` / `SP2` / `SP3` / `SP4` | 23216 / 23562 / 24370 / 24744 | |
| `PP1` | 24953 | grupo publicado em 2026-11-01 |
| `DEMO22` / `DEMO23` | 23130 / 23238 | |

Ainda não estão no GA (2026-11-21), então ficam no relatório como grupos sem uso: 24904
(.asphodel/cantabile), 24905, 24906 e 24907.

### 5.2 Algoritmo (função pura, determinística)

Para cada edição do snapshot:

1. `groups = GA_SET_TO_TCGPLAYER_GROUPS[edition.set.prefix]`.
   - Ausente: resultado `unmapped-set`.
   - `[]`: resultado `no-tcgplayer-set`.
2. Candidatos: produtos desses grupos com `extendedData.Number` igual a
   `edition.collectorNumber`, comparando os dois normalizados:
   - maiúsculas;
   - sem zeros à esquerda na parte numérica: `001` → `1`, `044A` → `44A`.

   Ignore produtos sem `Number` (selados). Sem candidato: `no-number-match`.
3. Filtre por **nome normalizado**:
   - NFKD sem acentos e minúsculas;
   - remova sufixos entre parênteses (ex. "(CPR)"), espaços repetidos e pontuação nas pontas.

   Número igual com nome diferente: `name-mismatch`. **Nunca** mostrar preço de outra carta.
4. Mais de um candidato: desempate pela raridade (`extendedData.Rarity` contra o rótulo de
   `options.rarity` da edição). Ainda ambíguo: `ambiguous`, tratado como não encontrado.
5. Um candidato: `matched`, com:
   - linhas de preço `Normal` e `Foil` (cada uma `{ market, low }`);
   - `note: 'shared-printing'` quando o prefixo termina em ` 1st` ou o grupo também atende a edição base.

   Produto encontrado mas sem nenhuma linha de preço: `no-price` (mensagem própria na interface).

O relatório (`PriceMatchReport`) conta cada resultado por prefixo e lista as edições não
casadas e os grupos sem uso. O build o imprime resumido. No servidor, o relatório também vai
para `data/prices-report.json` para revisão.

## 6. Arquitetura proposta

```
tcgcsv.com ─┐ (build diário / servidor, ~100 req, 100 ms entre elas, User-Agent próprio)
            ├──► matchEditions(catalog, products, prices) ──► PriceSnapshot ──► /api/prices(+meta)
frankfurter ┘                                         (+ fx)                       │
web: loadPrices (cache IndexedDB próprio, não bloqueia nada) ◄───────────────────────┘
       └─ PricesContext ──► PriceBlock (detalhe da carta) e PricePanel (editor e deck compartilhado)
```

### 6.1 `packages/core/src/prices/` (novo; exportar em `core/src/index.ts`)

- `types.ts`:
  - `PriceRow { market: number|null; low: number|null }`;
  - `EditionPrice { productId; normal?: PriceRow; foil?: PriceRow; note?: 'shared-printing' }`;
  - `PriceSnapshot`:
    - `schemaVersion`;
    - `version` (hash do conteúdo);
    - `generatedAt`;
    - `source: { tcgcsvUpdatedAt, catalogVersion }`;
    - `currency: 'USD'`;
    - `editions: Record<EditionId, EditionPrice>`;
    - `unmatched: Record<EditionId, UnmatchedReason>`;
    - `fx: { base: 'USD'; date; provider: 'frankfurter'; rates: Record<string, number> } | null`.
  - `PriceMeta` e guardas `isPriceSnapshot`/`isPriceMeta`, no mesmo estilo de `core/catalog/types.ts`.
  - Guardar `unmatched` permite à interface diferenciar "não encontrada" de "preços não carregados".
- `set-map.ts`: a tabela da §5.1.
- `match.ts`: `matchEditions(cards, options, products, prices)` → `{ editions, unmatched, report }`.
  - Recebe dados já validados; nenhum I/O.
- `deck-price.ts`: `deckPrice(deck, getCard, prices)`.
  - Usa a edição exibida de cada entrada.
  - Devolve por zona: `{ total, pricedCopies, missingCopies, foilFallbackCopies }`.
  - Devolve o total das zonas oficiais e, à parte, Tokens e Maybeboard.
  - Soma em **centavos inteiros** para evitar erro de ponto flutuante.
- `currency.ts`:
  - `currencyForLocale(languages)`: região do primeiro idioma com região (`pt-BR` → `BRL`), por um
    mapa região → moeda pequeno e testado; sem região ou desconhecida → `USD`;
  - `convert(amountUsd, currency, fx)` → número ou `null` se não houver taxa.

### 6.2 Clientes externos

- Crie `packages/prices-api` (`@ga-deckbuilder/prices-api`), usado só pelo servidor/build:
  - `tcgcsv.ts`: `getLastUpdated`, `getGroups`, `getProducts(groupId)`, `getPrices(groupId)`, com
    validação em tempo de execução (o padrão de `gatcg-api/src/parse.ts`, com o caminho do campo
    no erro);
  - `frankfurter.ts`: `getUsdRates()`.
- Para não duplicar o `HttpClient`:
  - acrescente uma opção `headers` em `HttpClientOptions` (padrão: nenhuma, sem mudar o
    comportamento atual);
  - exporte `HttpClient` de `@ga-deckbuilder/gatcg-api`;
  - `prices-api` depende de `core` e `gatcg-api`.

  Se preferir mover o `HttpClient` para um lugar neutro, justifique no `ARCHITECTURE.md` §2
  (regras de dependência).
- Espera de 100 ms entre requisições ao TCGCSV (`sleep` injetável para testes) e User-Agent
  `Archivist/<versão de apps/web/package.json>`.
- Busque só os grupos que aparecem na tabela, mais `/groups`, para o relatório de grupos novos.

### 6.3 Build estático (produção)

- Crie `apps/server/src/build-static-prices.ts <dist>` e acrescente ao `build:static`, **depois**
  do catálogo. O script:
  - lê `dist/catalog/snapshot.json`;
  - sincroniza preços e câmbio;
  - grava `dist/prices/snapshot.json` e `dist/prices/meta.json`.
- **Nunca falha o build.**
  - Se o TCGCSV falhar, tenta `PRICES_FALLBACK_URL` (padrão
    `https://archivist-ga.vercel.app/api/prices`, o deploy anterior) e o aceita se tiver menos de
    7 dias e `isPriceSnapshot`.
  - Se também falhar, não grava nada: `/api/prices` dá 404 e a interface diz "preços indisponíveis".
  - Câmbio que falha vira `fx: null`, e os preços seguem em USD.
  - Sai com código 0 e imprime `[prices] AVISO: …`.
- `vercel.json`: novas reescritas `/api/prices` → `/prices/snapshot.json` e `/api/prices/meta`
  → `/prices/meta.json`. Atualize `static-publish.test.ts` (reescritas e cache revalidado).

### 6.4 Servidor Elysia (dev e opções A/B)

- `apps/server/src/prices/`: `PriceService` no molde do `CatalogService`.
  - Snapshot em disco (`PRICES_SNAPSHOT_PATH`, padrão `./data/prices-snapshot.json`).
  - Na inicialização carrega do disco. Se tiver mais de `PRICES_REFRESH_HOURS` (padrão 24) **e**
    o `last-updated.txt` for mais novo, sincroniza. Isso evita bater no TCGCSV a cada
    `bun run dev`.
  - Depende do catálogo pronto (`catalog.getSnapshot()`) e, quando a versão do catálogo mudar,
    recalcula o casamento com os produtos que já tem.
  - Falha mantém o anterior.
- Rotas em `app.ts`: `GET /api/prices/meta` e `GET /api/prices` (ETag, gzip, 304; 503
  `prices-unavailable` antes da 1ª sync). `/api/health` passa a incluir o estado dos preços.
- `PRICES_ENABLED` (padrão `true`): com `false`, nada é baixado e as rotas respondem 503. Útil em
  testes e para quem hospeda sem querer o TCGCSV.
- Documente as variáveis novas em `config.ts`, `.env.example` e `DEPLOYMENT.md` §6.

### 6.5 Web

- `apps/web/src/prices/`:
  - `server-remote.ts`, no padrão de `catalog/server-remote.ts`;
  - `indexeddb-cache.ts` num **banco próprio**, `ga-deckbuilder-prices`. Assim não é preciso subir
    a versão do `ga-deckbuilder-cache` nem coordenar dois openers;
  - `usePrices`/`PricesContext`. Reutilize a política do `loadCatalog`, generalizando-a no `core`
    se ficar simples, ou um equivalente pequeno.
  - **Sem** as novas tentativas automáticas do catálogo: uma tentativa ao abrir o app. Erro deixa
    o estado "indisponível", e o cache é usado se existir.
- `PriceBlock` no `CardDetailDialog`, logo abaixo do seletor de edições (`editionPicker`),
  reagindo à troca de `edition`:
  - "Normal: R$ 12,40 · Foil: R$ 41,00", com o menor preço em texto discreto;
  - link "Ver no TCGplayer" (nova aba);
  - "atualizado em 21/11";
  - nota "1ª edição e unlimited têm o mesmo preço no TCGplayer" quando `shared-printing`.
- Estados do `PriceBlock`:

  | Estado | O que mostra |
  | --- | --- |
  | carregando | texto curto |
  | não encontrada | "—" com o **tooltip** "Esta carta não foi encontrada no TCGplayer" |
  | sem anúncios | "Sem preço no TCGplayer" |
  | indisponível | "Preços indisponíveis no momento" |

  Em todos, o tooltip abre com hover, foco e toque, no padrão do `SideboardPoints`.
- `PricePanel` no `DeckEditor`, junto de `ValidationPanel`/`StatsPanel`. Ele aparece também no
  `SharedDeck`, que já reutiliza os painéis.
  - Total do deck (zonas oficiais) e linha por zona; Tokens e Maybeboard listados "fora do total".
  - "N cópias sem preço" (com a lista das cartas ao expandir) e "N em Foil (sem preço Normal)".
  - Recalculado a cada alteração (`useMemo` sobre `deck`, `data` e `prices`).
- **Moeda:**
  - preferência `ga-deckbuilder:currency` no `localStorage`, com leitura/gravação protegidas como
    em `ui/edit-mode.ts`;
  - padrão `currencyForLocale(navigator.languages)`;
  - seletor pequeno dentro do `PriceBlock` e do `PricePanel` (o cabeçalho já está cheio no celular),
    com as moedas que têm taxa no snapshot mais USD;
  - formatação com `Intl.NumberFormat(locale, { style: 'currency', currency })`;
  - valor convertido com "≈" e tooltip "US$ 2,10 · cotação de 20/11/2026 (Frankfurter)";
  - sem taxa para a moeda escolhida: mostra USD e avisa.
- Crédito visível no bloco e no painel: "Preços: TCGplayer (via TCGCSV)". Acrescente uma frase em
  `public/terms.html`: preços são estimativas de terceiros, sem garantia. Não há coleta de dados
  nova, então a política de privacidade não muda (confirmar ao ler o texto).
- Todo texto novo vai em `i18n/en.ts` e `i18n/pt-BR.ts` (sugestão: namespace `prices`), inclusive
  `aria-label` e `title`.

## 7. Testes (mínimo)

- `core/prices/match.test.ts`, com **fixtures reais** do TCGCSV de alguns grupos (base, promo,
  event pack, Alter) e edições reais do snapshot. Registre origem e data no README das fixtures.
  Casos:
  - casamento simples;
  - 1ª edição compartilhada;
  - número com sufixo (`044A`);
  - colisão de número em promo resolvida pelo nome;
  - nome divergente (deve dar não encontrado);
  - empate resolvido pela raridade;
  - prefixo não mapeado;
  - produto sem linha de preço.
- `core/prices/deck-price.test.ts`:
  - soma em centavos;
  - edição escolhida contra a padrão;
  - fallback para Foil;
  - zonas fora do total;
  - carta fora do catálogo.
- `core/prices/currency.test.ts`: região → moeda, conversão e ausência de taxa.
- `prices-api`: validação de respostas inválidas, User-Agent enviado, espera entre requisições e
  erros HTTP (fetch dublê, como em `gatcg-api/test/http.test.ts`).
- Servidor:
  - `PriceService`: carrega do disco, pula a sync quando o `last-updated` não mudou, falha mantém
    o anterior, recalcula quando o catálogo muda;
  - rotas: 503, ETag/304 e gzip;
  - `build-static-prices`: fallback e "nunca falha o build".
- Web: cache de preços com `fake-indexeddb`; preferência de moeda.
- e2e (`e2e/prices.e2e.mjs`, acrescentar ao `bun run e2e`):
  - abrir uma carta e ver o preço;
  - trocar a edição e ver o preço mudar;
  - tooltip de não encontrada (com mouse, teclado e toque no celular);
  - total no editor;
  - troca de moeda;
  - axe nos três temas.
- `bun run check` completo antes de concluir. Também `bun run build:static` +
  `bun run preview:static` + e2e contra o build estático (`DEPLOYMENT.md` §7).

## 8. Documentação e versão

- Novo `docs/PRICES.md`: fonte, regras de uso do TCGCSV, tabela de sets, algoritmo, verificações
  feitas, cobertura medida (% de edições com preço, por tipo de set) e limitações.
- Atualizar:
  - `ARCHITECTURE.md`: módulos, regras de dependência com o pacote novo e uma §5.16;
  - `DEPLOYMENT.md`: build estático, variáveis e comportamento em falha;
  - `API-INTEGRATION.md`: link para `PRICES.md`.
- `ROADMAP.md`: nova seção **Fase 17 — Preços (TCGplayer)** com as tarefas, a linha na tabela de
  decisões e o status atual. A wantlist com preço entra no backlog.
- `apps/web/package.json` → `0.5.0`, mais a entrada no `CHANGELOG.md`.

## 9. Ordem de implementação

Cada passo termina com `bun run check` passando.

1. Verificações da §4.3, fixtures reais e `docs/PRICES.md` (rascunho com o que foi conferido).
2. `core/prices` (tipos, tabela, match, deck-price, currency) com testes.
3. `prices-api` (TCGCSV + Frankfurter) e a opção `headers` no `HttpClient`.
4. `build-static-prices.ts` + `vercel.json` + teste. Rode o build e **revise o relatório de
   casamento**: anote a cobertura em `PRICES.md` e corrija a tabela.
5. `PriceService` e rotas no servidor (dev).
6. Web: carga e cache dos preços, `PriceBlock` no detalhe e tooltip.
7. `PricePanel` no editor e no deck compartilhado.
8. Moeda local (preferência, seletor, conversão).
9. e2e, documentação, ROADMAP, versão e CHANGELOG.

## 10. Limitações a declarar ao usuário no fim

- Preço de 1 dia atrás (TCGCSV atualiza 1x/dia; o site, no deploy diário).
- 1ª edição e unlimited compartilham o preço na maioria dos sets.
- Sem condição, idioma ou histórico.
- Parte das edições fica sem preço. A cobertura medida vai em `PRICES.md`; uma referência externa
  encontrou ~85–88%.
- O TCGCSV é um projeto comunitário: se sair do ar, o site usa o último snapshot por até 7 dias e
  depois mostra "indisponível".
