# 11 — Wantlist para lojas (TCGplayer e CoreTCG)

Status: **especificado em 2026-12-02, não implementado** (Fase 27 do ROADMAP). Pedido do usuário em
2026-12-02, depois de um estudo de viabilidade feito com testes reais nos dois sites.

## 1. Objetivo

Na wantlist (e, se a Fase 27 chegar lá, no deck), o usuário leva a lista de cartas para comprar:

1. **CSV** para planilha, com um link por carta para o TCGplayer e um link da página do set no
   CoreTCG.
2. **Botão "Comprar no TCGplayer"**: abre o Mass Entry do TCGplayer com a lista já preenchida
   (`productline=Grand Archive`), onde o usuário confere e adiciona ao carrinho.
3. **CoreTCG:** só links (no CSV e num botão por coleção). **Não há como montar carrinho lá** (§2.2).

É um link de saída para uma loja. Não é "compra direta pelo site", descartada em 2026-11-24: o
Archivist não vende, não guarda carrinho e não coloca nada no carrinho de ninguém; quem confirma é
o usuário, no site da loja. Se o usuário ainda considerar isso "compra direta", **não implementar**
(ver dúvida 1, §8).

## 2. Fatos verificados (2026-12-02)

### 2.1 TCGplayer

| Item | Verificado |
| --- | --- |
| Link de produto | `https://www.tcgplayer.com/product/{productId}/…` (todos os produtos de GA no TCGCSV, `docs/PRICES.md` §2). O Archivist já guarda o `productId` por edição (4.565 de 5.032 edições, 90,7%, em 2026-11-23). |
| Mass Entry (documentado) | `https://www.tcgplayer.com/massentry?productline=<linha>&c=<lista>`; linhas da lista separadas por `\|\|`; espaços como `%20`. A documentação **não lista Grand Archive** entre as linhas aceitas (`docs.tcgplayer.com/docs/mass-entry-and-affiliate-linking`). |
| Mass Entry com GA (testado) | `productline=Grand%20Archive` **abre com "Grand Archive TCG" selecionado e as linhas preenchidas**. O produto é aceito na prática; não é documentado, então pode mudar sem aviso. |
| Linha | `quantidade nome`, opcionalmente `[CÓDIGO DO SET] número`. A ajuda diz: sem número, qualquer arte do set; sem set, qualquer set. Código do set = abreviação do grupo no TCGCSV (`HVN`, `ALC`, `RDOPD`…). |
| Nome | Tem que ser o **nome do produto no TCGplayer**. "Fabled Ruby Fatestone" foi rejeitado ("could not be found"); o produto se chama "Fabled Ruby Fatestone // Suzaku, Vermillion Phoenix". |
| Carta inexistente | Se **uma** linha não é reconhecida, o Mass Entry lista as não encontradas e **não adiciona nada** (o carrinho continuou vazio). |
| Carta reconhecida, sem estoque | Mensagem diferente: "The requested cards could not be found based on your selected preferences" (impressão/condição sem anúncio). Padrão: Normal e Foil, Near Mint a Moderately Played. |
| POST | Para listas grandes a documentação indica POST (resposta 303; os dados valem 5 minutos). Exige servidor; o deploy é estático. Não usar. |
| API do TCGplayer | Não concede chaves novas. Fora. |
| Afiliado | Programa pela Impact, ~3,5% por venda, exige cadastro do mantenedor; o código vai como parâmetro no link. **Opcional e fora desta entrega** (dúvida 2). |

