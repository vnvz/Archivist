# Preços do TCGplayer (Fase 17)

> Estado (2026-11-23): **implementado na versão 0.5.0**. Especificação original em
> [`PRICES-SPEC.md`](PRICES-SPEC.md); este documento descreve o que foi construído e verificado.

O detalhe da carta mostra o preço da **edição exibida**; o editor de deck e o deck compartilhado
mostram o **preço do deck**; o editor da wantlist mostra o **preço da wantlist** (0.5.3). Os valores vêm do TCGplayer em USD e podem ser convertidos para a
moeda local. Preço é informação acessória: nenhuma falha de preço derruba o build, o catálogo ou o
app. Fora do escopo: preço nas exportações (imagem e texto, de deck e de wantlist) e na lista de
decks; histórico; condição e idioma (o TCGCSV não tem).

## 1. Fontes

| Fonte | Uso | Observações |
| --- | --- | --- |
| **TCGCSV** (`https://tcgcsv.com`) | Produtos e preços do TCGplayer, categoria **74** (Grand Archive) | Espelho diário e gratuito da API do TCGplayer, que não concede chaves novas. Projeto comunitário |
| **Frankfurter** (`https://api.frankfurter.dev`) | Câmbio a partir de USD | Sem chave; taxas diárias de bancos centrais |

**Regras de uso do TCGCSV** (tcgcsv.com/docs), seguidas por `packages/prices-api`:

- User-Agent próprio `Archivist/<versão do site>` (genérico pode ser bloqueado);
- 100 ms entre requisições (o cliente espera antes de cada requisição, menos a primeira);
- uma busca por dia (build diário da Vercel; no servidor, só se o `last-updated.txt` mudou);
- nunca a partir do navegador: o CORS do TCGCSV bloqueia e a CSP do app também. O build/servidor
  busca e serve os preços pela própria origem (`/api/prices`), como o catálogo.

Cada sincronização faz **~115 requisições**: `last-updated.txt`, `/groups` e `products` + `prices`
de todos os grupos listados (57 em 2026-11-24; os fora da tabela servem para inferir sets novos,
§3.1). Em 2026-11-23, só com os 51 grupos da tabela, levou **34 s** no build.

## 2. Verificado com respostas reais (2026-11-23)

Todas as respostas de 57 grupos foram baixadas e analisadas (User-Agent `Archivist/0.4.6`).

