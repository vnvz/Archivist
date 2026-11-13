# Validação de decks — design

> Estado: **design** (implementação na Fase 4). Regras e fontes: `GAME-RULES.md`.

## 1. Princípio
O motor de validação **interpreta o ruleset oficial em JSON** (`GET /omnidex/decklist-validator?format=`)
em vez de codificar regras à mão. Isso mantém o app alinhado ao Omnidex quando as regras mudarem.

## 2. Estrutura observada do ruleset

```jsonc
{
  "decks": {
    "<zona>": {
      "count":    { "<=": 12 },           // total de cartas da zona (>=, <=, =)
      "quantity": { "<=": 4 },            // cópias por nome
      "whitelist": [ { "types": ["CHAMPION"], "costType": "MEMORY" } ],
      "blacklist": [ { "types": ["TOKEN"] } ],
      "expect":   [ { "classes": ["SPIRIT"], "level": 0, "types": ["CHAMPION"], "count": { ">=": 1 } } ],
      "sideboardPoints": 3,               // custo em pontos ao ir para o sideboard
      "countBonus": [ { "amount": 3, "card": "Greater Boon of Proxia", "deck": "pantheon" } ],
      "points": { "<=": 15 }              // (sideboard) total de pontos
    }
  },
  "metadata": { "format": "STANDARD", "decks": { "<zona>": { "name": "Main Deck" } } }
}
```

Fixtures completas: `packages/gatcg-api/test/fixtures/decklist-rulesets.json`.

## 3. Design planejado (`packages/core/src/validation`)

- Entrada: `Deck`, ruleset do formato, `CardLookup` e data do ruleset.
- Saída: `ValidationReport { status: 'valid' | 'invalid' | 'incomplete', issues[] }`, onde cada
  issue tem `severity` (`error` | `warning` | `info`), código, zona, cartas envolvidas e mensagem.
- **Maybeboard e Tokens nunca são avaliados** (zonas do app, fora do ruleset). Zonas fora do ruleset do formato (ex.: `pantheon` em
  Standard) com cartas ⇒ erro claro.
- **Chave desconhecida no ruleset** ou carta ausente do catálogo ⇒ `incomplete`, nunca `valid`.
- Limites de cópias somam main + sideboard e material + sideboard (comportamento verificado).
- Códigos de erro alinhados aos do validador oficial quando possível (`DECK_LIMIT`,
  `QUANTITY_LIMIT`, `POINTS_LIMIT`, `LEGALITY_LIMIT`, `INCORRECT_DECK`, `EXPECT_MISSING`).

## 4. Verificação cruzada opcional
`POST /omnidex/decklist-validator` com `{ raw, format }` devolve `{ valid, errors[] }`. Pode servir
como verificação online ("validar no servidor oficial") e como oráculo em testes manuais.
Não usar automaticamente a cada edição (sem limites de taxa documentados).
