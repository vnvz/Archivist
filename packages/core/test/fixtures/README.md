# Fixtures de teste do núcleo

Somente dados reais, com origem e data registradas.

| Arquivo | Origem |
| --- | --- |
| `catalog-cards.json` | Gerado a partir de `packages/gatcg-api/test/fixtures/cards.sample.json` (respostas reais da API, 2026-11-13) pelo mapper `parseCard`. Mesmas reduções da fixture de origem (poucas edições por carta). |
| `options.sample.json` | `GET /option/search` (2026-11-13). Grupos `class`, `element`, `gameFormat`, `rarity` e `type` completos. Grupo `set` reduzido a 4 dos 64 sets: `DTR Alter` e `PRD` copiados da resposta; `ALC` e `MRC` montados com o nome e o prefixo que as próprias cartas reais trazem em `set` (o formato do item é igual ao da resposta). |
| `zone-cards.json` | 4 cartas do snapshot do catálogo (versão `2e57d5cd254b5273`, sincronizado da API oficial em 2026-11-13), já no formato do mapper: Atmos Shield (TOKEN, ALLY), Divine Comedy (MASTERY, sem custo), Lesser Boon of Agni e Greater Boon of Astraeus. Reduzidas à primeira edição, sem rulings. Usadas nos testes de elegibilidade de zona. |
| `import-catalog.json` | 55 cartas do snapshot do catálogo (versão `2e57d5cd254b5273`, API oficial, 2026-11-13), no formato do mapper: todas as cartas da decklist `omnidex/silvie-slime.standard.txt`, as 18 "Nameless Champion" (nome ambíguo), Atmos Shield e Lesser Boon of Agni. Reduzidas à primeira edição, sem rulings. Usadas nos testes do importador. |
| `omnidex/silvie-slime.standard.txt` | Decklist de teste fornecida pelo usuário em 2026-11-13, no formato de texto do Omnidex. Mantida sem alterações. No `POST /omnidex/decklist-validator` (`format: STANDARD`, 2026-11-13): `valid: false` com um único erro, `CARD_NOT_FOUND` para "Reduce to Ashes" (sideboard, linha 40). Todas as outras 35 cartas existem no catálogo. Main = 60, Material = 12 (inclui Spirit of Fire, nível 0). O usuário confirmou que o texto nesse formato é aceito pela importação do Omnidex. |

Use os arquivos de `omnidex/` nos testes de importação/exportação (Fase 5). Eles cobrem nomes
com vírgula e apóstrofo, as três seções oficiais e uma carta inexistente (para testar o
tratamento de cartas não reconhecidas). Ao adicionar exemplos, registre origem, data e o
resultado do validador oficial.
