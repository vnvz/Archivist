# 02 — Contador de dano com Champion

Status: **descartado** pelo usuário em 2026-11-24 (não é uma feature necessária); mantido só como
registro. Não implementar sem novo pedido. Evolui o contador atual
(`ARCHITECTURE.md` §5.12, `apps/web/src/features/damage-counter/`).

## 1. Objetivo

Cada jogador pode, opcionalmente, escolher o **Champion** em campo. Com o Champion escolhido, o
contador mostra a **vida restante** (vida do Champion − dano) e continua guardando o dano. Ao subir
de nível, troca-se o Champion e o dano permanece.

**Decisão do usuário (2026-11-24): nenhum outro contador** (Floating Memory, level, preparation,
lash, enlightenment…). A tela do celular deve continuar simples.

## 2. Regras verificadas (rules.gatcg.com, 2026-11-24)

| Fato | Fonte |
| --- | --- |
| O dano fica marcado no Champion como **contadores de dano**, que permanecem até outro efeito removê-los (ex.: Recover). | Game Mechanics → Damage, regra 13 |
| Quando o dano é **igual ou maior que a vida** do Champion, ele morre. | mesma regra |
| Exceção: Champions com **Immortality** não morrem por isso. | mesma página (aviso) |
| A morte do Champion faz o jogador perder. | General Rules: Ending the Game, regra 5 |
| Subir de nível coloca o novo Champion **no topo da linhagem**, e isso **não** é um objeto novo entrando em campo; só quando um objeto novo substitui o Champion e a linhagem, contadores (inclusive de dano) não passam adiante. | Card Types: Champion, Leveling 7.ii e 7.ii.b |
| Vida de exemplo: Spirits nível 0 de fogo têm `life: 15`. | API, `/cards/search?name=Spirit of Fire` |

Consequência: ao trocar de Champion por subida de nível, **o dano é mantido**. As regras não dizem
isso com todas as letras; é a leitura de Leveling 7.ii (mesmo objeto). Registre em
`GAME-RULES.md` como interpretação e confirme com o usuário (§9).

A vida impressa (`CatalogCard.life`) pode ser alterada por efeitos durante a partida. O contador
usa a vida impressa e deixa isso claro (§9, item 2).

## 3. Escopo

Dentro: escolher/trocar/remover Champion por jogador; exibir vida restante; atalho "subir de
nível"; escolher a partir de um deck salvo; funcionar com o catálogo em cache e sem conexão.

Fora: outros contadores; histórico ou registro de partidas; sincronização com a conta; regras de
linhagem (não validar se a troca de Champion é legal).

## 4. Estado e persistência

### 4.1 `counter-state.ts` (continua em `apps/web`, puro)

```ts
export interface CounterChampion {
  readonly cardId: CardId;
  readonly name: string;   // snapshot: funciona sem catálogo
  readonly level: number | null;
  readonly life: number;   // vida impressa no momento da escolha
}

export interface CounterState {
  readonly damage: readonly [number, number];
  readonly names: readonly [string, string];
  readonly champions: readonly [CounterChampion | null, CounterChampion | null];
}

export function setChampion(state, player, champion: CounterChampion | null): CounterState; // mantém o dano
export function remainingLife(state, player): number | null; // life − damage; null sem Champion
```

- Dano continua em 0–99 (`clampDamage`). A vida restante pode ficar ≤ 0: a interface mostra 0 e um
  estado visual "dano ≥ vida", **sem** encerrar nada (Immortality, efeitos).
- `resetMatch` zera o dano e **mantém** os Champions; "Desfazer" igual ao atual.
- Champion sem `life` no catálogo (`life === null`) não pode ser escolhido para o modo vida (o
  seletor mostra "sem vida informada").

### 4.2 `counter-storage.ts`

- Nova chave `ga-damage-counter-v2` (`{ version: 2, damage, names, champions }`).
- Leitura: tenta v2; se não houver, lê v1 e converte (`champions: [null, null]`). Mantém as
  garantias atuais: nunca lança, campos inválidos corrigidos, Champion inválido vira `null`.
