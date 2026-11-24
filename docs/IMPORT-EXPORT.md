# Importação e exportação

> Estado (2026-11-13): importação e exportação do texto do Omnidex (§2.5, §2.6), código do deck
> (§3) e exportação em imagem (§4) implementados.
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
- [x] Saída do exportador conferida no validador oficial (26 decklists, mesmo resultado do texto
      original); formato confirmado pelo usuário na importação do Omnidex.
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
formato escolhidos e abre no editor.

**Substituir um deck existente** (2026-11-13): em "Destino", escolher "Substituir o conteúdo de um
deck existente" e o deck; ou, no editor, **Importar** (`#/import/:id`, destino já escolhido). As
zonas e o formato do deck são trocados pela lista importada (`replaceDeckContents`); id, notas,
data de criação e — se nenhum outro for digitado — o nome são mantidos. Antes de gravar, uma
confirmação mostra o conteúdo atual e o novo (não há desfazer; a tela sugere duplicar antes). A
gravação usa a revisão lida: se o deck mudou em outra aba, falha com conflito em vez de
sobrescrever. Entrar ou sair do Pantheon é bloqueado, como na troca de formato.

Verificado com a decklist real `silvie-slime.standard.txt`: 79 cartas reconhecidas, "Reduce to
Ashes" (linha 40) não encontrada com sugestão "Reduce to Ash"; escolhendo a sugestão, o deck é
criado com Material 12, Main 60 e Sideboard 9. A substituição também é verificada (mesmo deck,
nome mantido, novo conteúdo, cancelar não altera, Pantheon bloqueado) em `bun run e2e:import`.

### 2.6 Exportador implementado (`core/interchange/omnidex-text-export.ts`)

Editor → **Exportar → Omnidex**: texto com as seções oficiais (`metadata.decks.*.name`, na ordem
do ruleset do formato) e uma linha `quantidade nome` por carta, em ordem alfabética, seções
separadas por linha em branco. Zonas vazias são omitidas. Copiar ou baixar `.txt`.

- Tokens e Maybeboard ficam **desmarcados por padrão**; se marcados, saem como `# Tokens` /
  `# Maybeboard` com aviso de que o Omnidex ignora essas seções (comportamento verificado no
  validador oficial).
- Avisos: nomes que existem em mais de uma carta (ex.: "Nameless Champion") e cartas fora do
  catálogo (exportadas pelo nome salvo). Nada é omitido em silêncio.
- **Compatibilidade verificada (2026-11-13):** as 26 decklists de `validation-oracle.json`,
  importadas e exportadas pelo app, receberam do `POST /omnidex/decklist-validator` exatamente o
  mesmo resultado (válido/erros) que o texto original; nos testes, exportar e reimportar preserva
  zonas e quantidades. O usuário confirmou que o formato é aceito pela importação do Omnidex.

## 3. Código do deck (substitui texto simples e JSON)

Decisão do usuário (2026-11-13): em vez de exportar texto simples e JSON de backup, o app gera um
**código do deck** que pode ser copiado e colado em **Decks → Importar decklist** para recriar o
deck. Implementação: `core/interchange/deck-code.ts`, testes em `export.test.ts`.

```
GADB1;{nome};{formato};{zona};{zona}…
zona    = letra (M Material, D Main, S Sideboard, P Pantheon, T Tokens, Y Maybeboard)
          + entradas separadas por ","
entrada = uuid oficial da carta (10 caracteres) + quantidade [+ "*" + uuid da edição]
```

- Nome e formato com `encodeURIComponent`. Espaços e quebras de linha são ignorados ao ler.
- Contém o deck inteiro: todas as zonas (inclusive Tokens e Maybeboard), quantidades, edições
  escolhidas, nome e formato. **Não** inclui as notas.
- Versionado pelo prefixo (`GADB1`); códigos de versão desconhecida dão erro claro.
- Na importação, a prévia é a mesma do texto do Omnidex; cartas fora do catálogo aparecem como
  não reconhecidas (nunca somem) e o nome/formato do código são sugeridos.
- Exemplo real (deck da fixture Silvie): menos de 500 caracteres.

### 3.1 Link de compartilhamento (2026-11-19)

