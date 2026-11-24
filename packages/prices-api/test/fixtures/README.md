# Fixtures de teste (preços)

Somente **respostas reais**, com origem e data registradas. Nenhum valor foi inventado.

| Arquivo | Origem | Redução aplicada |
| --- | --- | --- |
| `tcgcsv-sample.json` | `GET https://tcgcsv.com/tcgplayer/74/{groupId}/products` e `…/prices`, capturados em **2026-11-23** (`last-updated.txt`: `2026-11-23T20:05:58+0000`), User-Agent `Archivist/0.4.6`. Indexado por `groupId`, cada um com `products` e `prices` no envelope original (`success`, `errors`, `results`; `totalItems` só em `products`). | Em cada grupo, `results` reduzido aos produtos cujo `extendedData.Number` é o número de alguma edição das 20 cartas de `packages/core/test/fixtures/price-cards.json` nos sets mapeados para o grupo (mantém as colisões de número, as variantes `(Curio Foil)`, `(CPR)`, `(ALC1E)`, `(1st Edition)` e as outras cartas com o mesmo número). `prices.results` reduzido às linhas desses produtos. Objetos sem nenhuma alteração. Inclui o grupo 23132 (KSP) completo, usado como "set novo" nos testes de inferência. 23 grupos, 95 produtos. |
| `frankfurter-v2.sample.json` | `GET https://api.frankfurter.dev/v2/rates?base=USD`, capturado em **2026-11-23** (a resposta completa tinha 200 cotações, com datas `2026-11-20`, `2026-11-23` e `2026-11-24`). | Só as cotações de `AAVE`, `ADA` (cripto), `AED` (data diferente), `ARS`, `BRL`, `CLP`, `EUR`, `JPY`, `MXN` e `PHP`, sem alteração. |

`packages/core/test/fixtures/price-cards.json` traz as cartas do GA correspondentes (ver o README
de lá). Para atualizar, gere de novo a partir de respostas reais e registre a data e a redução.
