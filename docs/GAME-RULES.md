# Regras de construção de decks — fontes e achados

> Estado: **implementado** (2026-11-13): o motor interpreta o ruleset oficial — ver
> `DECK-VALIDATION.md`. Não implemente nada que não esteja confirmado aqui com fonte.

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
  nível 0** (confirmado pelo ruleset e pelo mantenedor).
- Sideboard: até **15 cartas** e **15 pontos**: cartas de main valem 1, Champion/Regalia valem 3.
- Ruleset: main aceita custo de **reserva** e bloqueia `CHAMPION`, `MASTERY`, `REGALIA`, `TOKEN`,
  `UNLOCKABLE`; material aceita `CHAMPION`/`REGALIA` com custo de **memória**.

- **Song Deck** (zona `song`, no ruleset desde a atualização de 2026-12-04, capturado em
  2026-12-05): até **4 cartas**, **1 cópia** de cada, só `UNLOCKABLE` com subtipo `SONG`;
  liberado (`unlock`) pela Casella, Volant Songstress no Material Deck; no sideboard vale
  **3 pontos**. No validador oficial: `# Song Deck` sem a Casella dá `INCORRECT_DECK` (mesmo
  vazio), Song no Main dá `INCORRECT_DECK`, deck sem a seção é válido. Mesmas regras no Draft.
  Songs pagam custo de **aria** (contadores de aria do Champion). No Archivist (2026-12-05): zona
  `song` do deck, que aparece no editor quando a Casella, Volant Songstress (Lv.1) está no Material
  ou quando já tem cartas; "Adicionar ao deck" leva as Songs para ela. Casos em Draft conferidos no
  oficial: `validation-oracle-2026-12.json`.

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
| 2 cartas com "Divine Relic" no Material (inclui Flawless Spirit of Mordred, Champion) | `EXPECT_MISSING`; 1 no Material + 1 no Sideboard é válido |
| Token ou Mastery no Sideboard | `INCORRECT_DECK` |
| 5 cópias só no Sideboard / 4 Champions no Sideboard | `QUANTITY_LIMIT 5/4` e `4/1` (limite da zona de origem) |
| Draft com 30 cópias da mesma carta | válido (Draft não tem `quantity`) |
| Pantheon com Greater Boon of Proxia: Material 15 / 16 | válido / `DECK_LIMIT 16/15` |
| Pantheon com 2 Lesser Boons | `QUANTITY_LIMIT 2/1` e `0/1` na zona Pantheon |
| Pantheon com Sideboard | `UNEXPECTED_DECK` |
| Seções `# Tokens` e `# Maybeboard` (mesmo com carta banida) | ignoradas: válido |

Os 26 casos de 2026-11-13, com o texto enviado e a resposta, estão em
`packages/core/test/fixtures/validation-oracle.json` e são reproduzidos pelos testes.

## 4. Dúvidas e lacunas registradas

1. ~~Champion nível 0 × Spirit nível 0~~ — **resolvido (2026-11-13):** o mantenedor confirmou que a
   regra exige um **Champion Spirit de nível 0** no Material Deck, como no ruleset oficial
   (`expect: classes ["SPIRIT"], level 0, types ["CHAMPION"], count >= 1`).
2. **Restrição elemental** (cartas do main exigirem elementos do Champion): **não encontrada**
   como regra de construção. As regras falam em habilitar elementos durante o jogo.
   *Não validar* até haver fonte.
3. ~~`expect: effectIncludes "Divine Relic"`~~ — **resolvido (2026-11-13, validador oficial):**
   no máximo 1 carta do Material com o texto literal "Divine Relic" no efeito (Flawless Spirit of
   Mordred conta); cartas no sideboard não contam.
