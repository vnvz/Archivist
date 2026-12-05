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
| `unlock` (Song Deck, 2026-12-05) | A zona só pode ter cartas se alguma entrada `{cards, deck}` tem uma das cartas (por nome) na zona `deck`: Casella, Volant Songstress no Material. Zona trancada com cartas: erro com as cartas da zona (o oficial não cita carta). Vazia: nada a acusar | `INCORRECT_DECK` |
| Zona do ruleset que o app não modela (nenhuma hoje) | Opcional (`count` reconhecido que aceita 0, sem `expect`/`countBonus`): satisfeita, porque o deck não tem como ter cartas nela; nota `info`. Senão, validação incompleta | `UNSUPPORTED_ZONE` (info) |
| `legality.{formato}.limit` da carta | Cópias somadas em todas as zonas oficiais; `0` = banida (inclusive no sideboard) | `LEGALITY_LIMIT` |

**Zona de origem** de uma carta do sideboard: a primeira zona com `sideboardPoints` (Material, Main,
Pantheon, Song) que a aceita (`sideboardHomeZone`). Uma Song no sideboard vale os 3 pontos do Song
Deck, mesmo sem a Casella (o oficial também aceita: `POINTS_LIMIT` 16/15 no caso
`song-no-sideboard`). Se nenhuma aceita, mas uma zona não modelada com `sideboardPoints` pode aceitar,
a origem fica indeterminada e a validação, incompleta.

**`subtypes`** (whitelist do Song Deck): a carta tem todos os subtipos listados, como `types`. Só há
hoje `["SONG"]` com `["UNLOCKABLE"]`, e as 7 cartas com um têm o outro: o "todos" × "algum" não
pôde ser distinguido no oficial.

**Regra com chave desconhecida:** a regra é um "e" das chaves; se uma chave conhecida já falha, a
regra não vale para a carta; senão, indeterminada. Casos conferidos no oficial em 2026-12-05:
`packages/core/test/fixtures/validation-oracle-2026-12.json`, teste `validate-deck-song.test.ts`.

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
- **Menu "Adicionar em…"** (F06, 2026-11-19): no detalhe da carta do editor de deck, ao lado do
  botão principal (que segue o destino escolhido na barra, por padrão a zona natural Main/Material),
  um menu oferece os outros destinos (com a barra em "Deck": Sideboard e Maybeboard). Usa a mesma
  regra (`useZoneTargeting().resolve`): Sideboard bloqueado para tokens/Masteries e em Pantheon
  aparece **desativado, com o motivo visível**; Maybeboard aceita qualquer carta. Mesmo aviso
  (com Desfazer) do botão principal, e a carta continua aberta. Teclado: setas, Home/End, Enter,
  Esc (fecha só o menu) e foco devolvido ao botão. Não aparece na wantlist.
- **Sideboard em pontos** (F05, 2026-11-19): em formatos com limite superior de pontos no ruleset
  (`points: {"<=": 15}` no Standard), o cabeçalho do Sideboard mostra `X / 15 pts` (vermelho acima
  do limite); a quantidade de cartas fica num balão (mouse, foco ou toque) e o nome acessível traz
  as duas ("Sideboard: 11 de 15 pontos, 9 cartas"). A soma é `sideboardPointsSummary`, que usa a
  mesma função da validação (`POINTS_LIMIT`): tela e validação não divergem. Sem limite superior
  (Draft: `{">=": 0}`), sem ruleset ou sem sideboard (Pantheon): contagem de cartas, como antes.

## 6. Limitações conhecidas
- O limite de cópias é **por nome**, como no oficial (que recebe nomes). Cartas diferentes com o
  mesmo nome (18× "Nameless Champion") contam juntas.
- `legality.limit` maior que 0 (carta restrita) não existe hoje no catálogo; a regra aplicada (total
  de cópias em todas as zonas) não pôde ser conferida no oficial.
- Banimentos históricos (`date` no `POST` oficial) não são suportados: vale a legalidade atual do
  snapshot.
- O bônus de `countBonus` é aplicado aos limites superiores e a `=`; só existe hoje com `<=`.
- **Song Deck** (zona `song`, 2026-12-05): o oráculo de Draft (6 casos) confere liberação, limite
  de 4 cartas, 1 cópia e whitelist. No Standard as Songs e a Casella têm limite 0 até o lançamento
  de .asphodel/cantabile (2026-12-11), então ainda não há caso válido de Standard com Songs.