Exportar → **Link e código**: `https://archivist-ga.vercel.app/#/share/<código do deck>`
(`web/features/share/`). O deck vai **inteiro dentro do link** (o mesmo código acima): nada é
guardado em servidor, funciona sem conta e o link não expira. Botões "Copiar link" e, onde o
navegador oferece (celular), "Compartilhar…" (folha de compartilhamento do sistema).

- O código é codificado uma vez para a URL; `;` e `,` ficam legíveis (válidos no fragmento).
  Deck Silvie (81 cartas): 497 caracteres, abaixo do limite prático dos mensageiros.
- Quem abre vê o deck como no editor, **só leitura**: validação pelo ruleset, estatísticas e as
  cartas por zona. **Salvar uma cópia nos meus decks** cria um deck novo (id novo) e abre o
  editor; nada é gravado antes do clique.
- Cartas que não estão no catálogo de quem abre ficam de fora, com aviso (nunca somem em
  silêncio). Link corrompido (cortado ao copiar): mensagem e atalho para Importar.
- As notas do deck não entram (como no código).
- Nome recusado pelo filtro de nomes (`DECK-VALIDATION.md` §8) é exibido e salvo como "Deck
  compartilhado"; na importação do código, a prévia avisa e usa o nome padrão. Exportar exige um
  nome aceito.

## 4. Imagem (`web/features/export/deck-image.ts`)

Editor → **Exportar → Imagem**. Gerada com o `<canvas>` nativo (sem dependências) e baixada como
PNG (`toBlob`); "Compartilhar" usa o Web Share API quando o navegador aceita arquivos. As imagens
oficiais (500×700 JPG, `Access-Control-Allow-Origin: *`) são carregadas com
`crossOrigin='anonymous'`, então o canvas pode ser exportado.

Formatos (referências do usuário em `referências/ref_exported_*`):

| Opção | Proporção | Layout | Arquivo (2×) |
| --- | --- | --- | --- |
| Stories e Reels | 9:16 | 1080×1920 | 2160×3840 |
| Post do Instagram | 4:5 | 1080×1350 | 2160×2700 |
| Quadrado | 1:1 | 1080×1080 | 2160×2160 |
| X e Facebook | 16:9 | 1600×900 | 3200×1800 |

**Qualidade (2026-11-24, versão 0.5.4).** O arquivo sai sempre em 2× o tamanho do layout
(decisão do usuário: sem opção na interface), nítido em telas de alta densidade, no Discord e em
tela cheia; Instagram e WhatsApp reduzem para ~1080 px de qualquer forma. As cartas são reduzidas
de 500×700 em etapas (metade por passo) com suavização alta (`features/export/image-resample.ts`),
o que acabou com o serrilhado da grade e do Champion em destaque. A arte do cabeçalho, que a fonte
não consegue preencher nítida, é desfocada de propósito (reduzida a 1/12 e ampliada de volta).
Medição com um deck de 64 cartas distintas (Edge, cache quente): renderização de ~50 ms para
~75 ms; PNG de ~1,5 MB para ~4,5 MB no Post, ~0,9 para ~2,9 MB no Quadrado, ~1,6 para ~5,6 MB no
16:9 e ~2,4 para ~8,2 MB no Stories.

Conteúdo: carta de destaque (Champion de maior nível do Material; senão a primeira carta), nome
do deck, Champion de destaque com a(s) classe(s), contagem por zona, formato (com ✓ **só** se a
validação completa deu "válido"), data da última alteração; grade por zona com a imagem da edição
escolhida, ×quantidade e o nome abaixo de cada carta; Sideboard com o total de pontos
(`sideboardPoints` da zona de origem de cada carta, como no validador; omitido se não der para
calcular); rodapé com o crédito da API oficial.

Painel opcional do Main Deck, inspirado nos dados que sites de resultados competitivos mostram
por deck (ex.: Fractal of Insight, "Card Counts" e "Elements"):

- **Floating Memory**: cópias cuja carta tem a palavra-chave no próprio texto oficial
  (`effect_raw`: linha que começa com "Floating Memory", com condições opcionais entre colchetes).
  As que dependem de condição ("[Class Bonus]", "[Level 2+]", "[Merlin Bonus]"…) são contadas e
  indicadas como "N com condição"; o app **não** avalia se a condição é cumprida
  (`GAME-RULES.md` §4). Menções como "a card with floating memory" e efeitos que concedem a
  palavra-chave a outras cartas (ex.: Mordred) não contam.