| Item | Observado |
| --- | --- |
| `last-updated.txt` | `2026-11-23T20:05:58+0000` (fuso sem ":"; o `Date` do navegador nem sempre aceita, então o app normaliza). O TCGCSV atualizou ~20:00 UTC; o build diário das 06:17 UTC pega os preços do dia |
| Envelope | `{ totalItems, success, errors, results }`; em `prices` **não há** `totalItems` |
| Produto | `productId`, `name`, `groupId`, `url`, `extendedData[]` (`Number`, `Rarity`…). Selados não têm `extendedData` |
| `url` | Sempre `https://www.tcgplayer.com/product/{productId}/…` (todos os produtos dos 57 grupos). Guardamos só o `productId`; o link curto abre a página do produto |
| Preço | `{ productId, lowPrice, midPrice, highPrice, marketPrice \| null, directLowPrice \| null, subTypeName }` em USD; `subTypeName` ∈ {`Normal`, `Foil`} |
| `Number` | Com zeros à esquerda na maioria (`001`), sem eles em alguns grupos (DTRSD, MRC Alter: `1`), com letra quando o GA também tem (`048A`). Nunca com prefixo do set. A comparação ignora zeros à esquerda |
| Raridade | Rótulos iguais aos de `options.rarity`, exceto `Promotional Rare` → `Promo` e `Collector Promo Rare` → `Collector Promo`. Em DOA Prelude, demos e alguns Re:Collection a raridade do TCGplayer diverge do GA no mesmo produto (ex.: Anger the Skies, DOAp #101: Uncommon no GA, Rare no TCGplayer) |
| Nomes | Sufixos entre parênteses: `(CSR)`, `(CPR)`, `(CUR)` (raridade), `(Curio Foil)` e `(Interference Curio Foil)` (387 produtos, variantes de acabamento sem edição no GA), `(ALC1E)` e `(1st Edition)` (1ª edição), `(048A)` (número), qualificatórios e `(Assassin/Cleric)` (Nameless Champion). Dupla-face: `Frente // Verso` |
| 1ª edição | No mesmo grupo da unlimited. As edições ` 1st` do GA são quase todas raridades de colecionador (CSR/CUR) que só existem na 1ª edição, com produto próprio. Só ALC 1st (`(ALC1E)`) e Windstrike Soldier (`(1st Edition)`) têm produto marcado. **Nenhuma** edição ficou com preço compartilhado entre 1ª e unlimited |
| Sem preço | PP1 (64 produtos) e SquareLive (19) não têm nenhuma linha de preço; várias promos também |
| Re:Collection Lite (24296, 24297) | O GA não tem set "Lite": as cartas são as mesmas de `ReC-SLM`/`ReC-SHD` (mesmos números e nomes). Incluir os grupos Lite deixaria todas ambíguas, então ficam fora da tabela |
| Radiant Origins: Pantheon (24594) | Abreviação `RDOPD` no TCGplayer; reúne os sets `RDOP` (50 edições) e `RDOPD` (258) do GA: 307 de 308 casam |
| GenSeCha (GSC, 23126) | O TCGplayer numera 118/119; o GA, 001–007: nenhuma casa (mantido no mapa para o relatório) |
| Frankfurter v2 | `/v2/rates?base=USD`: array de 200 `{ date, base, quote, rate }`, com cripto (`ADA`, `BTC`…), metais (`XAU`, `XAG`…) e datas que variam por moeda (`2026-11-20`, `-23`, `-24`). Guardamos 155 moedas: as reconhecidas por `Intl.supportedValuesOf('currency')`, sem metais/SDR, cada uma com a sua data. A v1 só tem 29 moedas (sem ARS, CLP, COP) |
| Tamanho | `prices/snapshot.json`: **425 KB** cru, **99 KB** gzip (4.864 edições com produto, 168 não encontradas, 155 moedas) |

Fixtures reais: `packages/prices-api/test/fixtures/` (ver o README de lá).

## 3. Tabela de sets

`packages/core/src/prices/set-map.ts` (`GA_SET_TO_TCGPLAYER_GROUPS`), indexada pelo
`set.prefix` do GA. Array vazio = confirmado que não existe no TCGplayer (`FTCA`, `RDOA`,
`PTMLGS`); prefixo ausente = set novo do GA, avisado no relatório. Grupos do TCGCSV que nenhum
prefixo usa também vão para o relatório: em 2026-11-23, os dois Re:Collection Lite e quatro sets
ainda não lançados no GA (24904 .asphodel/cantabile, 24905, 24906, 24907).

**2026-12-05:** com os sets novos no catálogo, mapeados pelo nome e pelos produtos de cada grupo:
`CBL` e `CBL 1st` → 24904 (`CBL1E`); `CBLP`, `PD-SKY` e `PD-HMO` → 24907 (`CBLPD`, que lista
"Pantheon Deck: Casella, Sky's Cantarice" e "Pantheon Deck: Dante, Hemomancer", como em RDOPD);
`ReC-SKY` → 24905 (`ReC: SKL`); `ReC-MST` → 24906 (`ReC: MSD`). Sem grupo: `CBLEVP` e `CBLOS`.
Os quatro grupos só têm produtos selados até o lançamento (2026-12-11), então as edições caem em
"número" no relatório. **Pendente:** depois do lançamento, conferir no relatório quantas casam.

### 3.1 Sets novos: inferência automática (0.5.1, 2026-11-24)

Um set do GA ausente da tabela é mapeado sozinho no build (`core/prices/infer.ts`), com o mesmo
critério do casamento (número de colecionador e nome):

- **`XYZ 1st`** com o set base `XYZ` mapeado (na tabela ou inferido): os mesmos grupos, se pelo
  menos metade das edições casar neles;
- **outro prefixo:** um grupo que nenhum set da tabela usa, em que pelo menos metade das edições
  (e no mínimo 3) casa, e que seja o **único** nessa condição.

Grupos já usados nunca são adotados, e na dúvida nada é inferido: o set fica sem preço, como
antes. A tabela sempre manda sobre a inferência.

**Simulação com os dados reais (2026-11-24):** tirando cada linha da tabela e inferindo de novo,
nenhum grupo errado. Uma versão que aceitava grupos já usados errava GSC (cairia no grupo das
promos, onde as mesmas cartas têm os mesmos números em outra impressão), por isso a regra só
aceita grupos livres. Continuam precisando de linha manual: promos anuais (`P27`, no grupo único
das promos), sets espalhados em vários grupos (como os Event Packs) e sets que dividem grupo com
outro (como RDOP/RDOPD).

**Quando acontece:** o build diário avisa no log, com a linha pronta:
`[prices] AVISO: set novo inferido, confirme e copie para set-map.ts: 'CBL': [24904] (…)`. O
preço já vai ao ar nesse build; copiar a linha para a tabela torna o mapeamento definitivo (e
protege contra um grupo novo do TCGplayer que viesse a deixar a inferência ambígua). O relatório
do servidor (`prices-report.json`) traz o mesmo em `inferredSets`.

**Próximo lançamento** (grupos já no TCGplayer em 2026-11-24, publicação em 2026-12-11):
24904 .asphodel/cantabile, 24907 .asphodel/cantabile Pantheon, 24905 e 24906 (Re:Collection de
Casella e Beatrice). Hoje só têm produtos selados; quando o GA publicar as cartas e o TCGplayer
listar os avulsos, os sets são inferidos no build diário seguinte, sem deploy manual.

Set novo sem inferência: o relatório (`[prices] AVISO: sets do GA sem mapa…`) mostra o prefixo;
acrescente a linha na tabela e confira a cobertura.

## 4. Casamento edição → produto

Função pura `matchEditions` (`packages/core/src/prices/match.ts`). Para cada edição:

1. Grupos pela tabela (ou pela inferência, §3.1). Ausente: `unmapped-set`; vazio:
   `no-tcgplayer-set`.
2. Produtos com o mesmo número (sem zeros à esquerda, maiúsculas). Nenhum: `no-number-match`.
3. Mesmo nome: sem acentos, minúsculas, sem trechos entre parênteses; em dupla-face vale a frente
   (`Coiled Fatestone // Serpentine Judicator`). Nenhum: `name-mismatch` — **nunca** o preço de
   outra carta.
4. Raridade, quando há mais de um candidato **ou** quando o próprio GA tem outra edição da carta no
   mesmo set e número (PR e CPR de uma promo). Sufixos `(CPR)`/`(CSR)`/`(CUR)` valem como
   raridade. Assim uma CPR sem produto próprio não herda o preço da PR (fica `ambiguous`), e uma
   edição única com rótulo de raridade divergente (Prelude) continua casando.
5. Empate: numa edição ` 1st`, o produto marcado `(… 1E)`/`(1st Edition)`; nas outras, o não
   marcado.
6. Empate: o produto sem variante no nome (`Curio Foil`, `Extended Art`, qualificatórios…), que é
   a impressão comum.
7. Um candidato: casou (`matched`, ou `no-price` se o produto não tem linha de preço). Senão
   `ambiguous` (tratado como não encontrado).

`note: 'shared-printing'` é marcado quando o mesmo produto atende uma edição ` 1st` e outra
edição; a interface então avisa que "1ª edição e unlimited têm o mesmo preço". Com os dados de
2026-11-23 isso não acontece em nenhuma edição (ver §2), mas a regra continua valendo.

**Diferenças em relação à especificação** (todas para ficar mais exato, decididas a partir das
respostas reais): passos 4 (raridade também com edições irmãs; rótulos de promo; sufixos como
raridade), 5, 6 e a frente da dupla-face; `RDOPD` mapeado para 24594; Lite fora; a nota de
impressão compartilhada só quando o produto é de fato compartilhado; taxas de câmbio com data por
moeda.

### Cobertura medida (catálogo `8cdc2dac0020330e`, TCGCSV de 2026-11-23)

**4.565 de 5.032 edições com preço (90,7%)**, 299 encontradas sem anúncios, 168 não encontradas
(55 sem set no TCGplayer, 30 por número, 41 por nome, 42 ambíguas).

| Tipo de set | Edições | Com preço | Sem anúncios | Não encontradas |
| --- | --- | --- | --- | --- |
| Sets base e Pantheon | 2.379 | 2.371 (100%) | 5 | 3 |
| Alter | 469 | 464 (99%) | 5 | 0 |
| 1ª edição | 530 | 475 (90%) | 55 | 0 |
| Re:Collection | 217 | 213 (98%) | 2 | 2 |
| Supporter Packs | 134 | 131 (98%) | 3 | 0 |
| Starter / Draft / Demo | 553 | 526 (95%) | 1 | 26 |
| Event Packs | 109 | 89 (82%) | 6 | 14 |
| Promos (P22–P26, KSP, GSC, PRXY, SLC, PP1) | 586 | 296 (51%) | 222 | 68 |
| Sem set no TCGplayer (FTCA, RDOA, PTMLGS) | 55 | 0 | 0 | 55 |

As ambíguas são, quase todas, as 25 Nameless Champion dos Draft Packs (o TCGplayer separa pelas
classes no nome) e 15 CPR de promos sem produto próprio. As por nome são promos cujo número no
TCGplayer é de outra carta.

## 5. Snapshot e preço do deck

`PriceSnapshot` (`core/prices/types.ts`, esquema 2 desde 2026-12-03): `editions` (edição →
`{ productId, productName?, groupId?, normal?, foil?, curio?, note? }`, cada linha `{ market, low }` em USD), `unmatched` (edição → motivo; permite diferenciar
"não encontrada" de "preço não carregado"), `fx` (ou `null`), `source` (`tcgcsvUpdatedAt`,
`catalogVersion`) e `version` (hash do conteúdo). `PriceMeta` + guardas `isPriceSnapshot` /
`isPriceMeta`.

- **Preço principal:** `marketPrice`; se nulo, `lowPrice`, rotulado "menor preço".
- **Detalhe:** um cartão próprio abaixo do menu de edições (0.5.2): cabeçalho com a data, um
  bloco por acabamento (Normal e Foil, preço de mercado em destaque e "a partir de" com o menor
  anúncio; sem mercado, o menor anúncio rotulado), nota de conversão e rodapé com o link para o
  TCGplayer e a moeda.
- **Deck** (`deckPrice`): edição exibida de cada entrada (`editionId` ou a padrão); Normal, ou Foil
  quando não há Normal (contado à parte); soma em **centavos inteiros**. Total = zonas oficiais
  (`LEGALITY_ZONES`: Main, Material, Sideboard, Pantheon); Tokens e Maybeboard aparecem por zona,
  "fora do total". Cópias sem preço são listadas com o motivo (não encontrada, sem anúncios, ainda
  não verificada, fora do catálogo).
- **Wantlist** (`wantlistPrice`, 2026-11-24): a wantlist é uma lista de compras, então mostra o
  preço de referência no editor (painel "Preço da wantlist" e o preço unitário em cada carta),
  nunca na exportação. Versão escolhida: o preço dela (sem trocar por outra edição se ela não
  tiver preço). "Qualquer versão": a edição **mais barata** com preço, mostrada como "a partir de
  R$ 0,59 (HVN #035)"; empate fica com a edição padrão. Mesmo preço unitário e soma em centavos
  do deck.

### 5.1 Curio Foil e valor do binder (2026-12-03, versão 0.15.0)

- **Produto à parte:** no TCGplayer cada Curio Foil é um produto próprio, no mesmo grupo, com o mesmo
  número e nome da impressão comum e um sufixo. Verificado em todos os 57 grupos de GA no TCGCSV
  (2026-12-03, `last-updated` 2026-12-02T20:05:44+0000): só `(Curio Foil)` (250 produtos: PTM, RDO,
  SP4) e `(Interference Curio Foil)` (137: PRD). Nenhum nome tem "Aurora": o Curio Foil Aurora de
  Radiant Origins aparece como `(Curio Foil)`. Os dois sufixos estão numa tabela explícita
  (`CURIO_SUFFIXES`, `core/prices/match.ts`), nunca num "contém Curio".
- **Casamento:** regra separada da escolha do produto comum (a regra 6 continua preferindo o produto
  sem sufixo para Normal/Foil). Para a edição casada, procura no mesmo grupo um produto Curio com o
  mesmo número, nome e raridade; exatamente um vira `curio { productId, productName, row? }`; dois ou
  mais, nenhum (ambíguo, no relatório). Linha de preço: a `Foil` do produto Curio; sem ela, a única
  linha do produto (há um caso real, Bladed Riftseer PTM, rotulado `Normal`). **Nunca** o preço de
  outro produto.
- **Medido (catálogo `26f4beab4145496c`, TCGCSV de 2026-12-03):** 387 Curio ligados a uma edição
  cada (PRD 137, PTM 102, RDO 121, SP4 27), 315 com preço, 0 sem edição. `PriceMatchReport.curio`
  e o log do servidor contam ligados, com preço e os que sobraram.
- **Tamanho:** 415 KB cru / 97 KB gzip (esquema 1) → 455 / 106 com o Curio → 695 / 144 com
  `productName` e `groupId` (campos da Fase 27, na mesma subida de esquema). Fica num arquivo só.
  Caches e snapshots do esquema 1 são descartados e baixados de novo; no build estático, um deploy
  anterior no esquema 1 não serve de reserva (se o TCGCSV falhar nesse build, o site fica sem preços
  até o próximo).
- **Valor do binder** (`binderValue`, `core/prices/binder-price.ts`): por entrada, a edição exata no
  acabamento da entrada (Normal → linha Normal; Foil → linha Foil; Curio Foil → produto Curio), sem
  trocar de acabamento nem de edição; mercado, senão o menor anúncio (contado à parte). A condição
  **não** altera o preço. Cópias sem preço ficam fora do total, com o motivo (fora do catálogo, não
  verificada, não encontrada, sem Curio desta edição, sem anúncios). Sempre à vista no cabeçalho do
  editor e no cartão da lista, com o detalhe num balão; sem nenhuma cópia com preço, "sem preço
  ainda" (nunca um zero).

## 6. Onde roda

- **Build estático (Vercel):** `bun run build:static` roda `build-static-prices.ts` depois do
  catálogo e grava `dist/prices/snapshot.json` e `meta.json`; o `vercel.json` reescreve
  `/api/prices` e `/api/prices/meta`. **Nunca falha o build:** se o TCGCSV falhar, usa o snapshot
  do deploy anterior (`PRICES_FALLBACK_URL`) se tiver menos de 7 dias; sem ele, não grava nada,
  `/api/prices` dá 404 e a interface diz "preços indisponíveis". Câmbio que falha vira `fx: null`.
- **Servidor Elysia:** `PriceService` (disco em `PRICES_SNAPSHOT_PATH`, relatório em
  `prices-report.json` ao lado). Carrega do disco; velho (> `PRICES_REFRESH_HOURS`) só baixa se o
  `last-updated.txt` mudou; catálogo novo refaz o casamento com os produtos já baixados; falha
  mantém o anterior. Rotas `/api/prices/meta` e `/api/prices` (ETag, gzip, 304; 503 antes da
  primeira sincronização ou com `PRICES_ENABLED=false`); `/api/health` inclui o estado.
- **Navegador:** `loadVersioned` (a mesma política do catálogo), com cache num banco IndexedDB
  próprio (`ga-deckbuilder-prices`). Uma tentativa ao abrir o app, sem novas tentativas
  automáticas; sem servidor usa o cache; sem os dois, "indisponível".

## 7. Moeda local

Sem geolocalização nem consulta de IP. Padrão: região do primeiro idioma do navegador com região
(`pt-BR` → BRL; sem região ou desconhecida → USD), por um mapa região → moeda em
`core/prices/currency.ts`. A escolha fica em `localStorage` (`ga-deckbuilder:currency`). O
seletor (no rodapé do cartão de preço e do painel do deck) lista USD e as moedas com cotação.
Valores convertidos ganham uma nota única ("Convertido de dólar pela cotação de 23/11/2026."), em
vez de marcar cada valor. Moeda sem cotação: mostra em dólar e avisa.

**Textos para o usuário:** nenhum nome de serviço ou detalhe técnico (TCGCSV, Frankfurter, API)
aparece na interface; só o TCGplayer, que é a loja de referência e o destino do link. As fontes
ficam nesta documentação e nos Termos de uso.

## 8. Limitações

- Preço de até um dia antes (o TCGCSV atualiza uma vez por dia; o site, no deploy diário).
- Sem condição, idioma ou histórico de preço.
- ~9% das edições ficam sem preço (§4): metade das promos, sets que o TCGplayer não vende
  separados e casos ambíguos. Quando não há certeza, o app mostra "não encontrada" em vez de um
  preço possivelmente errado.
- O total do deck usa o acabamento Normal: o deck não registra se a cópia é Foil.
- O TCGCSV é um projeto comunitário: se sair do ar, o site usa o último snapshot por até 7 dias e
  depois mostra "indisponível".
- Valores convertidos são aproximados (cotação diária de banco central, sem taxas de cartão).