- A validação de legalidade é **informativa e só no app**. O banco da conta (spec 10,
  `ACCOUNTS.md` §10) confere apenas tetos de sanidade (até 99 cópias de uma carta numa zona, até
  500 cartas diferentes por zona, ids no formato oficial), que não são regra de formato.

## 7. Verificação cruzada no servidor oficial
`POST /omnidex/decklist-validator` com `{ raw, format }` devolve `{ valid, errors[] }`. Usado como
oráculo para gerar a fixture (procedimento no README das fixtures). Não é chamado pelo app a
cada edição (sem limites de taxa documentados).

## 8. Nomes (filtro de palavrões, 2026-11-19)

Não é regra do jogo: é moderação dos nomes escolhidos pelo usuário. Pedido e decisões do usuário
em 2026-11-19 (bloquear ao salvar, lista própria, sem checagem no Supabase).

- **Onde:** `core/moderation/name-check.ts` (`checkName(texto)` → `{ ok }` ou
  `{ ok: false, reason: 'offensive' }`; `assertNameAllowed(texto, campo)` lança
  `NameNotAllowedError`, sem o termo). Sem idioma: cobre sempre inglês e português; a frase fica
  nos dicionários (`names.notAllowed.*`).
- **Campos:** nome do deck (criar, renomear, importar, "Salvar uma cópia"), nome da wantlist
  (criar, renomear, nova lista no seletor), pasta, tags novas, nome de versão e nomes dos
  jogadores do contador de dano (`ARCHITECTURE.md` §5.12). Aviso ao digitar
  (`ui/NameProblem.tsx`, região `aria-live`) e gravação barrada nas ações (`deck-actions.ts`,
  `wantlist-actions.ts`, editores, versões). **Notas não são filtradas** (privadas, nunca saem do
  app), nem a descrição do formulário de contato.
- **Dados existentes:** nada é checado ao carregar, sincronizar, restaurar ou duplicar. Um nome
  antigo só é checado quando a pessoa o muda ou o torna público.
- **Público:** exportar (imagem, texto, código, link) exige um nome aceito — com nome antigo
  recusado, o diálogo pede para renomear (`ShareBlocked`). Um link `#/share/…` montado à mão
  com nome recusado é exibido (e salvo) como "Deck compartilhado". Na importação, um nome
  recusado vindo do código é sinalizado na prévia e trocado pelo nome padrão, a menos que a
  pessoa digite outro; as cartas nunca são descartadas.
- **Sem checagem no servidor/Supabase** (decisão do usuário): os registros na nuvem são privados
  de cada conta e o compartilhamento não passa pelo servidor. Recusar nomes no banco travaria a
  sincronização de dados antigos. Se um dia houver decks públicos guardados no servidor, o filtro
  precisa ir para lá também.
- **Lista** (`core/moderation/terms.ts`): ~140 termos selecionados da LDNOOBW (CC-BY-4.0, pacote
  `naughty-words` 1.2.0, listas `en` e `pt`) com acréscimos (abreviações e insultos comuns no
  Brasil). Fora da lista, de propósito: termos de identidade (gay, lésbica, trans…) e palavras
  com sentido comum (burro, inferno, piranha, veado, pinto…). Nenhuma dependência nova.
- **Evasão coberta:** maiúsculas, acentos, NFKC (largura total), letras parecidas em cirílico e
  grego, leetspeak (`0 1 3 4 5 7 8 9 @ $ ! € + |`, com `1`/`|` lidos como i e como l), letras
  repetidas, letras separadas por espaço/ponto/hífen e, para os termos de `STEMS`, o termo
  dentro de outra palavra ou partido por separadores.
- **Falsos positivos:** `WORDS` só bloqueia palavras inteiras ("Scunthorpe", "Assassin",
  "Cocktail" passam); `STEMS` (procurados dentro de palavras) são poucos e inequívocos;
  `ALLOWED_WORDS` é a allowlist. `name-check.test.ts` percorre os nomes de **todas as cartas e
  sets** (snapshot local ou a fixture `card-names.json`) e nomes de deck por Champion
  ("Silvie Aggro"…): nenhum pode ser bloqueado.
- **Limitações (nenhum filtro é perfeito):** não entende contexto nem frases ofensivas feitas de
  palavras comuns; grafias criativas fora das regras acima passam (ex.: "fu ck" é pego, mas
  "f_ck" não); outras línguas não são cobertas; quem quiser contornar consegue. A interface é
  local-first, então um usuário técnico pode alterar o próprio armazenamento — o que só afeta os
  próprios dados (o link de outra pessoa é checado na abertura).