**Não verificado:** (a) um "Add to Cart" concluído com sucesso (as cartas testadas caíram em "sem
estoque nas preferências"; refazer com uma carta comum e barata, de preferência logado); (b) se
`[SET] número` desempata edição ou se um número errado é aceito em silêncio; (c) o limite de tamanho
da URL (`c`) e o comportamento com 100 ou mais linhas; (d) o nome exato dos produtos Foil/Alter/1ª
edição na lista (`(ALC1E)`, `(CSR)` etc.). **O primeiro passo da implementação é fechar (a)–(d)**
(§7, passo 1) e registrar o resultado em `docs/IMPORT-EXPORT.md`.

### 2.2 CoreTCG

| Item | Verificado |
| --- | --- |
| Site | Loja própria (ASP.NET + jQuery). Sem "Powered by TCGplayer". |
| URLs | `/Products/{id}/74/{groupId}/{slug}`. `74` = Grand Archive; `groupId` **é o mesmo do TCGplayer** (24070 = Abyssal Heaven). O **slug é ignorado**: `/Products/0/74/24070/x` abre o set. |
| `{id}` | Em páginas de carta é o **`inventoryId` do anúncio** (o botão "Add to Cart" usa `data-inventoryid="190680"`, igual ao da URL). É um id de estoque da loja, não o `productId` do TCGplayer, e muda com o estoque. **Não dá para derivar do Archivist.** |
| Carrinho | `POST /Cart/ShoppingCart/AddToShoppingCart` com `inventoryId`, `quantity`, `referenceObject`; carrinho na sessão do próprio site. **Não é possível preenchê-lo por link.** |
| Importação | Não há Mass Entry, "Buy Deck" nem importar lista. |
| Busca por URL | Campo "Refine search…" sem `name` (filtra a página). Parâmetro de busca por GET **não confirmado**. |

Conclusão: no CoreTCG, só **link da página do set** (`https://coretcg.com/Products/0/74/{groupId}/set`)
mais o nome da carta numa coluna. Vale perguntar à loja se existe importação em lote.

## 3. Decisões propostas (o usuário confirma antes de implementar; ver §8)

| Decisão | Motivo |
| --- | --- |
| CSV e botão do TCGplayer saem **da wantlist** primeiro; o deck fica para depois | O pedido foi sobre a wantlist; a `wantlistPrice` e a escolha de edição já existem |
| Cada entrada usa a **edição escolhida**; em "qualquer versão", a edição mais barata com `productId` (a mesma regra da `wantlistPrice`, `docs/PRICES.md` §5) | Coerência com o preço mostrado |
| Entradas sem `productId` **não vão para o Mass Entry**; entram no CSV sem link e a prévia diz quantas ficaram de fora | O Mass Entry recusa a lista inteira por uma linha ruim; nunca descartar em silêncio (`CLAUDE.md` §9) |
| Nada do TCGplayer/CoreTCG roda no navegador além de **abrir um link**; nenhum dado novo é coletado | CSP e privacidade ficam como estão |
| Preço **fora** do CSV por padrão (decisão da Fase 17); caixa opcional "incluir preço de referência" se o usuário pedir | A exportação continua sem preço |
| O Maybeboard não existe na wantlist; se o deck entrar depois, valem as regras de exportação (Maybeboard só se marcado) | `CLAUDE.md` §9 |

## 4. Arquitetura

Domínio puro em `packages/core` (sem rede, sem React), como as outras exportações.

### 4.1 Dados de preço (snapshot)

O snapshot guarda hoje só `productId` por edição. Para o Mass Entry e para o CoreTCG faltam:

- `productName` (o `name` do produto no TCGCSV, sem tratar);
- `groupId` (de onde o produto veio; o mapa `GA_SET_TO_TCGPLAYER_GROUPS` tem grupos múltiplos para
  EVP e promos);
- `setCode` (a abreviação do grupo no TCGCSV, para a parte `[SET]`; só se o item (b) do §2.1 mostrar
  que ajuda).

Subir o `schemaVersion` do `PriceSnapshot` e medir o tamanho (hoje 425 KB cru, 99 KB gzip). Se passar
de ~+60 KB gzip, guardar os nomes num arquivo à parte (`/api/prices/names`), carregado só quando o
usuário abrir o diálogo de exportação. O build continua **nunca falhando por causa de preço**.

### 4.2 `core/store-export/`

- `types.ts`: `StoreWantItem { editionId, quantity, productId?, productName?, groupId?, … }`.
- `tcgplayer.ts`:
  - `massEntryLines(items)` → `{ lines: string[], skipped: StoreWantItem[] }`;
  - `massEntryUrls(lines, maxChars)` → uma ou mais URLs (`encodeURIComponent` por linha,
    separador `\|\|`), cada uma abaixo do limite medido no §2.1(c); mais de uma URL vira "Parte 1 de N";
  - `productUrl(productId)`.
- `coretcg.ts`: `setUrl(groupId)` (`https://coretcg.com/Products/0/74/{groupId}/set`).
- `csv.ts`: gerador de CSV (§5).
- Testes com **fixtures reais** (nomes de produto do TCGCSV, grupos reais), origem e data no README
  das fixtures (`CLAUDE.md` §1.1).

## 5. CSV

Colunas (ordem fixa, cabeçalhos no idioma da interface):

| Coluna | Conteúdo |
| --- | --- |
| `quantity` | Quantidade |
| `name` | Nome da carta (GA) |
| `set` | Nome da coleção da edição escolhida |
| `set_code` | Prefixo do set (`HVN`, `ALC 1st`…) |
| `number` | Número do colecionador |
| `rarity` | Raridade |
| `note` | Observação da wantlist (texto livre) |
| `tcgplayer_url` | `https://www.tcgplayer.com/product/{productId}`; vazio se não houver |
| `coretcg_set_url` | Página do set no CoreTCG; vazio se o set não existe lá |
| `status` | `ok`, `no-tcgplayer` (sem produto) ou `any-edition` (escolhida a mais barata) |

Regras:

- UTF-8 **com BOM** (o Excel abre acentos certos).
- **Separador escolhido no diálogo**: vírgula ou ponto e vírgula, com padrão pelo idioma (pt-BR →
  `;`). O Excel em português trata `,` como parte do texto e abre tudo numa coluna.
- Aspas RFC 4180; fim de linha `\r\n`.
- **Proteção contra injeção de fórmula**: célula de texto (nome, observação) que começa com `=`, `+`,
  `-`, `@`, tab ou `\r` ganha um apóstrofo na frente.
- Links como texto puro (o Excel e o Google Sheets os reconhecem).
- Nome do arquivo: `<nome-da-wantlist>-wantlist.csv`, sem caracteres inválidos.

## 6. Interface

No editor da wantlist, o botão de exportação ganha uma aba "Comprar / planilha" (o diálogo atual já
tem imagem e texto):

- **Planilha (CSV):** separador, "baixar"; avisa quantas cartas ficam sem link do TCGplayer.
- **TCGplayer:** "Abrir no Mass Entry" (nova aba, `rel="noopener noreferrer"`), com prévia das linhas
  e aviso: "O TCGplayer recusa a lista inteira se não reconhecer uma carta; as cartas sem produto
  conhecido ficam de fora (N)". Se houver mais de uma parte, botões "Parte 1 de N". Alternativa:
  "Copiar lista" (as mesmas linhas em texto, para colar no Mass Entry).
- **CoreTCG:** lista de coleções com a quantidade de cartas em cada e um link por coleção; nota "O
  CoreTCG não aceita importar listas; abra a coleção e procure a carta".
- Crédito/aviso: preços e estoque são do TCGplayer e das lojas; o Archivist não vende nada.
- Textos só em `i18n/en.ts` e `pt-BR.ts`; teclado, foco visível, `aria-live` no resultado; axe nos
  três temas.
- Sem coleta de dados nova: não há contagem por loja (se o usuário quiser medir cliques, passar pela
  lista fechada de eventos do `core/usage` e atualizar a política de privacidade).

## 7. Ordem de implementação (cada passo termina com `bun run check`)

1. **Validar o Mass Entry** (§2.1 a–d) e o CoreTCG com cartas reais e comuns; registrar os
   resultados em `docs/IMPORT-EXPORT.md`. Sem isso, não codar o botão.
2. Snapshot: `productName`, `groupId` (e `setCode` se preciso), `schemaVersion`, medição de tamanho.
3. `core/store-export` (CSV, Mass Entry, CoreTCG) com testes e fixtures reais.
4. Diálogo da wantlist: CSV primeiro (entrega útil sozinha), depois o TCGplayer, depois o CoreTCG.
5. e2e (`e2e/store-export.e2e.mjs`): CSV (conteúdo, BOM, separador, injeção de fórmula), URL do Mass
   Entry (limite, partes), cartas sem produto, três temas.
6. Documentação (`IMPORT-EXPORT.md`, `PRICES.md`, `ARCHITECTURE.md`), `ROADMAP.md`, versão **0.16.0** (a 0.15.0 foi o Binder, spec 12)
   em `apps/web/package.json` e `CHANGELOG.md`.

## 8. Dúvidas em aberto (resolver com o usuário antes de codar)

1. **Compra direta pelo site** foi descartada em 2026-11-24. Este recurso é um link de saída e o
   Archivist não vende; o usuário confirma que isso é diferente do que foi descartado.
2. Cadastrar o **programa de afiliados** do TCGplayer (Impact, ~3,5%)? Mudaria os Termos e a política
   de privacidade (link com código de rastreamento) e precisa de aviso visível. Padrão: **não**.
3. O recurso vale também para o **deck** (cartas que faltam) ou só para a wantlist? Padrão: só
   wantlist.
4. Incluir o **preço de referência** no CSV? Padrão: não (decisão da Fase 17).
5. Perguntar ao CoreTCG se existe importação em lote ou outro caminho para montar carrinho
   (contato do usuário com a loja).

## 9. Limitações a declarar no fim

- O Mass Entry com Grand Archive **não é documentado** pelo TCGplayer; pode mudar ou deixar de
  funcionar.
- Cobertura de links: ~90% das edições têm produto (`PRICES.md` §4); promos, sets sem produto
  separado e casos ambíguos ficam sem link.
- O Mass Entry escolhe a edição pelo nome (e talvez pelo número); a edição exata não é garantida.
- O CoreTCG não aceita carrinho nem lista: só links de coleção.
