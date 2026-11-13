# Importação e exportação

> Estado: **pesquisa concluída, nada implementado** (implementação na Fase 5).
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
