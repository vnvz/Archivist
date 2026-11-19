# Fixtures de teste do núcleo

Somente dados reais, com origem e data registradas.

| Arquivo | Origem |
| --- | --- |
| `catalog-cards.json` | Gerado a partir de `packages/gatcg-api/test/fixtures/cards.sample.json` (respostas reais da API, 2026-11-13) pelo mapper `parseCard`. Mesmas reduções da fixture de origem (poucas edições por carta). |
| `options.sample.json` | `GET /option/search` (2026-11-13). Grupos `class`, `element`, `gameFormat`, `rarity` e `type` completos. Grupo `set` reduzido a 4 dos 64 sets: `DTR Alter` e `PRD` copiados da resposta; `ALC` e `MRC` montados com o nome e o prefixo que as próprias cartas reais trazem em `set` (o formato do item é igual ao da resposta). |
| `zone-cards.json` | 4 cartas do snapshot do catálogo (versão `2e57d5cd254b5273`, sincronizado da API oficial em 2026-11-13), já no formato do mapper: Atmos Shield (TOKEN, ALLY), Divine Comedy (MASTERY, sem custo), Lesser Boon of Agni e Greater Boon of Astraeus. Reduzidas à primeira edição, sem rulings. Usadas nos testes de elegibilidade de zona. |
| `import-catalog.json` | 55 cartas do snapshot do catálogo (versão `2e57d5cd254b5273`, API oficial, 2026-11-13), no formato do mapper: todas as cartas da decklist `omnidex/silvie-slime.standard.txt`, as 18 "Nameless Champion" (nome ambíguo), Atmos Shield e Lesser Boon of Agni. Reduzidas à primeira edição, sem rulings. Usadas nos testes do importador. |
| `validation-oracle.json` | 26 decklists de teste (texto do Omnidex) montadas a partir da decklist `omnidex/silvie-slime.standard.txt` e de cartas reais do snapshot `2e57d5cd254b5273`, cada uma enviada ao `POST https://api.gatcg.com/omnidex/decklist-validator` em 2026-11-13 com `{ raw, format }`. Guarda o texto, o formato e a resposta oficial (`valid` e `errors`) sem alterações. Usada como oráculo em `validate-deck.test.ts`: o app precisa chegar ao mesmo resultado. Para acrescentar casos, envie a nova lista ao endpoint e registre a resposta e a data. |
| `validation-cards.json` | 110 cartas do snapshot `2e57d5cd254b5273` (API oficial, 2026-11-13), no formato do mapper: todas as cartas citadas em `validation-oracle.json` (todas as cartas com cada nome). Reduzidas à primeira edição, sem rulings. |
| `stats-cards.json` | Slime Eruption do snapshot `2e57d5cd254b5273` (API oficial, 2026-11-13), no formato do mapper, **com as duas edições** (`ReC-SLM`, raridade 2, e `P24`, raridade 6), sem rulings. Usada para testar a raridade pela edição escolhida em `deck-stats.test.ts`. |
| `wantlist-set-cards.json` | 6 cartas do snapshot do catálogo (versão `8cdc2dac0020330e`, sincronizado da API oficial em 2026-11-18), no formato do mapper, **com todas as edições**, sem rulings: Horn of Beastcalling (DOA Alter, DOA 1st e RDOA), Allen, Beast Beckoner (2 edições em DOA Alter, uma padrão), Dissuading Halt (P25 `041` e `018`, padrão fora de P25), Break Apart (RDOPD `048B`/`048A`/`048C`), Academy Guide (2 edições `120` em P24) e Another Beginning (`defaultEditionId` nulo na API). Usadas nos testes do filtro de coleção da wantlist (`domain/wantlist-sets.test.ts`). |
| `omnidex/silvie-slime.standard.txt` | Decklist de teste fornecida pelo usuário em 2026-11-13, no formato de texto do Omnidex. Mantida sem alterações. No `POST /omnidex/decklist-validator` (`format: STANDARD`, 2026-11-13): `valid: false` com um único erro, `CARD_NOT_FOUND` para "Reduce to Ashes" (sideboard, linha 40). Todas as outras 35 cartas existem no catálogo. Main = 60, Material = 12 (inclui Spirit of Fire, nível 0). O usuário confirmou que o texto nesse formato é aceito pela importação do Omnidex. |

Use os arquivos de `omnidex/` nos testes de importação/exportação (Fase 5). Eles cobrem nomes
com vírgula e apóstrofo, as três seções oficiais e uma carta inexistente (para testar o
tratamento de cartas não reconhecidas). Ao adicionar exemplos, registre origem, data e o
resultado do validador oficial.