- **Tipos** (Ally, Action, Attack, Phantasia, Item, Unique…): uma carta com dois tipos conta nos
  dois. O que não couber vira "N tipos não mostrados".
- **Elementos**: barra proporcional e legenda com cópias e % das cartas do Main (uma carta com dois
  elementos conta nos dois); o que não couber vira "+N outros".
- **Curva de custo**: secundária, compacta, com o custo médio (no 16:9, na base do painel).

- Visual do site ("Arquivo noturno", redesenho de 2026-11-15): fundo grafite com brilho
  dourado, arte do Champion de destaque ao fundo do cabeçalho (recorte da ilustração, desfocado,
  como na lista de decks), títulos e rótulos das zonas em Cinzel com filete dourado, emblema do app no
  topo e no rodapé, quantidade no estilo do editor e painel de estatísticas com as superfícies
  e a curva dourada do site. **Tema da imagem**: escuro ou claro, começando pelo tema em uso
  no site.
- Ordem das cartas igual à do editor (`core/domain/card-order.ts`; ver `ARCHITECTURE.md` §5.8).
- Zonas selecionáveis; Tokens e Maybeboard desmarcados por padrão.
- O tamanho das cartas é o maior que faz todas as zonas caberem; abaixo de 80 px a tela sugere
  outro formato ou menos zonas. Nomes longos são reduzidos ou cortados com "…".
- Imagem que não carrega: a carta é desenhada com o nome e a tela lista quais faltaram.
- Sem QR code (exigiria publicar o app num endereço público).
- Verificado em `bun run e2e:export`: PNG com as dimensões certas nos 4 formatos, canvas com as
  imagens desenhadas, sem imagens faltando, celular sem rolagem horizontal, nos dois temas da
  imagem. Testado no Edge.
  Layout conferido visualmente nos 4 formatos (deck Silvie da fixture).

## 5. Wantlist (2026-11-16)

Seção Wantlist → abrir uma wantlist → **Exportar**. Formatos próprios do app: não existe um
formato de wantlist documentado pela comunidade ou pelo Omnidex, então nada aqui afirma
compatibilidade com outra ferramenta. Não há importação de wantlist.

### 5.1 Texto (`core/interchange/wantlist-text.ts`)

