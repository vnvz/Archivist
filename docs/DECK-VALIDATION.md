# Validação de decks

> Estado: **implementada** (Fase 4, 2026-11-13) em `packages/core/src/rules/validate-deck.ts`.
> Regras e fontes: `GAME-RULES.md`.

## 1. Princípio
O motor **interpreta o ruleset oficial em JSON** (`GET /omnidex/decklist-validator?format=`, incluído
no snapshot do catálogo) em vez de codificar regras à mão. Assim o app acompanha o Omnidex quando
as regras mudarem. A semântica de cada chave foi **conferida contra o validador oficial**
(`POST /omnidex/decklist-validator`): 26 decklists reais com as respostas oficiais estão em
`packages/core/test/fixtures/validation-oracle.json`, e o teste `validate-deck.test.ts` exige que o
app chegue ao mesmo resultado (válido/inválido e os mesmos erros) em todas.

## 2. Estrutura do ruleset

```jsonc
{
  "decks": {
    "<zona>": {
      "count":    { "<=": 12 },           // total de cartas da zona (>=, <=, =)
      "quantity": { "<=": 4 },            // cópias por nome
      "whitelist": [ { "types": ["CHAMPION"], "costType": "MEMORY" } ],
      "blacklist": [ { "types": ["TOKEN"] } ],
      "expect":   [ { "classes": ["SPIRIT"], "level": 0, "types": ["CHAMPION"], "count": { ">=": 1 } } ],
      "sideboardPoints": 3,               // pontos de cada cópia desta zona no sideboard
      "countBonus": [ { "amount": 3, "card": "Greater Boon of Proxia", "deck": "pantheon" } ],
      "points": { "<=": 15 }              // (sideboard) total de pontos
    }
  },
  "metadata": { "format": "STANDARD", "decks": { "<zona>": { "name": "Main Deck" } } }
}
```

Fixtures completas: `packages/gatcg-api/test/fixtures/decklist-rulesets.json`.

## 3. Interpretação implementada (conferida no validador oficial)

| Chave | Regra aplicada | Código |
| --- | --- | --- |
| `count` | Total de cópias da zona. Zona vazia conta 0 (o oficial diz `MISSING_DECK` quando a seção falta no texto; no app a zona sempre existe) | `DECK_LIMIT` |
| `countBonus` | Se a zona `deck` contém a carta `card` (por nome), o limite superior de `count` aumenta `amount` (Greater Boon of Proxia: Material até 15) | `DECK_LIMIT` |
| `whitelist`/`blacklist` | Carta permitida na zona (ver `GAME-RULES.md` §4.4). No sideboard: só cartas aceitas por uma zona com `sideboardPoints` (tokens e Masteries no sideboard são recusados) | `INCORRECT_DECK` |
| `whitelist[].count` | Quantidade de cópias que satisfazem a regra (Pantheon: exatamente 1 Lesser Boon e 1 Greater Boon) | `TYPE_COUNT` (oficial: `QUANTITY_LIMIT` sem carta) |
| `expect` | Quantidade de cópias da zona que satisfazem o filtro: `types` e `classes` (a carta tem todos), `level` (igual), `costType`, `effectIncludes` (texto literal no efeito; "Flawless Spirit of Mordred" conta como Divine Relic). Cartas no sideboard não contam | `EXPECT_MISSING` |
| `quantity` | Cópias **por nome**: as da zona + as do sideboard cuja zona de origem é essa (4 no Main + 1 no Sideboard = 5/4) | `QUANTITY_LIMIT` |
| `sideboardPoints` + `points` | Pontos do sideboard: cada cópia vale os `sideboardPoints` da zona de origem (Main 1, Material 3 no Standard) | `POINTS_LIMIT` |
| Zona fora do ruleset com cartas | Ex.: Sideboard em Pantheon | `UNEXPECTED_DECK` |
| `legality.{formato}.limit` da carta | Cópias somadas em todas as zonas oficiais; `0` = banida (inclusive no sideboard) | `LEGALITY_LIMIT` |

**Zona de origem** de uma carta do sideboard: a primeira zona com `sideboardPoints` (Material, Main,
Pantheon) que a aceita (`sideboardHomeZone`).

## 4. Resultado

`validateDeck(deck, { ruleset, getCard })` → `ValidationReport { status, format, issues[] }`.

- `status`: `valid` (todas as regras avaliadas, nenhum erro), `invalid` (há erro) ou `incomplete`
  (sem erro, mas algo não pôde ser avaliado). Um deck **nunca** é declarado válido com lacunas.
- `issues[]`: `severity` (`error` | `warning` | `info`), `code`, `zone`, `cards` e `message` (texto
  em português que cita a regra e as cartas).
- `incomplete` quando: o ruleset do formato não está disponível (`NO_RULESET`, ex.: catálogo não
  carregado), uma carta do deck não está no catálogo (`CARD_NOT_FOUND`) ou o ruleset tem chave,
  zona, operador ou filtro desconhecidos (`UNKNOWN_RULE`).
- **Tokens e Maybeboard nunca são avaliados**: aparecem só como informação (`EXCLUDED_ZONE`). O
  validador oficial também ignora essas seções.

## 5. Interface
- Editor: painel no topo do deck com o resultado ("Deck válido/inválido para {formato}" ou
  "Validação incompleta"), a lista de problemas (erros primeiro) e a fonte das regras com a data
  da sincronização do catálogo. Recalculado a cada alteração.
- Cartas banidas ou acima do limite de cópias recebem um selo no deck; cartas em zona proibida já
  tinham o selo "zona incorreta".
- Lista de decks: "válido", "inválido (n erros)" ou "validação incompleta" em cada deck.
- Destino "Sideboard" ao adicionar segue a mesma regra: tokens/Masteries são bloqueados com o
  motivo; em Pantheon o destino é bloqueado (o formato não tem sideboard).

## 6. Limitações conhecidas
- O limite de cópias é **por nome**, como no oficial (que recebe nomes). Cartas diferentes com o
  mesmo nome (18× "Nameless Champion") contam juntas.
- `legality.limit` maior que 0 (carta restrita) não existe hoje no catálogo; a regra aplicada (total
  de cópias em todas as zonas) não pôde ser conferida no oficial.
- Banimentos históricos (`date` no `POST` oficial) não são suportados: vale a legalidade atual do
  snapshot.
- O bônus de `countBonus` é aplicado aos limites superiores e a `=`; só existe hoje com `<=`.

## 7. Verificação cruzada no servidor oficial
`POST /omnidex/decklist-validator` com `{ raw, format }` devolve `{ valid, errors[] }`. Usado como
oráculo para gerar a fixture (procedimento no README das fixtures). Não é chamado pelo app a
cada edição (sem limites de taxa documentados).
