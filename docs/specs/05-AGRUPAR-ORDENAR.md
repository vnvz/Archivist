# 05 — Agrupar e ordenar a lista do deck

Status: **implementado** em 2026-11-24, versão 0.6.0 (Fase 18 do `ROADMAP.md`;
`docs/ARCHITECTURE.md` §5.17). Dúvidas do §7 respondidas pelo usuário em 2026-11-24: (1) grupo
pela combinação exata; (2) wantlist e exportação em texto ficam de fora nesta entrega; (3)
"pilhas" fora. Diferenças em relação ao rascunho abaixo: `groupEntries` recebe as entradas já com
carta e edição exibida (em vez de `getCard`/`editionOf`); carta no catálogo sem o atributo vai
para "Sem custo"/"Sem elemento"/"Sem classe", e "Sem informação" fica para carta fora do catálogo.

## 1. Situação atual (conferida no código em 2026-11-24)

- O editor já tem **"Exibir: Imagens | Lista"** (`DeckView.tsx`, `mode === 'images'`), então a
  exibição em imagens já existe e não faz parte desta entrega.
- Dentro de cada zona, a ordem é fixa: `compareCardsInZone(zone)` do `core`. Não há agrupamento
  além das zonas.

## 2. Objetivo

Dois seletores novos na barra acima da lista, ao lado de "Exibir":

- **Agrupar por**: Nenhum (padrão, comportamento atual) · Tipo · Custo · Elemento · Classe ·
  Raridade · Coleção.
- **Ordenar por**: Padrão (ordem atual) · Nome · Custo · Quantidade · Raridade · Coleção.

Os grupos aparecem **dentro de cada zona** (as zonas continuam sendo o primeiro nível), com
subtítulo e contagem de cópias. Vale nas duas exibições (Imagens e Lista), nos modos Editar e
Visualizar, e no deck compartilhado. Não muda o deck nem as exportações.

## 3. Domínio (`packages/core/src/domain/deck-grouping.ts`)

```ts
export type GroupBy = 'none' | 'type' | 'cost' | 'element' | 'class' | 'rarity' | 'set';
export type SortBy = 'default' | 'name' | 'cost' | 'quantity' | 'rarity' | 'set';

export interface EntryGroup<T> {
  readonly key: string;    // estável, para React e testes
  readonly label: GroupLabel; // dados para a interface montar o texto traduzido
  readonly entries: readonly T[];
  readonly copies: number;
}

export function groupEntries<T>(entries, getCard, editionOf, groupBy, sortBy, options): EntryGroup<T>[];
```

Regras de agrupamento (sem palpites; dados ausentes vão para um grupo **"Sem informação"**, por
último):

| Critério | Chave | Ordem dos grupos |
| --- | --- | --- |
| Tipo | combinação exata de `types`, na ordem de `options.type` | ordem de `options.type` |
| Custo | `cost.kind` + `cost.value` (Reserva 0…n, Reserva X, Memória 0…n, Memória X); sem custo à parte | reserva antes de memória, valor crescente, X depois dos números |
| Elemento | combinação exata de `elements` (ex. "Fire / Wind") | ordem de `options.element`; combinações depois dos simples |
| Classe | combinação exata de `classes` | ordem de `options.class` |
| Raridade | raridade da **edição exibida** (como nas estatísticas) | ordem numérica oficial |
| Coleção | `set.prefix` da edição exibida | data de lançamento do set |

- Rótulos vêm de `/option/search` (já no snapshot), nunca fixos no código.
- Carta fora do catálogo: grupo "Sem informação" e ordenação pelo `nameSnapshot`.
- Ordenação dentro do grupo: critério escolhido, desempate por nome e depois `cardId`
  (determinística). "Padrão" reutiliza `compareCardsInZone`.

## 4. Interface

- Seletores com `<select>` nativo (acessível, leve) ou no estilo do `ChipGroup` existente, o que
  combinar melhor com "Exibir"; no celular, os dois ficam num botão "Organizar lista" que abre um
  pequeno painel, para não quebrar a barra.
- Subtítulo do grupo: rótulo + contagem ("Ally · 14"). Em Imagens, o grupo é uma sub-grade; em
  Lista, um subtítulo entre as linhas.
- Arrastar entre zonas continua funcionando; soltar sobre um grupo equivale a soltar na zona.
- **Preferência** única do navegador (como `ui/edit-mode.ts`): chave
  `ga-deckbuilder:list-organization`, `{ groupBy, sortBy }`, leitura/gravação protegidas contra
  falha do armazenamento. Vale para deck e deck compartilhado; a wantlist fica de fora nesta
  entrega (avaliar depois).
- Textos em `en`/`pt-BR`; títulos de grupo como `h4` dentro da seção da zona.

## 5. Testes

- `deck-grouping.test.ts` com cartas reais da fixture: cada critério; cartas multi-elemento e
  multi-tipo; custo X e sem custo; carta fora do catálogo; ordenação determinística; contagens.
- Teste da preferência (valor inválido volta ao padrão).
- e2e (estender `e2e/ajustes.e2e.mjs` ou novo): trocar agrupamento e ordenação nas duas exibições,
  arrastar entre zonas com agrupamento ativo, celular sem rolagem horizontal; axe.

## 6. Documentação e versão

`ARCHITECTURE.md` (§5.x), `ROADMAP.md`, `CHANGELOG.md` (provavelmente `z`: melhoria; confirmar com
a regra do `CHANGELOG.md`).

## 7. Dúvidas em aberto

1. Cartas com vários tipos/elementos: grupo pela combinação exata (proposta) ou a carta aparecendo
   em mais de um grupo? A proposta evita duplicar a carta na tela.
2. Levar o agrupamento também para a wantlist e para a exportação em texto?
3. Uma exibição em "pilhas" (colunas de cartas sobrepostas por grupo, no desktop) seria útil? Fica
   fora desta entrega.
