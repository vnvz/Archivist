# Importação e exportação

> Estado: **importação do formato de texto do Omnidex implementada** (2026-11-13, §2.5).
> Exportadores ainda não implementados (Fase 5).
> Contratos já definidos em `packages/core/src/interchange/types.ts`.

## 1. Arquitetura

- Cada formato é um `DeckExporter` e/ou `DeckImporter` independente, em `core/interchange/`.
- Exportadores só leem o `Deck`. Importadores produzem um `ImportPreview` (candidatos, erros e
  ambiguidades por linha), que a UI mostra antes de criar ou substituir um deck.
- Cartas são resolvidas por um `CardLookup` (catálogo local), nunca por chamadas HTTP por linha.
- Cada exportador declara `supportedZones` e `defaultZones`. Maybeboard e Tokens (zonas do app,
  não oficiais) **nunca** estão em `defaultZones`; a UI avisa quando uma zona selecionada não é
  suportada pelo formato.

## 2. Formato Omnidex (texto)

### 2.1 O que foi confirmado

Fonte: o validador oficial usado pelo Omnidex, `POST https://api.gatcg.com/omnidex/decklist-validator`,
cujo campo `raw` é descrito na documentação como "um decklist com títulos de deck prefixados por
hash e linhas quantidade/nome da carta". Testes práticos feitos em 2026-11-13:

| Entrada | Resultado do validador |
| --- | --- |
| `# Material Deck`, `# Main Deck`, `# Sideboard` + linhas `N Nome` | Aceito (só erros de regra, ex.: `DECK_LIMIT`) |
| Cabeçalho em minúsculas (`# main deck`) | Aceito |
| Cabeçalho sem espaço (`#Main Deck`) | Aceito |
| Nome em minúsculas (`4 slime eruption`) | Aceito |
| `4x Nome` | `MALFORMED_LINE` |
| Linha só com o nome (sem quantidade) | `MALFORMED_LINE` |
| Linhas sem nenhum cabeçalho | `MISSING_DECK` para `material` e `main` |
| Seção `# Maybeboard` | **Ignorada em silêncio** (cartas não contadas, sem erro) |
| Nome inexistente | `CARD_NOT_FOUND` |
| Mesma carta em duas linhas (3 + 2) | Somadas (`QUANTITY_LIMIT 5/4`) |

Exemplo aceito (cartas reais):

```
# Material Deck
1 Spirit of Fire
1 Lorraine, Wandering Warrior

# Main Deck
4 Slime Eruption
3 Broken Promises

# Sideboard
2 Scorched Conquest
```

Conclusões:
- **Identificação por nome** (sem set, número de coleção ou ID). Nomes podem conter vírgulas.
- Zonas: `Material Deck`, `Main Deck`, `Sideboard` (Standard/Draft). O formato Pantheon tem uma
  zona `Pantheon` (Boons), cujo nome de cabeçalho vem de `metadata.decks.pantheon.name` no
  ruleset — **ainda não testado** no `raw`.
- **Maybeboard não é suportado**: deve ser excluído da exportação Omnidex, com aviso explícito
  se o usuário tentar incluí-lo.
- **Tokens não é uma zona oficial**: excluída da exportação Omnidex pelo mesmo motivo. Como o
  validador oficial reage a uma seção `# Tokens` **não foi testado**; não exportá-la.
- Exportar **uma linha por carta**, quantidades agregadas.

### 2.2 Exemplo real fornecido pelo usuário

`packages/core/test/fixtures/omnidex/silvie-slime.standard.txt` (deck Standard com Silvie): 12
cartas no Material, 60 no Main e 5 linhas no Sideboard. Usa nomes com vírgula
(`Silvie, Wilds Whisperer`) e apóstrofo (`Gaia's Blessing`). Separa as seções com uma linha em
branco. No validador oficial, o único erro é `CARD_NOT_FOUND` para "Reduce to Ashes" (linha 40);
a carta existente é "Reduce to Ash". Bom caso de teste para cartas não reconhecidas.

### 2.3 Riscos de importação
- **Nomes não são únicos no catálogo**: ex.: existem 18 cartas distintas chamadas
  "Nameless Champion". Ao importar por nome, quando houver várias cartas com o mesmo nome,
  o importador deve marcar a linha como ambígua e pedir escolha — nunca escolher em silêncio.
  (Para validação de legalidade por nome isso não muda o resultado, mas muda estatísticas.)

