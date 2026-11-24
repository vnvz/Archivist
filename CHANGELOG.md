# Changelog --- Archivist

Versões do site publicado (https://archivist-ga.vercel.app/). A versão
atual aparece no rodapé e vem do campo `version` de
`apps/web/package.json` (fonte única).

## Regra de versionamento

Três números, `x.y.z`.

**Beta (`0.y.z`, atual).** O site está em beta até ter domínio próprio;
o primeiro número fica em `0` até lá.

1.  **`y`** --- atualização grande: uma fase nova do `ROADMAP.md` ou um
    recurso que muda o que o site faz. Zera o `z`.
2.  **`z`** --- melhorias, correções gerais e hotfixes.

**1.0.0** --- lançamento com domínio próprio. A partir daí, a regra
completa: `maior.geral.hotfix`, em que maior = atualização grande, geral
= melhorias e correções gerais e hotfix = correção pontual e urgente.
Cada número zera os que vêm depois dele.

A contagem começa na primeira publicação do site, `0.1.0`. Os pacotes
internos (`core`, `gatcg-api`, `server`) não são publicados e ficam em
`0.0.0`.

**Ao entregar uma mudança:** suba o número certo em
`apps/web/package.json` e acrescente a entrada abaixo, no topo. Um teste
(`apps/web/test/version.test.ts`) confere o formato e a entrada.

## Histórico

As versões anteriores a 0.4.5 foram atribuídas em 2026-11-19, a partir
do histórico da `main`, quando a versão passou a aparecer no site.

## 0.5.4 (2026-11-24)

-   Imagem exportada mais nítida: sai sempre em alta resolução (2×), as
    cartas da grade e o Champion em destaque sem serrilhado, e a arte do
    cabeçalho com desfoque suave em vez de pixelada.
-   Cartões das listas de decks e de wantlists: a arte do Champion sem
    o pixelado (sobretudo no celular) e sem os filetes da moldura nas
    laterais.

## 0.5.3 (2026-11-24)

-   Preço na wantlist: total da lista e preço de cada carta no editor
    ("qualquer versão" pela versão mais barata). Não entra na
    exportação.

## 0.5.2 (2026-11-24)

-   Preço no detalhe da carta redesenhado: um cartão com um bloco por
    acabamento (Normal e Foil), data, link para o TCGplayer e moeda no
    rodapé; a conversão de moeda vira uma nota única.
-   Textos da interface sem detalhes técnicos (nomes de serviços, "API",
    "servidor", "IndexedDB" e afins), inclusive nas mensagens de erro,
    no rodapé e na imagem exportada.

## 0.5.1 (2026-11-24)

-   Preços de sets novos sem esperar atualização manual: o build diário
    descobre o grupo do TCGplayer de um set que ainda não está na tabela
    (só com evidência forte; na dúvida, o set fica sem preço) e avisa no
    log para confirmar.

## 0.5.0 (2026-11-23)

-   Preços do TCGplayer (Fase 17, via TCGCSV): preço da edição exibida
    no detalhe da carta (Normal e Foil, link para o TCGplayer, aviso
    quando a carta não é encontrada) e preço do deck no editor e no
    deck compartilhado (Tokens e Maybeboard fora do total).
-   Moeda local com cotação diária (Frankfurter), escolhida pela
    região do idioma do navegador e trocável.
-   O balão de informação (também o do Sideboard em pontos) agora se
    esconde com Esc quando aberto pelo teclado, sem fechar o diálogo.

## 0.4.6 (2026-11-19)

-   Catálogo recolhível ao lado do editor de deck e da wantlist
    (desktop e tablet): "Recolher catálogo" / "Mostrar catálogo", com a
    escolha lembrada.

## 0.4.5 (2026-11-19)

-   Ajustes a partir de feedbacks (Fase 16, PR #6): busca por tipo,
    classe e subtipo (F02); Sideboard em pontos (F05); menu "Adicionar
    em…" no detalhe da carta (F06); modos Editar / Visualizar (F01);
    wantlist separada em Material Deck e Main Deck (F04).
-   Versão do site no rodapé.

## 0.4.4 (2026-11-19)

-   Contador de dano: fumaça da cor do jogador e vidro (`f2d45cc`).

## 0.4.3 (2026-11-19)

-   Contador de dano: cores dos jogadores mais distintas (`e5bd2e5`).

## 0.4.2 (2026-11-19)

-   Tema Midnight (preto puro para telas OLED), padrão escuro no celular
    (`41a043a`).

## 0.4.1 (2026-11-19)

-   Contador de dano: um toque no botão do meio abre o menu, sem zerar
    (`718acc9`).

## 0.4.0 (2026-11-19)

-   Contador de dano em `#/counter` (Fase 15, PR #5).

## 0.3.2 (2026-11-19)

-   Catálogo: filtro de coleção/raridade mostra a edição certa (PR #4).

## 0.3.1 (2026-11-19)

-   Formulário de contato: todos os relatos também por e-mail (PR #3).

## 0.3.0 (2026-11-19)

-   Repositório privado, formulário de contato e filtro de palavrões nos
    nomes (Fase 14, PR #2 e `d892efd`).

## 0.2.5 (2026-11-19)

-   Arrastar e soltar, revisão dos botões e filtro de coleção na
    wantlist (PR #1).

## 0.2.4 (2026-11-19)

-   App instalável, link de compartilhamento, desfazer nas wantlists e
    perfil (`6c2df05`).

## 0.2.3 (2026-11-18)

-   Página inicial, exclusão de conta, limite de gravações e revisão de
    segurança (`65165b8`).

## 0.2.2 (2026-11-18)

-   Política de privacidade e termos de serviço (`1ff18c1`).

## 0.2.1 (2026-11-18)

-   Contas: aceita o URL da API REST do Supabase (`826b558`).

## 0.2.0 (2026-11-18)

-   Contas opcionais (Google/Discord) e sincronização de decks e
    wantlists (Fase 13, `cafb4c8`).

## 0.1.2 (2026-11-18)

-   Cabeçalho: "Archivist" alinhado com o ícone e a navegação
    (`cdc3dd8`).

## 0.1.1 (2026-11-18)

-   Visual: prévia do link, foil, transições, barra de abas e botão de
    adicionar (`0381d1e`).

## 0.1.0 (2026-11-18)

-   Primeira publicação como Archivist (`f6b7e0c`): Fases 0 a 12
    (catálogo, decks, validação, importação/exportação, estatísticas,
    organização, identidade visual, idiomas, conforto de uso e
    wantlist).