Para colar em grupos e fóruns. Primeira linha: o nome; depois uma linha em branco e as cartas em
duas seções, **Material Deck** e **Main Deck** (F04, 2026-11-19; mesmos cabeçalhos `# …` da
decklist do Omnidex, §2), uma carta por linha, em ordem alfabética (na mesma carta, "qualquer
versão" antes das específicas):

```
Trocas

# Material Deck
1 Spirit of Fire
3 Spirit of Fire [ALC #001] (Foil)

# Main Deck
3 Slime Eruption (NM)
```

- Seção: a mesma regra do deckbuilder (`groupWantSections` → `autoZoneForCard` com o ruleset do
  Standard). Seção vazia não aparece. Carta que não dá para classificar (token, Mastery, fora do
  catálogo) vai para o Main Deck; o aviso fica na tela da wantlist, o texto não o carrega.
- Sem o ruleset (catálogo ainda não carregado), a lista sai sem seções, como antes — o diálogo já
  avisa que o catálogo não está disponível.

- `[…]`: versão específica, como prefixo da coleção + número de colecionador (o que vem impresso
  no rodapé da carta). Sem colchetes, qualquer versão serve.
- `(…)`: observação livre do jogador.
- Versão pedida que não existe mais no catálogo aparece como `[version not in catalog]` /
  `[versão fora do catálogo]` — nunca vira "qualquer versão" em silêncio.
- Wantlist vazia ⇒ texto vazio.

### 5.2 Imagem

Mesmo gerador, formatos e temas da imagem do deck (§4), com: título = nome da wantlist; selo
"WANTLIST" (sem ✓); contagem "N cartas · M itens"; seções **Material Deck** e **Main Deck** (F04;
mesma regra do texto, seção vazia omitida; sem o ruleset, uma seção única "Procurando") com a arte
da versão pedida (ou a edição padrão, se for qualquer versão), ×quantidade, o nome e, abaixo, a
versão e a observação; sem carta de destaque. No lugar das estatísticas do deck, um painel **Raridade**
(pedido do usuário em 2026-11-18) com as cópias por raridade, no visual dos blocos de contagem do
deck: conta a raridade da versão pedida ou, em "qualquer versão", a da edição padrão (a arte que
aparece na imagem) — a mesma regra das estatísticas do deck (`zoneStats`). Cartas fora do catálogo
ficam num bloco "fora do catálogo". No 16:9 o painel fica na coluna da esquerda; nos outros
formatos, acima do rodapé. Imagens que não carregam aparecem com o nome e são listadas num aviso,
como no deck.

### 5.3 Filtro de coleção (2026-11-19)

Pedido de usuários: quem abriu boosters de uma coleção quer mandar só a parte da wantlist que
essa coleção atende, sem manter uma wantlist por coleção. No diálogo **Exportar**, o campo
**Coleção** vale para as duas abas (Imagem e Texto). Não grava nada: a wantlist salva e o esquema
(`WANTLIST_SCHEMA_VERSION` 1) não mudam. Lógica pura em `core/domain/wantlist-sets.ts`.

**Coleção = `set` de uma edição oficial**, comparada sempre pelo `set.id` (identificador estável
da API); `name` e `prefix` só aparecem na tela. Verificado no snapshot de 2026-11-18 (64
coleções): cada `id` tem um prefixo único, e promos, kits, 1st Edition, Alter, Starter Decks,
Armaments etc. são **coleções próprias**, com `id` e prefixo próprios (ex.: `DTR`, `DTR 1st`,
`DTRSD` e `DTR Alter` são quatro opções). O app não agrupa coleções por "família": a API não
informa essa relação. *Em aberto:* se os usuários esperarem "DTR" incluir DTR 1st/Alter, será
preciso uma regra confirmada antes de agrupar.

Opções: **Todas as coleções** (padrão; comportamento anterior) e só as coleções que atendem ao
menos uma carta da lista, **da mais recente para a mais antiga** pelo `releaseDate` da API
(empate: nome, depois `id`; sem data: no fim). As datas não são corrigidas: P26, PRDEVP e SP4 vêm
com `1970-01-01` e por isso ficam no fim da lista.

Uma entrada é atendida pela coleção X se:
1. pede uma **versão específica** e essa versão é de X (quem fixou a versão pede aquela versão);
2. pede **qualquer versão** e a carta tem ao menos uma edição em X;
3. nunca, se a carta está fora do catálogo ou a versão pedida não existe mais nele (essas
   entradas continuam aparecendo em "Todas as coleções").

Exemplo real: Horn of Beastcalling tem edições em DOA Alter (padrão), DOA 1st e RDOA (Radiant
Origins: Armaments). Em "qualquer versão" aparece nos três filtros; fixada em DOA Alter, só em DOA
Alter.

**Arte e raridade** com o filtro: versão específica usa ela mesma; "qualquer versão" usa uma
edição de X pela regra comum `resolveDisplayEdition` (a mesma do catálogo, `ARCHITECTURE.md`
§3.1) — a padrão, se for de X; senão, a de menor número de colecionador pela parte numérica
(`018` antes de `041`), depois pelo número completo (`048A` antes de `048B`) e, em empate total
(ex.: duas edições `120` de Academy Guide em P24, de raridades diferentes), pelo `id` da edição.
A raridade do painel vem da mesma edição da arte: as linhas trazem a edição exibida
(`WantLine.displayEdition`) e `wantDisplayEntries` monta entradas derivadas, só para o
`zoneStats`. Contagem ("N cartas · M itens") e raridade consideram só as cartas filtradas.

**Saída:** na imagem, o subtítulo mostra a coleção ("Coleção: Promotional 2024 (P24)") e o
arquivo leva o prefixo (`trocas-p24-4x5.png`). No texto, só o cabeçalho muda (`Trocas · P24`); as
linhas seguem o formato da §5.1 — `[…]` continua significando a versão fixada pelo usuário.
Filtro sem nenhuma carta (ex.: a coleção escolhida deixou de atender a lista depois de uma
edição) mostra um aviso no lugar da imagem e do texto, sem gerar imagem em branco.
