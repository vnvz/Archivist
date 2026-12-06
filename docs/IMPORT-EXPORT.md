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

**Backup de todos os decks (0.14.3):** **Decks → Exportar todos os decks** baixa um `.txt` com um
código por linha (`encodeDeckBackup`). Em Importar decklist, um texto com mais de um código
(`splitDeckCodes`) vira importação em lote: cada linha cria um deck novo; cartas fora do catálogo
ficam de fora (contadas no resultado) e linhas inválidas são contadas como falhas. Não leva
pastas, tags, favoritos nem versões salvas (o código não os representa). Limite de 200 KB por texto.
Para levar tudo (inclusive pastas, tags e versões), use o backup completo (§10).
Verificado por teste do `core`; a tela de importação em lote não tem e2e.

```
GADB1;{nome};{formato};{zona};{zona}…
zona    = letra (M Material, D Main, S Sideboard, P Pantheon, N Song Deck, T Tokens, Y Maybeboard)
          (N desde a 1.0.0; um app anterior recusa o código com "zona inválida", sem importar pela metade)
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

Exportar → **Link e código**: `https://archivist.moe/#/share/<código do deck>`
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

### 3.2 Link com prévia (2026-11-24, versão 0.10.0)

Link curto `https://<site>/s/<id>` (id de 10 caracteres base62 gerado pelo banco) cuja prévia nos
apps de mensagem mostra o nome do deck, um resumo ("Champion · Formato · Main N · Material N",
`core/interchange/share-link.ts`) e a imagem da decklist (1200×630). Só com conta; não listado
(sem busca, descoberta nem indexação: `noindex`). O link de §3.1, sem conta, continua igual.

- **Foto do momento** (decisão do usuário): o link guarda o código `GADB1` e a imagem como
  estavam ao criar; "Atualizar link" reenvia os dois e mantém o id. "Revogar" apaga a imagem
  (API do Storage) e a linha.
- **Imagem:** `renderDeckImage` no formato `link` (1200×630, layout largo; não aparece na escolha
  de formato da exportação), zonas oficiais (sem Tokens e Maybeboard), tema escuro, escala 1, JPEG
  com qualidade 0,85 reduzida até caber em 400 KB (no deck da fixture Silvie: ~137 KB).
- **Página `/s/:id`** (`apps/server/src/share/handler.ts`, função `api/share-page.ts`): lê o link
  pela função pública `get_shared_link`, responde HTML mínimo com `og:title`, `og:description`,
  `og:image` (`?v=<updated_at>`, 1200×630), `twitter:card` `summary_large_image`, `og:url` e
  `noindex`, e redireciona (`meta refresh` + link) para `/#/share/<código>`. Sem scripts, todo
  texto escapado, CSP própria. Id malformado ou inexistente: 404 sem dizer se já existiu; erro do
  banco: 503 sem cache. Cache: `s-maxage=300, stale-while-revalidate=86400`.
- **Código para embutir:** HTML, Markdown e BBCode com a imagem apontando para o link curto (cada
  formato com o próprio escape; no Markdown, parênteses da URL codificados).
- **Pendente (manual, depois do deploy):** colar um link real no Discord, WhatsApp, Telegram e X e
  registrar aqui o resultado e os limites de imagem de cada um. Não foi possível fazer daqui.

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

## 4.1 Print & Play: proxies para imprimir (2026-11-24)

Página `#/print/<id>` (e `#/print/share/<código>` para um deck compartilhado), aberta por
Exportar → "Imprimir proxies" e pelo menu "Mais" do deck. Não gera arquivo: o navegador imprime ou
salva em PDF (`window.print()`), decisão em `ARCHITECTURE.md` §5.21.

- **Montagem** (`core/interchange/print-sheets.ts`, pura): zonas escolhidas (Main e Material por
  padrão), todas as cópias ou uma de cada, ordem da lista do deck, edição escolhida em cada
  entrada, páginas de 9 (grade 3 × 3). Marca cartas do Proxia's Vault (alguma edição `PRXY`) e
  dupla-face. Opção de versos: página logo após a frente, com cada linha espelhada para alinhar na
  impressão frente e verso (borda longa). Carta fora do catálogo entra com nome e quantidade.