4. ~~**`whitelist.costType`**~~ — **adotado (2026-11-13):** uma regra de `whitelist`/`blacklist`
   combina `types` (a carta tem todos os tipos) e `costType` (tipo de custo da carta). Logo, o Main
   aceita cartas de custo de **reserva** exceto CHAMPION/MASTERY/REGALIA/TOKEN/UNLOCKABLE, e o
   Material aceita CHAMPION/REGALIA de custo de **memória**. Evidências: (a) aplicada ao catálogo
   completo (2.535 cartas), a regra separa as cartas sem sobreposição — 1.977 só no Main, 511 só no
   Material (283 Regalia Item, 133 Champions, 93 Regalia Weapon…), 0 em ambos e 47 em nenhum
   (tokens, Masteries, Status); (b) o mantenedor confirmou que Champions, Spirits e cartas de custo de
   memória são exclusivas do Material Deck. Usada para direcionar cartas ao adicionar e restringir
   movimentações (`core/rules/zone-eligibility.ts`); chaves desconhecidas ⇒ "indeterminado", nunca
   palpite. Como os conjuntos são disjuntos, **mover uma carta diretamente entre Main e Material é
   sempre bloqueado** (`checkZoneMove`, pedido do mantenedor em 2026-11-19), mesmo sem ruleset ou com
   a carta fora do catálogo; Sideboard e Maybeboard seguem aceitando cartas de ambos.
5. Formatos "Team Standard" e "3v3" mencionados no TRG não foram analisados.
6. **Condições "[Class Bonus]" e "[Nome Bonus]"** (ex.: "[Class Bonus] Floating Memory",
   "[Merlin Bonus] Floating Memory"): a definição oficial não foi localizada nas fontes acessíveis
   (2026-11-13). Por isso a contagem de Floating Memory da imagem **não** decide se a condição é
   cumprida pelo Champion do deck; mostra quantas cópias são condicionais. Pendente: confirmar a
   regra (ex.: Class Bonus ativo quando o Champion tem uma das classes da carta) antes de usar.

## 5. Início da partida e compras (Mão de exemplo, verificado em 2026-11-24)

Fontes: rules.gatcg.com, lidas em 2026-11-24: General Rules → Starting the Game
(`general-rules-starting-the-game`), Ending the Game (`general-rules-ending-the-game`), Game
Mechanics → Turn Order (`game-mechanics-turn-order`) e Draw Phase (`turn-order-draw-phase`).
Usado pela Mão de exemplo (`core/rules/opening-hand.ts`, `core/stats/draw-odds.ts`).

- **Mão inicial:** "All players will reveal their starting Lv 0 champion from their respective
  material decks and place them onto the field. In turn order, players will resolve the On Enter
  abilities for obtaining their starting hands." (Standard Games, passo 6). O tamanho da mão vem do
  texto do Champion; **as regras não fixam o tamanho nem têm mulligan** (nada nas páginas de
  início, compras, convenções de formato e ordem de turno).
- **Turno 1, 2 jogadores (Standard, Draft):** quem começa pula Wake Up, Materialize e Recollection
  e, "in two-player game, the first turn player also skips their Draw Phase". A página Turn Order
  (General Rules 1.1) diz o mesmo.
- **Pantheon, turno 1:** "Unlike Standard matches, the first turn player draws a card during their
  Draw Phase." Turn Order 1.2 estende isso a qualquer partida com mais de 2 jogadores.
- **Draw Phase:** "The turn player immediately draws a card" (1 carta).
- **Deck vazio:** tentar comprar de um deck vazio faz o jogador perder (Ending the Game, regra 5).
- **Outros formatos:** as regras só tratam de Standard, Draft e Pantheon; "Team Standard" e "3v3"
  (§4, item 5) não aparecem. A Mão de exemplo só simula esses três (decisão de projeto,
  2026-11-24); nos demais, avisa que não está disponível.
- **Memória:** cartas que o Spirit compra "into your memory" contam como vistas nas probabilidades
  (decisão de projeto, 2026-11-24); a simulação as mostra num bloco "Memória" à parte.
- **Não simulados:** Glimpse (escolha do jogador), compras e buscas de outras cartas, Recollection.

### Spirits nível 0 do catálogo (snapshot `8cdc2dac0020330e`, 2026-11-24)

Resultado de `openingDrawFor` sobre **todos** os 31 Champions Spirit de nível 0 (fixture
`packages/core/test/fixtures/spirit-cards.json`). Só a habilidade **On Enter** é lida; formas
aceitas: "Draw N cards" (mão) e "Draw N cards into your memory" (memória), N em dígitos ou por
extenso (one…fifteen), seguida de pontuação, "then" ou fim; "Glimpse N" na mesma habilidade, antes
ou depois da compra. Variações reais cobertas: espaço duplo (Miao), "On Enter:Draw" sem espaço
(Spirit of Slime), "then glimpse 4" depois da compra (Flawless Spirit of Mordred), "then" sem
ponto (Prismatic Spirit). Qualquer outra forma vira `unknown` e a interface pergunta o número;
**nenhum dos 31 ficou `unknown`**.

