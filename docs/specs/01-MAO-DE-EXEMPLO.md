# 01 — Mão de exemplo e probabilidades de compra

Status: **implementado** em 2026-11-24, versão 0.7.0 (Fase 19 do `ROADMAP.md`;
`docs/ARCHITECTURE.md` §5.19; regras e tabela dos Spirits em `docs/GAME-RULES.md` §5). Dúvidas do
§9 respondidas pelo usuário em 2026-11-24: (1) cartas compradas para a memória contam como vistas;
(2) horizonte padrão 4, de 1 a 10; (3) só Standard, Draft e Pantheon. O painel ficou como quarto
item da faixa de resumo do deck (criada depois desta especificação). Os 31 Spirits nível 0 do
snapshot foram reconhecidos; o "Flawless Spirit of Mordred" faz Glimpse depois da compra, o que
também só gera o aviso. Depois, a pedido do usuário, a simulação ganhou a **mesa de teste**
(`ARCHITECTURE.md` §5.20), que revoga o item "jogar a partida (sem campo…)" da seção 3 "Fora":
as cartas se movem livremente entre as zonas, sem regras além do início e das compras.

## 1. Objetivo

No editor de deck (e no deck compartilhado), permitir:

1. ver uma **mão inicial simulada**, comprada do Main Deck embaralhado, do jeito que as regras
   definem a mão inicial;
2. **comprar as próximas cartas** turno a turno, como na Draw Phase;
3. calcular a **probabilidade** de ver cartas específicas, ou um grupo de cartas "relevantes"
   escolhido pelo usuário, na mão inicial e até o turno N.

## 2. Regras do jogo verificadas (fontes oficiais, 2026-11-24)

Registre estes fatos em `docs/GAME-RULES.md` (nova seção "Início da partida e compras") com fonte
e data, antes de implementar.

| Fato | Fonte |
| --- | --- |
| No início, cada jogador revela o Champion **nível 0** do Material Deck e o coloca em campo; em ordem de turno, os jogadores resolvem as habilidades **On Enter** que dão a mão inicial. | rules.gatcg.com → General Rules: Starting the Game (Standard, passo 6) |
| **As regras não fixam o tamanho da mão nem preveem mulligan.** A mão vem do texto do Champion nível 0. | mesma página (não há regra de mulligan nem de tamanho de mão) |
| Standard, 2 jogadores: no turno 1, quem começa **pula a Draw Phase** (e Wake Up, Materialize e Recollection). | mesma página, "Turn One" |
| Pantheon: no turno 1, quem começa **compra** na Draw Phase. | mesma página, "Pantheon Games – Turn One" |
| Draw Phase: o jogador do turno **compra 1 carta**. | Game Mechanics → Turn Order → Draw Phase |
| Comprar de um deck vazio faz o jogador perder. | General Rules: Ending the Game, regra 5 |

Textos reais de Spirits nível 0 (`GET /cards/search?name=Spirit of Fire`, 2026-11-24, todos com
`types: CHAMPION`, `classes: SPIRIT`, `level: 0`, `life: 15`):

| Carta | `effect_raw` |
| --- | --- |
| Spirit of Fire | On Enter: Draw seven cards. |
| Spirit of Fortuitous Fire | On Enter: Glimpse 7. Draw seven cards into your memory. |
| Spirit of Serene Fire | On Enter: Glimpse 6. Draw six cards. Lineage Release — Recover 6. (+ lembrete) |
| Fragmented Spirit of Fire | On Enter: Glimpse 6. Draw six cards. Then summon a Spirit Shard token. |

Consequências para o produto:

- **O tamanho da mão depende do Spirit escolhido** (7, 6…), e algumas compras vão para a
  **memória**, não para a mão. Nunca fixe 7.
- **Não há botão de mulligan.** A interface pode explicar isso num balão ("As regras de Grand
  Archive não têm mulligan") e oferecer só "Nova mão" (embaralhar de novo, para simular outra
  partida).
- **Glimpse** (olhar o topo e reordenar/mandar para baixo) envolve escolha do jogador e não é
  simulado. Mostre um aviso quando o Spirit tiver Glimpse.

## 3. Escopo

Dentro:

- Mão inicial a partir do Spirit nível 0 do Material Deck.
- Compras por turno, respeitando "quem começa".
- Probabilidades exatas (hipergeométrica) por carta e por grupo de cartas relevantes.
- Main Deck apenas. Sideboard, Maybeboard, Tokens e Pantheon não entram (dizer isso na tela).

