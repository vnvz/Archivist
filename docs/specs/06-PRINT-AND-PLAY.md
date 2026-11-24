# 06 — Print & Play (impressão de proxies)

Status: **implementado** em 2026-11-24, versão 0.8.0 (Fase 20 do `ROADMAP.md`;
`docs/ARCHITECTURE.md` §5.21). Verificações da §2 e da §4 feitas em 2026-11-24 (`GAME-RULES.md`
§6): o Vault é o set `PRXY` no catálogo; o tamanho não está nas fontes oficiais lidas e o usuário
confirmou o tamanho Standard (63 × 88 mm); a página "What is Proxia's Vault?" deu 404 e o Print and
Play do Index não foi confirmado. Dúvidas do §8: (1) a documentação da API diz "free for everyone
to use" e não restringe as imagens; política de fãs não encontrada; (2) sem verso oficial; (3) sem
wantlists (decisões do usuário). A rota de deck compartilhado é `#/print/share/<código>`. Falta a
medição manual com régua (`QUALITY.md` §5).

## 1. Objetivo

Gerar, a partir de um deck, uma página pronta para imprimir (ou salvar em PDF pelo próprio
navegador) com as cartas em tamanho real, para **testar o deck antes de comprar** e para imprimir
cartas do **Proxia's Vault**.

## 2. Política oficial verificada (2026-11-24)

| Fato | Fonte |
| --- | --- |
| Cartas autorizadas em torneio têm o verso oficial, cantos arredondados padrão e foram impressas oficialmente pela Weebs of the Shore. | trg.gatcg.com → Card Legality |
| **Proxia's Vault**: grupo de cartas que podem ser usadas como proxy em torneio enquanto estiverem no Vault. A lista completa está no Index, com o prefixo **PRXY**. | gatcg.com → "What is Proxia's Vault?"; trg.gatcg.com → Proxia's Vault |
| Proxy do Vault: impresso **em cores**, com todo o texto legível; papel fino vai na capa junto com outra carta de GA como apoio; se estiver no Material Deck, todo o Material Deck em capas idênticas. | mesmas páginas |
| O Index oficial já tem uma função "Print and Play" por carta. | gatcg.com → Proxia's Vault |
| Cartas dupla-face não podem ser substituídas por proxy de carta comum em torneio. | trg.gatcg.com → Double-Faced Cards |

Consequências:

- Fora do Vault, a impressão serve **só para playtest e partidas casuais**. A página diz isso de
  forma clara e não insinua uso em torneio.
- Cartas do Vault (edição com `set.prefix === 'PRXY'`, confirmar no snapshot) recebem um selo
  **na tela** ("Vault: permitida em torneio") e, por padrão, saem em cores.

## 3. Decisão técnica: página de impressão, não gerador de PDF

Página HTML com CSS de impressão (`@page`, medidas em mm) e `window.print()`. O usuário imprime ou
escolhe "Salvar como PDF". Motivo: nenhuma dependência nova (bibliotecas de PDF pesam centenas de
KB), funciona em Chrome, Edge, Firefox e Safari, e o navegador cuida da paginação. Registrar a
decisão no `ARCHITECTURE.md`.

## 4. Requisitos

- **Tamanho da carta**: 63 × 88 mm (padrão de TCG). **Verificar** a medida oficial de GA antes de
  implementar (ficha de produto ou Index) e registrar a fonte.
- Papel **A4** (padrão para pt-BR) ou **Carta** (padrão para en-US), escolhido pelo idioma e
  trocável. Grade 3 × 3 por página, centralizada, com **marcas de corte** fora da área das cartas.
- Margem de segurança: a área de impressão de 3 × 63 mm = 189 mm cabe nos dois papéis; confira as
  margens mínimas comuns de impressoras (~5 mm) e documente.
- Imagens: as da API (500 × 700, `CardImage`), que a 63 mm dão ~200 dpi; usar a **edição escolhida
  no deck**. Não há versão em alta resolução (`claude/qualidade-imagens-cartas.md`).
- Opções:
  - zonas: Main e Material marcadas; Sideboard, Tokens e Maybeboard desmarcados por padrão;
  - cópias: **todas** (padrão) ou **uma de cada**;
  - "só cartas do Vault" (atalho);
  - dupla-face: imprimir também o verso numa página separada (desmarcado por padrão), com aviso
    da regra de torneio;
  - economia de tinta: escala de cinza (desativada e bloqueada para cartas do Vault, que exigem
    cor).
- Pré-carregar todas as imagens antes de liberar "Imprimir", com progresso; imagens que falharem
  são listadas e o espaço da carta mostra nome e quantidade (nunca descartar em silêncio).
- Total de páginas e de cartas mostrado antes de imprimir; aviso acima de ~30 páginas.
- Nada de texto ou marca d'água sobre a arte da carta. Um rodapé discreto **fora das cartas**
  ("Proxy para playtest — Archivist") em cada página, exceto se só houver cartas do Vault.

## 5. Implementação

- Rota `#/print/<deckId>` (abre de **Exportar → Imprimir proxies** e do menu do deck). Também no
  deck compartilhado.
- `core`: função pura `printSheets(deck, getCard, options) → Page[]` (expande cópias, filtra zonas,
  ordena como a lista, pagina de 9 em 9, marca Vault e dupla-face). Testes sem DOM.
- `web/features/print/`: tela de opções e prévia; folha de estilo de impressão isolada (oculta
  cabeçalho, navegação, rodapé e qualquer elemento do app com `@media print`).
- CSP atual já permite imagens de `https://api.gatcg.com`.
- Textos em `en`/`pt-BR`; opções acessíveis por teclado.

## 6. Testes

- `print-sheets.test.ts`: cópias, filtros de zona, paginação (0, 9, 10, 61 cartas), Vault,
  dupla-face, carta fora do catálogo.
- e2e: abrir a página do deck da fixture, conferir número de páginas e de cartas, emular mídia de
  impressão (`page.emulateMedia({ media: 'print' })`) e medir uma carta em mm (tolerância de
  0,5 mm).
- **Manual**: imprimir uma página real em A4 e em Carta, medir com régua, conferir em Chrome,
  Firefox e Safari; registrar em `QUALITY.md`.

## 7. Documentação e versão

`ARCHITECTURE.md` (decisão da §3), `IMPORT-EXPORT.md` (nova saída), `GAME-RULES.md` (fatos da §2),
`ROADMAP.md`, `CHANGELOG.md` e versão.

## 8. Dúvidas em aberto

1. Termos de uso da API oficial sobre imprimir as imagens: confirmar se há restrição. As imagens já
   são servidas publicamente e o próprio Index oferece Print and Play, mas vale checar.
2. Incluir o verso oficial das cartas? Proposta: não (não há imagem do verso na API, e o uso
   proposto não precisa dele).
3. Oferecer a impressão também para wantlists? Proposta: não nesta entrega.