- Teste de migração v1 → v2.

## 5. Interface

### 5.1 Exibição por metade

- **Sem Champion:** exatamente como hoje (número = dano).
- **Com Champion:**
  - número grande = **vida restante**;
  - linha pequena acima do número: nome do Champion, "Nv N" e "dano D", em uma linha que trunca com
    reticências (sem quebrar);
  - os botões agem sobre o número exibido: **−** diminui a vida (soma dano), **+** aumenta a vida
    (remove dano, como um Recover). Toque ±1, segurar ±5, como hoje;
  - o indicador flutuante mostra a variação da vida (−1, −5…);
  - vida restante ≤ 0: número em destaque de alerta e texto acessível "Dano igual ou maior que a
    vida".
- Sem arte do Champion na metade (poluiria a tela). No máximo uma miniatura no seletor.

### 5.2 Escolher Champion

Menu central → novo item **"Champions"** abre um diálogo com as duas metades (Jogador 1 e 2), cada
uma com:

- Champion atual (ou "Nenhum") e botão **Remover** (volta ao modo só dano, mantendo o dano).
- **Subir de nível**: atalho que lista primeiro os Champions de nível N+1; se houver deck escolhido,
  os do Material Deck dele.
- **Do deck**: seletor com os decks salvos; lista os Champions do Material Deck desse deck
  (miniatura, nome, nível, vida), ordenados por nível. A escolha do deck fica guardada por jogador
  (só o id, no mesmo registro do contador).
- **Buscar**: campo de busca sobre as cartas `CHAMPION` do catálogo (reaproveite `core/catalog/search`),
  resultados com nível e vida.
- Catálogo indisponível e sem cache: mensagem "Catálogo indisponível; o contador continua
  funcionando só com o dano". Champions já escolhidos continuam aparecendo (snapshot).

O diálogo segue o `Modal` existente; a metade de cima não é girada dentro do diálogo (diálogo
único, legível por quem o abriu).

### 5.3 Textos e acessibilidade

- Todos os textos novos em `en`/`pt-BR`.
- Os botões ganham rótulos que dizem o efeito no modo vida ("Diminuir vida de Jogador 1"), e o
  anúncio `aria-live` passa a falar a vida e o dano.
- Contraste do estado "dano ≥ vida" conferido com axe nos três temas.

## 6. Testes

- `counter-state.test.ts`: `setChampion` mantém o dano; `remainingLife`; reset mantém Champions;
  vida ≤ 0; Champion `null`.
- `counter-storage.test.ts`: v2 ida e volta; migração v1; dados corrompidos; Champion parcial.
- e2e `e2e/counter.e2e.mjs` (estender): escolher Champion pela busca e pelo deck da fixture, tocar
  − e ver vida e dano, subir de nível mantendo o dano, remover Champion, recarregar a página e ver
  o estado preservado; celular e desktop; axe.
- Conferir em celular real (pendência que já existe para o contador).

## 7. Documentação e versão

`ARCHITECTURE.md` §5.12 atualizado; `GAME-RULES.md` (fatos da §2); `ROADMAP.md` (Fase 15 ou fase
nova); `CHANGELOG.md` e versão.

## 8. Ordem de implementação

1. Estado puro e armazenamento v2 com testes.
2. Exibição no modo vida.
3. Diálogo "Champions" (busca, deck, subir de nível, remover).
4. e2e, documentação, versão.

## 9. Dúvidas em aberto

1. Confirmar que o dano permanece ao subir de nível (interpretação da §2).
2. Vida alterada por efeitos: oferecer um ajuste manual de vida máxima no diálogo? Proposta: não na
   primeira versão (mantém a tela simples); reavaliar com feedback.
3. Exibir a vida restante como número principal (proposta) ou manter o dano grande e a vida
   pequena? A proposta segue o pedido de "sincronizar o dano com a vida".