Fora:

- Efeitos de compra extra, busca, Glimpse, Recollection e qualquer outra regra de jogo.
- Jogar a partida (sem campo, sem memória interativa além de mostrar onde as cartas foram).
- Persistir a mão sorteada ou as cartas relevantes no deck (sem mudança de esquema).

## 4. Domínio (`packages/core`)

### 4.1 `core/rules/opening-hand.ts`

```ts
export type OpeningDraw =
  | { kind: 'known'; count: number; destination: 'hand' | 'memory'; glimpse: number | null }
  | { kind: 'unknown' }; // texto não reconhecido: a interface pergunta o número

export function openingDrawFor(champion: CatalogCard): OpeningDraw;
export function startingChampions(deck: Deck, getCard: (id: CardId) => CatalogCard | undefined): CatalogCard[];
```

- `startingChampions`: cartas do **Material Deck** com `types` incluindo `CHAMPION`, `classes`
  incluindo `SPIRIT` e `level === 0` (mesma definição do ruleset, ver `GAME-RULES.md` §2).
- `openingDrawFor`: lê `effectText` e reconhece, **apenas dentro da habilidade On Enter**:
  - `Draw (N|one…fifteen) cards.` → `destination: 'hand'`;
  - `Draw (N) cards into your memory.` → `destination: 'memory'`;
  - `Glimpse (N).` antes da compra → `glimpse: N`.
  Números por extenso em inglês (one…fifteen) e dígitos. Qualquer outro formato → `unknown`
  (**nunca palpite**).
- **Tarefa de verificação obrigatória:** rode o reconhecedor sobre **todos** os Champions nível 0
  Spirit do snapshot real e liste o resultado (carta → resultado) numa tabela em
  `GAME-RULES.md`. Todo `unknown` deve ser revisado: ou o reconhecedor é ampliado com base no
  texto real, ou fica `unknown` com o motivo anotado. Salve os textos reais usados como fixture
  (`packages/core/test/fixtures/`, com origem e data, como manda o `CLAUDE.md`).

### 4.2 `core/stats/draw-odds.ts`

```ts
/** Quantas cartas o jogador viu (mão inicial + compras) até o fim da Draw Phase do turno `turn` (1 = primeiro turno dele). */
export function cardsSeenByTurn(openingCount: number, turn: number, opts: { goesFirst: boolean; format: FormatId }): number;

/** P(X ≥ k) na hipergeométrica: população N, sucessos K, amostra n. */
export function probAtLeast(N: number, K: number, n: number, k: number): number;
export function probExactly(N: number, K: number, n: number, k: number): number;
```

- `cardsSeenByTurn`: `opening + draws`, em que `draws = turn - 1` para quem começa em formatos de
  2 jogadores (Standard, Draft) e `draws = turn` nos demais casos; no Pantheon quem começa também
  compra no turno 1 (`draws = turn`). Limite superior: tamanho do Main Deck.
- Cálculo exato com coeficientes binomiais em log (`lnChoose` com tabela de `lnFactorial`) ou
  produto iterativo; decks de até algumas centenas de cartas. Resultado em `[0, 1]`.
- Casos limite: `K = 0` → 0; `n ≥ N` → 1 se `K ≥ k`; `k = 0` → 1; entradas inválidas lançam erro.

### 4.3 `core/stats/sample-hand.ts`

```ts
export type Rng = () => number; // [0, 1), injetável para testes
export function shuffledMainDeck(deck: Deck, rng: Rng): CardId[]; // expande quantidades, Fisher–Yates
```

Na interface, use `crypto.getRandomValues` como fonte do `Rng`.

## 5. Interface (`apps/web/src/features/sample-hand/`)

Painel **"Mão de exemplo"** ao lado de Validação e Estatísticas no editor (mesmo padrão de painel
recolhível) e no `SharedDeck`. No celular, uma seção na aba do deck.

### 5.1 Simulação

- Linha de configuração:
  - **Spirit inicial**: seletor com os resultados de `startingChampions` (pré-seleciona o único,
    se houver um). Sem Spirit nível 0 no Material: aviso + campo "Quantas cartas na mão inicial?"
    (1–15, sem valor padrão).
  - Spirit com `unknown`: mesmo campo numérico, com o texto do efeito visível para o usuário
    decidir.
  - **Quem começa**: "Vou primeiro" / "Vou segundo" (padrão: primeiro).
