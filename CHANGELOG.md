# Changelog --- Archivist

Versões do site publicado (https://archivist-ga.vercel.app/). A versão
atual aparece no rodapé e vem do campo `version` de
`apps/web/package.json` (fonte única).

## Regra de versionamento

Formato `maior.geral.hotfix`, um número para cada tipo de mudança, em
ordem:

1.  **Maior** --- atualização grande: uma fase nova do `ROADMAP.md` ou
    um recurso que muda o que o site faz. Zera os outros dois números.
2.  **Geral** --- melhorias e correções gerais (recursos menores,
    ajustes de interface, pacotes de correções). Zera o hotfix.
3.  **Hotfix** --- correção pontual e urgente de um defeito, ou ajuste
    pequeno de algo recém-publicado.

A contagem começa na primeira publicação do site, `0.1.0`. Os pacotes
internos (`core`, `gatcg-api`, `server`) não são publicados e ficam em
`0.0.0`.

**Ao entregar uma mudança:** suba o número certo em
`apps/web/package.json` e acrescente a entrada abaixo, no topo. Um teste
(`apps/web/test/version.test.ts`) confere o formato e a entrada.

## Histórico

As versões anteriores a 3.2.0 foram atribuídas em 2026-11-19, a partir
do histórico da `main`, quando a versão passou a aparecer no site.

## 3.2.0 (2026-11-19)

-   Ajustes a partir de feedbacks (Fase 16, PR #6): busca por tipo,
    classe e subtipo (F02); Sideboard em pontos (F05); menu "Adicionar
    em…" no detalhe da carta (F06); modos Editar / Visualizar (F01);
    wantlist separada em Material Deck e Main Deck (F04).
-   Versão do site no rodapé.

## 3.1.2 (2026-11-19)

-   Contador de dano: fumaça da cor do jogador e vidro (`f2d45cc`).

## 3.1.1 (2026-11-19)

-   Contador de dano: cores dos jogadores mais distintas (`e5bd2e5`).

## 3.1.0 (2026-11-19)

-   Tema Midnight (preto puro para telas OLED), padrão escuro no celular
    (`41a043a`).

## 3.0.1 (2026-11-19)

-   Contador de dano: um toque no botão do meio abre o menu, sem zerar
    (`718acc9`).

## 3.0.0 (2026-11-19)

-   Contador de dano em `#/counter` (Fase 15, PR #5).

## 2.1.1 (2026-11-19)

-   Catálogo: filtro de coleção/raridade mostra a edição certa (PR #4).

## 2.1.0 (2026-11-19)

-   Formulário de contato: todos os relatos também por e-mail (PR #3).

## 2.0.0 (2026-11-19)

-   Repositório privado, formulário de contato e filtro de palavrões nos
    nomes (Fase 14, PR #2 e `d892efd`).

## 1.4.0 (2026-11-19)

-   Arrastar e soltar, revisão dos botões e filtro de coleção na
    wantlist (PR #1).

## 1.3.0 (2026-11-19)

-   App instalável, link de compartilhamento, desfazer nas wantlists e
    perfil (`6c2df05`).

## 1.2.0 (2026-11-18)

-   Página inicial, exclusão de conta, limite de gravações e revisão de
    segurança (`65165b8`).

## 1.1.0 (2026-11-18)

-   Política de privacidade e termos de serviço (`1ff18c1`).

## 1.0.1 (2026-11-18)

-   Contas: aceita o URL da API REST do Supabase (`826b558`).

## 1.0.0 (2026-11-18)

-   Contas opcionais (Google/Discord) e sincronização de decks e
    wantlists (Fase 13, `cafb4c8`).

## 0.2.1 (2026-11-18)

-   Cabeçalho: "Archivist" alinhado com o ícone e a navegação
    (`cdc3dd8`).

## 0.2.0 (2026-11-18)

-   Visual: prévia do link, foil, transições, barra de abas e botão de
    adicionar (`0381d1e`).

## 0.1.0 (2026-11-18)

-   Primeira publicação como Archivist (`f6b7e0c`): Fases 0 a 12
    (catálogo, decks, validação, importação/exportação, estatísticas,
    organização, identidade visual, idiomas, conforto de uso e
    wantlist).