- **Folha:** cartas Standard de 63 × 88 mm (`GAME-RULES.md` §6), grade de 189 × 264 mm
  centralizada em A4 (padrão em pt-BR) ou Carta (padrão em inglês), marcas de corte de 3 mm a
  1 mm da grade, sem nada sobre a arte. Margens: A4 10,5 mm nas laterais e 16,5 mm em cima e
  embaixo; Carta 13,45 mm e 7,7 mm. As marcas vão até 4 mm da grade; em Carta, ficam a 3,7 mm da
  borda do papel, perto do limite de impressoras com margem mínima de ~5 mm (podem sair cortadas).
  Rodapé "Proxy para playtest — Archivist" fora das cartas, exceto em páginas só com cartas do
  Vault.
- **Opções:** só cartas do Vault; versos de dupla-face (com o aviso da regra de torneio); escala
  de cinza (cartas do Vault continuam em cores, como a regra exige); papel.
- **Imagens:** as da API (500 × 700, ~200 dpi a 63 mm), pré-carregadas antes de liberar
  "Imprimir"; as que falham são listadas e o espaço mostra nome e cópias.
- **Avisos:** uso só para playtest e partidas casuais, exceto cartas do Vault; total de cartas e
  páginas; aviso acima de 30 páginas.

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

## 6. Tierlists (2026-11-24)

### 6.1 Código `GATL1` (`core/interchange/tierlist-code.ts`)

Texto compacto com a tierlist inteira, no estilo do código do deck (§3):

    GATL1;{nome};{assunto};{tier};{tier}…[;U:{itens}]
    assunto = "h" (Champions) ou "c" (Cartas)
    tier    = "T" + cor (6 dígitos hex, sem "#") + rótulo + ":" + itens
    itens   = uuid oficial da carta (10 caracteres) [+ "*" + uuid da edição], separados por ","

Nome e rótulo usam `encodeURIComponent` (que codifica `;`, `,` e `:`); a cor tem tamanho fixo,
então nenhum texto digitado quebra o código. Qualquer parte malformada invalida o código inteiro
(nada é adivinhado). Ao montar: carta repetida fica só na primeira posição; edição que não é da
carta vira a padrão; carta fora do catálogo fica, com o uuid como nome, e a tela avisa. O filtro
do assunto e a descrição não entram. Ida e volta testada, inclusive com `;`, `,`, `:`, `*`, `~`,
`%`, aspas e código truncado.

**Link:** `#/tierlists/share/<código>`, visualização somente leitura com "Salvar uma cópia" e
exportação. Nome ou rótulo recusado pelo filtro de nomes (`core/moderation`): o link não é
exibido nem gerado.

### 6.2 Texto e imagem

- **Texto:** uma linha por tier, `S: Carta A, Carta B`, depois do nome; "Sem tier" só com a
  opção marcada.
- **Imagem** (`web/features/tierlists/tierlist-image.ts`): mesmos formatos, temas, escala 2× e
  redução em etapas da imagem do deck (§4). Título, uma linha por tier (rótulo na cor do tier, texto
  preto ou branco pelo contraste) e o rodapé do site. Tier com muitas cartas quebra em várias
  linhas e o tamanho das cartas diminui até tudo caber, sem cortes; abaixo de 80 px, a tela
  avisa. "Sem tier" fora por padrão.

## 7. Log de torneios (2026-11-27, versão 0.13.0)

`core/interchange/tournament-export.ts`; rótulos no idioma da interface.

- **CSV:** uma linha por rodada (torneio, data, formato, deck usado, rodada, fase, resultado, tipo,
  placar, quem começou o jogo 1, decidido por, Champion do oponente, deck do oponente, comentário,
  lista). Com BOM UTF-8 e quebras CRLF (abre direto em planilhas); campos com vírgula, aspas ou
  quebra de linha vão entre aspas, com aspas dobradas. O bye sai com o placar derivado (2-0-0 no Bo3,
  1-0-0 no Bo1). O no show (0.13.1) sai como "no show", sem placar.
- **Texto:** cabeçalho com retrospecto e colocação, data, formato e deck, a lista usada e uma linha
  por rodada.
- **Privacidade:** os nomes dos oponentes são de outras pessoas e ficam **fora por padrão**; entram só
  com "Incluir nomes dos oponentes". O código da decklist entra só com a opção própria. A foto nunca é
  exportada.
