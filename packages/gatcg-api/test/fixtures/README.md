# Fixtures de teste

Todos os dados aqui vêm de **respostas reais** da API oficial (`https://api.gatcg.com`),
capturadas em **2026-11-13**. Nenhum valor foi inventado. Para manter os arquivos pequenos,
alguns foram **reduzidos**:

| Arquivo | Origem | Redução aplicada |
| --- | --- | --- |
| `api/cards.sample.json` | `GET /cards/{slug}` para `spirit-of-fire`, `slime-eruption`, `fabled-azurite-fatestone`, `lost-in-thought` | Lista `editions` limitada às primeiras edições; campos de edição não consumidos (`circulations`, `thema_*`, `graphics`, timestamps) e `effect_html` removidos; texto de efeito de `lost-in-thought` encurtado (parágrafo de lembrete omitido). |
| `api/decklist-rulesets.json` | `GET /omnidex/decklist-validator?format=STANDARD\|DRAFT\|PANTHEON` | Nenhuma (respostas completas, agrupadas por formato). |

Ao atualizar, registre a data da captura e a redução aplicada nesta tabela. Fixtures servem
para testar o mapeamento e o tratamento de dados — não são fonte de verdade sobre cartas.