### 2.4 Pendências antes de declarar compatibilidade
- [x] Formato aceito pela importação do Omnidex — confirmado pelo usuário em 2026-11-13 com a
      decklist de exemplo (`packages/core/test/fixtures/omnidex/silvie-slime.standard.txt`).
- [ ] Testar no Omnidex a saída gerada pelo exportador, quando implementado (Fase 5).
- [ ] Obter um exemplo exportado pelo próprio Omnidex para verificar ordem das seções, linhas em
      branco e eventuais comentários.
- [ ] Testar o cabeçalho da zona Pantheon.

### 2.5 Importador implementado (`core/interchange/omnidex-text.ts`)

Tela **Decks → Importar decklist** (`#/import`): colar o texto ou abrir um arquivo `.txt`; a
prévia é atualizada enquanto se digita e nada é gravado antes de "Criar deck".

Regras (todas com testes em `omnidex-text.test.ts`):

| Entrada | Comportamento |
| --- | --- |
| Títulos de seção | Nomes oficiais de `metadata.decks.*.name` dos rulesets (`Material Deck`, `Main Deck`, `Sideboard`, `Pantheon`) e as zonas do app `Tokens` e `Maybeboard`. Maiúsculas e espaço após `#` opcionais |
| Seção desconhecida | Erro na linha do título; as cartas dela não são importadas |
| `N Nome` | Nome resolvido no catálogo local ignorando maiúsculas, espaços repetidos e apóstrofos tipográficos |
| Mesma carta em várias linhas | Quantidades somadas na mesma zona |
| `4x Nome`, linha sem quantidade | Erro `MALFORMED_LINE` (como no validador oficial), com dica para o `4x` |
| Carta antes de qualquer seção | Erro `MISSING_SECTION` |
| Quantidade 0 | Erro `INVALID_QUANTITY` |
| Nome inexistente | Aviso `CARD_NOT_FOUND`; o usuário escolhe "Não importar" (padrão) ou uma **sugestão** de nome parecido (distância de edição ou nome contido) |
| Nome ambíguo (ex.: 18× "Nameless Champion") | Aviso `AMBIGUOUS_NAME`; nenhuma carta é escolhida sozinha — o usuário escolhe entre as opções (classes, elementos e coleção) ou não importa |
| Seção `# Pantheon` | Formato sugerido Pantheon; em outro formato a criação é bloqueada com aviso |
| Carta numa seção que o ruleset não aceita | Importada como está, marcada "zona incorreta" na prévia e no editor |

A prévia mostra as cartas por seção, os erros por linha e um resumo com o total que será
importado e as linhas que ficarão de fora (nunca em silêncio). O deck é criado com o nome e o
formato escolhidos e abre no editor. Ainda **não** há opção de substituir o conteúdo de um deck
existente pela importação.

Verificado com a decklist real `silvie-slime.standard.txt`: 79 cartas reconhecidas, "Reduce to
Ashes" (linha 40) não encontrada com sugestão "Reduce to Ash"; escolhendo a sugestão, o deck é
criado com Material 12, Main 60 e Sideboard 9 (`bun run e2e:import`, 19 verificações).

## 3. Texto simples (Fase 5)
Lista legível por zona, com título do deck e totais. Pode diferir do Omnidex (ex.: incluir
Maybeboard e totais por seção). Não precisa ser re-importável, mas o importador deve aceitar
texto no formato Omnidex.

## 4. JSON (backup/intercâmbio, Fase 5)
Formato próprio, documentado e versionado (`schemaVersion`), contendo decks completos
(IDs oficiais, quantidades, zonas, `nameSnapshot`, `editionId`, metadados). Usado para backup e
restauração. A especificação será escrita aqui ao implementar.

## 5. Imagem (Fase 5)
Canvas 2D nativo → `toBlob('image/png')` → download. Imagens oficiais (500×700 JPG, CORS `*`)
carregadas com `crossOrigin='anonymous'`. Zonas selecionáveis; aviso quando alguma imagem não
carregar. Layouts e dimensões serão definidos na fase.