- **Imagem (0.13.2):** só no editor (um torneio), aba padrão de "Exportar". PNG de 2160 px de
  largura (1080 lógicos em 2×) e altura pelo conteúdo: deck e retrospecto, uma faixa por rodada
  (Champion do oponente, dado, 1º/2º, resultado) e os comentários. Chaves: nome do torneio, decklist
  (só com decklist salva; Tokens e Maybeboard ficam fora), comentários e nomes dos oponentes
  (**desligados por padrão**, como no CSV). Baixar ou, onde o navegador permite, compartilhar.
- Na lista, exporta os torneios filtrados (CSV e texto); no editor, só o torneio aberto. Não há
  importação.

## 8. Binder (2026-12-03, versão 0.15.0)

Formatos **próprios do Archivist**; não há afirmação de compatibilidade com nenhuma outra ferramenta.
Diálogo "Exportar / importar" no editor do binder.

### 8.1 Texto (`core/interchange/binder-text.ts`)

Primeira linha: nome do binder. Depois, uma entrada por linha, em ordem de nome:

```
Coleção

2 Slime Eruption [ReC-SLM #021] [Curio Foil, LP] // assinada
3 Spirit of Fire [ALC #001] [Foil, NM]
```

Quantidade, nome, `[coleção #número]`, `[acabamento, condição]` e, opcional, `// observação`.
Acabamento e condição sempre em inglês (`Normal`, `Foil`, `Curio Foil`; `NM`, `LP`, `MP`, `HP`, `DMG`)
para reimportar em qualquer idioma. Não representa: notas do binder, raridade (duas edições com a mesma
coleção e número ficam ambíguas na importação).

### 8.2 CSV (`core/interchange/binder-csv.ts`)

Colunas fixas: `quantity, name, set, set_code, number, rarity, finish, condition, note, card_id,
edition_id`. UTF-8 **com BOM**, `\r\n`, aspas RFC 4180, separador escolhido (padrão `;` em português,
`,` em inglês). Célula que começa com `=`, `+`, `-`, `@`, tab ou `\r` ganha um apóstrofo (proteção
contra fórmula; a reimportação o remove). Acabamento no valor interno (`normal`, `foil`, `curio-foil`).
`card_id` e `edition_id` são os ids oficiais: a reimportação os usa primeiro, então o CSV é o **backup**
do conteúdo do binder (o backup em lote dos decks é um arquivo de códigos de deck e não comporta
binders). Nome e notas do binder não entram; o arquivo leva o nome do binder.

### 8.3 Importação com prévia

Texto colado ou arquivo `.txt`/`.csv`; o formato é reconhecido pelo cabeçalho (`quantity` seguido de `,`
ou `;`). Resolução: ids oficiais → nome + coleção + número (raridade desempata no CSV) → sem coleção, a
edição padrão da carta, **avisada** na prévia. Nunca escolhe em silêncio: nome desconhecido (com
sugestões), nome com mais de uma carta, edição inexistente ou ambígua e linhas inválidas (quantidade
fora de 1–999, acabamento ou condição desconhecidos) aparecem na prévia; o usuário escolhe a carta/edição
ou deixa a linha de fora. Destino: o binder aberto (desfazível) ou um binder novo. Entradas repetidas
somam; passar de 4.000 entradas recusa a importação inteira com a mensagem do limite.

### 8.4 Testes

`core/interchange/binder-interchange.test.ts` (ida e volta de texto e CSV com `;` e `,`, BOM, aspas,
fórmula, acentos, ambiguidade, linhas inválidas) e `e2e/binders.e2e.mjs` (download real do CSV,
prévia, escolha e soma).


## 9. Pacote de metagame para o Claude (2026-12-04, versão 0.16.0)

Função **pessoal do mantenedor** (spec 13, parte B): tela **Metagame** (`#/metagame`), só para contas
em `admins` (`docs/ADMIN.md` §1). Gera um arquivo Markdown para o conhecimento de um Projeto do app do
Claude; a conversa acontece lá, **sem chamada à API da Anthropic** e sem servidor. As listas sugeridas
voltam pelo importador que já existe (**Decks → Importar decklist**, §2.5).