| Spirit | Compra | Destino | Glimpse |
| --- | --- | --- | --- |
| Aithne, Spirit of Fire | 7 | mão | — |
| Brissa, Spirit of Wind | 7 | mão | — |
| Dinah, Lost Spirit | 7 | mão | — |
| Flawless Spirit of Mordred | 7 | mão | 4 |
| Fragmented Spirit of Fire | 6 | mão | 6 |
| Fragmented Spirit of Water | 6 | mão | 6 |
| Fragmented Spirit of Wind | 6 | mão | 6 |
| Gwendolyn, Spirit of Wind | 7 | mão | — |
| Hanabi, Spirit of Fire | 7 | mão | — |
| Kaze, Spirit of Wind | 7 | mão | — |
| Lost Spirit | 7 | mão | — |
| Miao, Spirit of Water | 7 | mão | — |
| Minthe, Spirit of Water | 7 | mão | — |
| Morrigan, Lost Spirit | 7 | mão | — |
| Priscilla, Lost Spirit | 7 | mão | — |
| Prismatic Spirit | 6 | mão | — |
| Sabrina, Spirit of Water | 7 | mão | — |
| Shira, Lost Spirit | 7 | mão | — |
| Spirit of Chess | 7 | mão | — |
| Spirit of Fire | 7 | mão | — |
| Spirit of Fortuitous Fire | 7 | memória | 7 |
| Spirit of Fortuitous Water | 7 | memória | 7 |
| Spirit of Fortuitous Wind | 7 | memória | 7 |
| Spirit of Purity | 7 | mão | — |
| Spirit of Serene Fire | 6 | mão | 6 |
| Spirit of Serene Water | 6 | mão | 6 |
| Spirit of Serene Wind | 6 | mão | 6 |
| Spirit of Slime | 7 | mão | — |
| Spirit of Water | 7 | mão | — |
| Spirit of Wind | 7 | mão | — |
| Vyra, Spirit of Fire | 7 | mão | — |

## 6. Proxies e Proxia's Vault (Print & Play, verificado em 2026-11-24)

Fontes: Tournament Rules Guide (trg.gatcg.com), páginas Card Legality, Substitutions and Proxies,
Proxia's Vault, Double-Faced Cards e Sleeves and Plastic Protectors, lidas em 2026-11-24.

- **Cartas autorizadas em torneio** têm o verso oficial, cantos arredondados padrão e foram
  impressas oficialmente pela Weebs of the Shore (Card Legality). Proxies comuns só são
  distribuídos por juízes, para cartas danificadas (Substitutions and Proxies).
- **Proxia's Vault:** "Cards within Proxia's Vault are excluded from most rules regarding proxies"
  e podem ser usadas como proxy enquanto estiverem no Vault. O proxy precisa ser impresso **em
  cores**, com todo o texto legível; em papel fino, vai na capa junto com outra carta de GA como
  apoio; se houver proxy no Material Deck, todo o Material Deck fica em capas idênticas.
- **No catálogo:** o set do Vault é `PRXY` ("Proxia's Vault" em `/option/search`), com 13 cartas no
  snapshot `8cdc2dac0020330e` (2026-11-24). O app trata como do Vault a carta que tem **alguma**
  edição `PRXY`, mesmo impressa em outra edição: a regra fala da carta, não da arte.
- **Dupla-face:** "Players may not substitute a regular Grand Archive card as a proxy for a
  double-faced card" (inclusive no Sideboard). **Lacuna:** a página do Vault não diz se isso muda
  para uma dupla-face que esteja no Vault; hoje nenhuma das 13 é dupla-face.
- **Tamanho da carta:** as fontes oficiais lidas não dão a medida em mm (o TRG fala só em
  "standard authorized card dimensions"). O mantenedor confirmou em 2026-11-24 que as cartas de GA
  têm o **tamanho Standard** de TCG, 63 × 88 mm, usado na impressão.
- **Não confirmado:** a página "What is Proxia's Vault?" de gatcg.com (404 em 2026-11-24) e a função
  "Print and Play" do Index (página montada no navegador, não lida). A documentação da API diz que
  ela é "free for everyone to use" e não traz restrição sobre as imagens; não foi encontrada
  política de conteúdo de fãs.
