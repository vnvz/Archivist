# Fixtures de teste

Todos os dados aqui vêm de **respostas reais** da API oficial (`https://api.gatcg.com`),
capturadas em **2026-11-13**. Nenhum valor foi inventado. Para manter os arquivos pequenos,
alguns foram **reduzidos**:

| Arquivo | Origem | Redução aplicada |
| --- | --- | --- |
| `cards.sample.json` | `GET /cards/{slug}` para `spirit-of-fire`, `slime-eruption`, `fabled-azurite-fatestone`, `lost-in-thought` | Lista `editions` limitada às primeiras edições; campos de edição não consumidos (`circulations`, `thema_*`, `graphics`, timestamps) e `effect_html` removidos; texto de efeito de `lost-in-thought` encurtado (parágrafo de lembrete omitido). |
| `decklist-rulesets.json` | `GET /omnidex/decklist-validator?format=STANDARD\|DRAFT\|PANTHEON` | Nenhuma (respostas completas, agrupadas por formato). |
| `cards-2026-12.sample.json` | `GET /cards/{slug}` para `chromatic` (custo `aria`) e `dielectric-prelate` (`legality.DRAFT: null`), capturadas em **2026-12-05** | As mesmas de `cards.sample.json`: só os campos de topo que ela tem, primeira edição, campos de edição não consumidos removidos. |
| `decklist-rulesets-2026-12.json` | Mesmo endpoint de `decklist-rulesets.json`, capturado em **2026-12-05** (já com a zona `song`) | Nenhuma. |

Ao atualizar, registre a data da captura e a redução aplicada nesta tabela. Fixtures servem
para testar o mapeamento e o tratamento de dados — não são fonte de verdade sobre cartas.