Arquivo: `archivist-claude-AAAA-MM-DD.md` (data local), `text/markdown;charset=utf-8`; também
**Copiar**. O nome do arquivo cita o Claude porque as instruções do Projeto (apêndice §8 da spec)
procuram por ele; a interface não cita.

### 9.1 Formato (`core/interchange/claude-pack.ts`, `buildClaudePack`)

1. `# Archivist — pacote para o Claude` e a linha `Gerado em … · Archivist x.y.z · catálogo de … ·
   idioma …`. Sem nada escolhido, o arquivo é só isso.
2. `## Como ler e devolver listas`: nomes oficiais em inglês, sem textos das cartas; validação do
   Archivist (pode estar incompleta); pedido de devolver a lista completa no texto do Omnidex, num
   bloco de código, com o exemplo real do §2.1; colar em Importar decklist; o Maybeboard não faz parte
   do deck.
3. `## Decks (N)`, na ordem da lista de decks (favoritos, depois os mais recentes). Por deck: formato,
   Champion de destaque (`featuredChampion`), status de validação (`validateDeck`: legal / N erros /
   incompleta), contagens por zona, erros e avisos (sem os informativos de zona excluída), curva,
   elementos e tipos do Main (`zoneStats`, valores da API), notas (opção), o **texto do Omnidex
   idêntico ao `exportOmnidexText`** com as zonas oficiais, Tokens e Maybeboard (opção) em listas à
   parte.
4. `## Wantlists (N)`: o texto do §5.1 (`exportWantlistText`, seções do Standard) com o total.
5. `## Log de torneios (N torneios, R rodadas)`: retrospecto geral (partidas com byes e no shows à
   parte, jogos), **por Champion adversário** (`tournamentStats.byChampion`; bye e no show ficam fora;
   partidas sem Champion entram como "(não registrado)") e por deck usado; depois o texto de cada
   torneio (`tournamentText`), sem o código da lista.
6. `## Binders (N)`: o texto do §8.1 (`exportBinderText`) com o total de cartas.

Seção sem itens é omitida. Cartas fora do catálogo saem pelo nome salvo (no bloco do Omnidex, igual
ao exportador) e numa lista "Fora do catálogo" marcada; cada lista com cartas assim gera um aviso
mostrado no resumo da tela. Mesma entrada, mesma saída (sem data atual nem ordem aleatória).

**Texto do usuário:** fora dos blocos de código, nomes e mensagens passam por `markdownInline` (uma
linha, marcação escapada). Notas, textos de wantlist/torneio/binder e o Omnidex vão em blocos
(`markdownFence`) cuja cerca tem mais crases que qualquer sequência do conteúdo (CommonMark §4.5):
uma nota com `` ``` `` ou `#` não quebra a estrutura.

### 9.2 Opções

| Opção | Padrão | Observação |
| --- | --- | --- |
| Decks | nenhum marcado | Busca por nome, filtro por pasta, "Marcar todos" e "Desmarcar todos" (agem nos decks visíveis) |
| Wantlists, log de torneios, binders | todos marcados | Caixa geral por lista (parcial quando só alguns estão marcados) e "Escolher um a um" recolhível (0.16.1). Itens novos entram por padrão |
| Maybeboard dos decks | **ligado** | Marcado "não faz parte do deck". O pacote não é exportação competitiva (decisão do usuário, 2026-12-04) |
| Notas dos decks | ligado | |
| Nomes dos oponentes | **desligado** | Dados de outras pessoas |

**Nunca entram:** fotos de torneios, código da lista usada, e-mails ou ids de conta, preços (mudam todo
dia; ficam fora nesta versão), tierlists (decisão do usuário, 2026-12-04). O resumo mostra o tamanho
estimado (KB e caracteres) e avisa acima de 500 KB, sugerindo tirar os binders.

### 9.3 Testes

`core/interchange/claude-pack.test.ts` (bloco Omnidex idêntico ao exportador, Maybeboard, notas,
nomes dos oponentes, retrospecto com bye/no show/sem Champion, fora do catálogo, nota com `` ``` `` e
`#`, seções vazias, determinismo em `en` e `pt-BR`) e `e2e/metagame.e2e.mjs` (download real com dois
decks escolhidos, filtros, ações desativadas sem seleção, conta comum e sem conta, axe nos três temas,
360 px).

## 10. Backup completo (2026-12-05, versão 1.1.0)

