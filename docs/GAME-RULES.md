# Regras de construção de decks — fontes e achados

> Estado: **pesquisa** (nenhuma regra implementada ainda; implementação na Fase 4).
> Não implemente nada que não esteja confirmado aqui com fonte.

## 1. Fontes oficiais

| Fonte | URL | Versão/data consultada |
| --- | --- | --- |
| Comprehensive Rules | https://rules.gatcg.com/ | changelog mais recente: 16/10/2026 |
| Tournament Rules & Guidelines (TRG) | https://trg.gatcg.com/ | changelog mais recente: 16/10/2026 |
| Ruleset do validador oficial (Omnidex) | `GET https://api.gatcg.com/omnidex/decklist-validator?format=` | capturado em 13/11/2026 |
| Legalidade por carta | campo `legality` de `/cards/search` | capturado em 13/11/2026 |
| PDF de regras de torneio (Project) | `grand_archive_tournament_rules.pdf` | sem texto extraível (digitalizado) |

**Prioridade:** o ruleset do validador oficial é a referência executável. Os textos de regras
explicam a intenção e servem para mensagens ao usuário.

## 2. Regras confirmadas por formato

### Standard (constructed)
- Main deck: **mínimo 60**, sem máximo (TRG: o jogador precisa conseguir embaralhar sozinho);
  **até 4 cópias** por nome.
- Material deck: **até 12**, **1 cópia** por nome; deve conter **ao menos 1 Champion Spirit de
  nível 0** (confirmado pelo ruleset e pelo usuário).
- Sideboard: até **15 cartas** e **15 pontos**: cartas de main valem 1, Champion/Regalia valem 3.
- Ruleset: main aceita custo de **reserva** e bloqueia `CHAMPION`, `MASTERY`, `REGALIA`, `TOKEN`,
  `UNLOCKABLE`; material aceita `CHAMPION`/`REGALIA` com custo de **memória**.

### Draft
- Main: **mínimo 30**. Material: **até 10**, ao menos 1 Champion Spirit de nível 0.
- Sideboard: todo o pool (ruleset: `points >= 0`).

### Pantheon
- Main: **mínimo 60**, **1 cópia** de cada. Material: 12, com Champion Spirit de nível 0.
- Zona **Pantheon**: exatamente 2 cartas — 1 `LESSER BOON` e 1 `GREATER BOON`.
- Sem sideboard. Ruleset tem `countBonus` (ex.: "Greater Boon of Proxia" +3 no material).

### Banimentos
- `legality.{FORMATO}.limit = 0` ⇒ banida no formato (TRG: banida em qualquer parte da lista,
  incluindo sideboard). Ex.: "Fabled Azurite Fatestone" e "Lost in Thought" (Standard).
- O TRG não define categoria "restrita"; a API não diferencia na prática.
- Banimentos históricos: o `POST` do validador aceita `date` ("legalidade B&R histórica").

## 3. Comportamentos verificados no validador oficial (13/11/2026)

| Caso | Resultado |
| --- | --- |
| 4 no main + 1 no sideboard (mesma carta) | `QUANTITY_LIMIT 5/4` → **limite soma main + sideboard** |
| 1 Champion no material + 1 no sideboard | `QUANTITY_LIMIT 2/1` → **limite soma material + sideboard** |
| Champion no main | `INCORRECT_DECK` |
| 4 Champions no sideboard + 4 cartas de main | `POINTS_LIMIT 16/15` |
| Carta com `limit: 0` | `LEGALITY_LIMIT 1/0` |
| Material só com "Nameless Champion" (nível 1, não Spirit) | `EXPECT_MISSING` |

## 4. Dúvidas e lacunas registradas

1. ~~Champion nível 0 × Spirit nível 0~~ — **resolvido (2026-11-13):** o usuário confirmou que a
   regra exige um **Champion Spirit de nível 0** no Material Deck, como no ruleset oficial
   (`expect: classes ["SPIRIT"], level 0, types ["CHAMPION"], count >= 1`).
2. **Restrição elemental** (cartas do main exigirem elementos do Champion): **não encontrada**
   como regra de construção. As regras falam em habilitar elementos durante o jogo.
   *Não validar* até haver fonte.
3. **`expect: effectIncludes "Divine Relic" count <= 1`:** no máximo 1 carta com "Divine Relic"
   no material. Semântica exata a confirmar na Fase 4.
4. ~~**`whitelist.costType`**~~ — **adotado (2026-11-13):** uma regra de `whitelist`/`blacklist`
   combina `types` (a carta tem todos os tipos) e `costType` (tipo de custo da carta). Logo, o Main
   aceita cartas de custo de **reserva** exceto CHAMPION/MASTERY/REGALIA/TOKEN/UNLOCKABLE, e o
   Material aceita CHAMPION/REGALIA de custo de **memória**. Evidências: (a) aplicada ao catálogo
   completo (2.535 cartas), a regra separa as cartas sem sobreposição — 1.977 só no Main, 511 só no
   Material (283 Regalia Item, 133 Champions, 93 Regalia Weapon…), 0 em ambos e 47 em nenhum
   (tokens, Masteries, Status); (b) o usuário confirmou que Champions, Spirits e cartas de custo de
   memória são exclusivas do Material Deck. Usada para direcionar cartas ao adicionar e restringir
   movimentações (`core/rules/zone-eligibility.ts`); chaves desconhecidas ⇒ "indeterminado", nunca
   palpite.
5. Formatos "Team Standard" e "3v3" mencionados no TRG não foram analisados.