- Botões: **Nova mão**, **Comprar (próximo turno)**, contador "Turno N".
- Exibição: cartas da mão como imagens pequenas (tocar abre o detalhe da carta); se o destino for
  memória, as cartas aparecem num bloco **"Memória"** separado, com a nota do texto do Spirit.
- Avisos fixos: Glimpse não simulado; efeitos de compra não simulados; Main Deck com menos cartas
  que a mão inicial (mostra o que der e avisa).
- Deck inválido não impede a simulação (o usuário está construindo), mas Main Deck vazio mostra
  estado vazio.

### 5.2 Probabilidades

- **Tabela por carta** do Main Deck: nome, cópias, e P(≥1) na mão inicial e até os turnos 2, 3 e
  4 (seletor de horizonte 1–10). Ordenável; considera o Spirit e "quem começa" escolhidos acima.
- **Cartas relevantes**: o usuário marca cartas (caixa de seleção em cada linha) e/ou aplica um
  atalho de filtro (tipo, elemento, custo até X, classe), reaproveitando a lógica de busca do
  catálogo onde fizer sentido. Mostra P(≥k) de ver pelo menos k cartas do grupo, com k de 1 a 4,
  no horizonte escolhido. A seleção vale só durante a sessão.
- Percentuais com uma casa decimal, formatados com `Intl.NumberFormat` do idioma.
- Legenda curta: "Probabilidade exata, considerando só o Main Deck e as compras normais".

### 5.3 Acessibilidade e textos

- "Nova mão" e "Comprar" anunciam o resultado numa região `aria-live="polite"` (nomes das cartas).
- Tabela com cabeçalhos reais (`<th scope>`), não grade de `div`.
- Todos os textos nos dicionários `en`/`pt-BR`, inclusive avisos e balões.

## 6. Testes

- `opening-hand.test.ts`: os quatro textos reais acima, mais todos os Spirits nível 0 da fixture;
  texto desconhecido → `unknown`; habilidade de compra fora do On Enter não conta.
- `draw-odds.test.ts`, com valores calculados independentemente (2026-11-24):
  - `probAtLeast(60, 4, 7, 1)` ≈ 0,399500
  - `probAtLeast(60, 4, 6, 1)` ≈ 0,351460
  - `probAtLeast(60, 4, 8, 1)` ≈ 0,444820
  - `probAtLeast(60, 8, 7, 2)` ≈ 0,231881
  - `probAtLeast(30, 3, 7, 1)` ≈ 0,563793
  - soma de `probExactly` para k = 0…K é 1; casos limite da §4.2.
  - `cardsSeenByTurn`: Standard primeiro/segundo, Draft, Pantheon.
- `sample-hand.test.ts`: `Rng` fixo dá ordem determinística; quantidades expandidas corretamente;
  só Main Deck.
- e2e `e2e/sample-hand.e2e.mjs` (desktop e celular): abrir o painel no deck da fixture Silvie,
  nova mão com o tamanho certo, comprar avança o turno, tabela aparece, axe nos três temas.

## 7. Documentação e versão

- `GAME-RULES.md`: seção nova (§2 deste documento) e a tabela de Spirits nível 0.
- `ARCHITECTURE.md`: módulos novos e uma seção §5.x "Mão de exemplo".
- `ROADMAP.md`: fase nova; `CHANGELOG.md` e versão (`y`).

## 8. Ordem de implementação

1. Fixture real dos Spirits nível 0 + `opening-hand.ts` + tabela em `GAME-RULES.md`.
2. `draw-odds.ts` e `sample-hand.ts` com testes.
3. Painel de simulação.
4. Tabela de probabilidades e cartas relevantes.
5. e2e, documentação, versão.

## 9. Dúvidas em aberto (confirmar com o usuário)

1. **Memória na mão inicial**: para as probabilidades, cartas compradas para a memória contam como
   "vistas"? Proposta: sim (o jogador tem acesso a elas), com o bloco "Memória" separado na
   simulação. Confirmar o comportamento da memória no glossário das regras antes.
2. Horizonte padrão da tabela (proposta: turnos 1–4).
3. Formatos com mais de 2 jogadores além do Pantheon: o TRG cita "Team Standard" e "3v3", não
   analisados (`GAME-RULES.md` §4.5). Proposta: tratar só Standard, Draft e Pantheon.