Tela **Backup** (`#/backup`; `web/features/backup`). Formato e regras em
`core/interchange/full-backup.ts`; leitura e gravação no navegador em
`web/features/backup/full-backup-io.ts`.

### 10.1 Formato

Arquivo `archivist-backup-AAAA-MM-DD.json`:

```json
{
  "format": "archivist-backup",
  "version": 1,
  "exportedAt": "2026-12-05T12:00:00.000Z",
  "records": { "deck": [], "wantlist": [], "tierlist": [], "tournament": [], "binder": [] },
  "photos": [{ "photoId": "…", "mime": "image/webp", "data": "<base64>" }]
}
```

-   Cada registro vai **como o app o grava**, o mesmo valor que a sincronização envia ao banco.
    Na volta, passa pelos mesmos leitores (`parseStoredDeck`, `parseStoredWantlist`,
    `parseStoredTierlist`, `parseStoredTournament`, `parseStoredBinder`): registro inválido, de
    versão mais nova ou com id repetido no arquivo é contado e fica de fora, nunca gravado pela
    metade.
-   Fotos: só as citadas por um torneio do arquivo, em base64, `image/webp` ou `image/jpeg`, até
    o mesmo 1 MB do bucket (`TOURNAMENT_PHOTO_LIMITS.bucketBytes`). Foto citada que não está
    no navegador (ex.: só na conta) fica de fora e é avisada.
-   Não entram: preferências (tema, idioma), bases de sincronização, registros ilegíveis do
    navegador (contados no aviso).
-   `version` maior que a do app: recusado com o aviso de versão mais nova.

### 10.2 Restauração

1.  Lê o arquivo (até 400 MB) e mostra a prévia: o que vai entrar, o que já existe, o que foi
    recusado.
2.  Grava só ids que **não existem** no navegador (incluindo os ilegíveis), com `save(valor,
    null)`. Um id que aparecer nesse meio-tempo é recusado pelo repositório: nada é
    sobrescrito. Restaurar o mesmo arquivo duas vezes não muda nada.
3.  Fotos antes dos torneios que as citam; foto que já está aqui não é regravada.
4.  Avisa a interface e a sincronização (eventos `saved`): com conta, o que entrou sobe para a
    conta.

Um texto (não JSON) com códigos de deck é o backup antigo, só de decks (§3): a tela indica
Importar decklist.

**Com conta:** quem tem conta não precisa do backup: basta entrar no novo endereço. Se alguém
com conta restaurar o arquivo **antes** da primeira sincronização trazer os mesmos registros, o
mesmo id existe no navegador (restaurado) e na conta, sem base comum: a sincronização guarda as
duas versões, como em qualquer edição em dois dispositivos (`core/sync`). Nada se perde, mas
aparecem cópias com "(outro dispositivo)".

### 10.3 Endereço antigo

Em `archivist-ga.vercel.app` (`pwa/MovedNotice.tsx`, só nesse hostname), um `<dialog>` aberto
com `showModal()` deixa o resto da página inerte e não fecha: `closedby="none"` faz o navegador
ignorar Esc e clique fora, e, se fechar por outro caminho (navegador sem `closedby`), reabre na
hora. Cancelar o evento `cancel` sozinho não basta: o Chrome só deixa recusar um Esc por
interação, e o segundo seguido fechava o aviso (1.1.2). Oferece **Baixar backup
completo** e o link `https://archivist.moe/#/backup`. O navegador guarda os dados por endereço,
então esse arquivo é o caminho de quem não tem conta.

### 10.4 Testes

`core/interchange/full-backup.test.ts` (ida e volta, recusas por registro e por foto, arquivos
que não são backup, versão mais nova, plano que nunca sobrescreve, foto só com torneio novo,
restaurar duas vezes). `e2e/backup.e2e.mjs`: dados reais criados pela interface e um torneio com
foto (256 valores de byte, conferidos byte a byte depois da restauração), restauração num
navegador vazio em 390 px, segunda restauração, backup só de decks, JSON qualquer, versão mais
nova, bloqueio no endereço antigo (Esc várias vezes seguidas e reabertura; servido pelo servidor local por interceptação de rede: o app
vê o hostname real, sem nenhum desvio no código), axe na tela nos três temas e no bloqueio.
