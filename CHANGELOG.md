# Changelog --- Archivist

Versões do site publicado (https://archivist.moe/). A versão
atual aparece no rodapé e vem do campo `version` de
`apps/web/package.json` (fonte única).

## Regra de versionamento

Três números, `x.y.z`.

**Desde a 1.0.0 (2026-12-05, atual):** `maior.geral.hotfix`, em que

1.  **maior** --- atualização grande: um recurso novo grande ou um
    recurso que muda o que o site faz;
2.  **geral** --- melhorias e correções gerais;
3.  **hotfix** --- correção pontual e urgente.

Cada número zera os que vêm depois dele. A 1.0.0 é o lançamento com o
domínio próprio (https://archivist.moe).

**Beta (`0.y.z`, de 0.1.0 a 0.16.1):** `y` = atualização grande e `z` =
melhorias, correções gerais e hotfixes.

A contagem começa na primeira publicação do site, `0.1.0`. Os pacotes
internos (`core`, `gatcg-api`, `server`) não são publicados e ficam em
`0.0.0`.

**Ao entregar uma mudança:** suba o número certo em
`apps/web/package.json` e acrescente a entrada abaixo, no topo. Um teste
(`apps/web/test/version.test.ts`) confere o formato e a entrada.

## Histórico

As versões anteriores a 0.4.5 foram atribuídas em 2026-11-19, a partir
do histórico da `main`, quando a versão passou a aparecer no site.

## 3.0.0 (2026-12-17)

-   **Conecte o Claude à sua conta:** o Archivist agora tem um conector para o Claude (no site,
    nos apps e no Claude Code), no endereço `https://archivist.moe/mcp`. Depois de entrar e
    permitir, o Claude consegue pesquisar o catálogo oficial, ler as cartas com rulings e
    limites, ver seus decks, wantlists, binders e log de torneios, conferir decklists com as
    regras do Archivist e montar o pacote de metagame. Tudo é só leitura: ele não altera nem
    apaga nada na sua conta. As listas sugeridas voltam pelo importador, como antes.
-   **Página de conexão:** quando um app pede para se conectar, uma página do Archivist mostra
    quem está pedindo, o que ele poderá ver e para onde você volta, com **Permitir** e
    **Recusar**. Pedidos de apps que o Archivist não reconhece só podem ser recusados.
-   **Privacidade:** a política ganhou a seção "Apps conectados".

## 2.2.1 (2026-12-16)

-   **Contador em tela cheia de verdade no celular:** ao tocar no contador, a página entra em
    tela cheia e some a barra do navegador e a barra de status do sistema. Um único "voltar"
    (que em tela cheia só sairia dela) já sai do contador, e sair pelo menu sai também da tela
    cheia. Se a tela cheia cair porque você trocou de app ou bloqueou a tela, você continua no
    contador, e o próximo toque volta para ela. No computador nada muda. O iPhone não permite tela cheia em páginas,
    então lá o contador continua como antes.

## 2.2.0 (2026-12-15)

Mais detalhes de livro e de arquivo, cada um marcando algo que acontece de verdade.

-   **Texto da carta:** a barra dourada saiu (dourado é só para ação); com dois parágrafos ou
    mais, cada um abre com um ¶ na margem, como o rubricador fazia.
-   **Estatísticas:** a curva de custo ganha uma grade fina atrás das barras, como as pranchas
    de um atlas celeste, com uma linha a cada passo redondo de cópias.
-   **Favoritos:** o corte da ficha fica dourado, como o corte de um livro de luxo na estante.
-   **Zonas na ficha do deck:** entre uma zona e outra, uma nervura de lombada.
-   **Fim do catálogo:** quando a lista inteira já está à vista, um ornamento de fim de
    capítulo.
-   **Carregando o catálogo:** uma ficha pautada cujas linhas acendem uma a uma. As cartas que
    ainda carregam pulsam devagar (mais leve que o brilho de antes).
-   **Editor:** o total de cada zona (e o da aba Deck no celular) dá um pulo ao mudar, e o selo
    de validade "carimba" quando o deck fica válido.
-   **Imagem do deck:** a marca do rodapé vira um ex-libris, com o número de chamada do deck.
-   **Notas do deck:** no modo leitura, notas longas abrem com uma inicial capitular.
-   **Movimento:** a carta clicada no catálogo voa até o detalhe; na troca de tela, o cabeçalho
    fica parado e a tela nova chega levemente do lado de onde vem (avançar ou voltar).
-   **Rodapé:** o mapa do site da página inicial saiu; fica a faixa fina em todas as telas,
    com o colofão embaixo na inicial.
-   **Correções:** trocar o tema não rola mais a página até o topo; as colunas da curva de
    custo ficam alinhadas mesmo quando só algumas têm número; na imagem do deck, as margens e
    os vãos entre as partes batem.

## 2.1.0 (2026-12-15)

O redesenho chega às outras coleções.

-   **Wantlists, binders e tierlists como fichas:** os cartões ganham o número de chamada,
    como os decks, e as ações ganham ícones; "Excluir" fica sempre no canto.
-   **Torneios na tipografia nova:** nomes, títulos e placares na serifa de leitura, cantos
    alinhados ao resto do site e uma seta no "Estatísticas" que mostra que ele abre.
-   **Hub:** o nome de cada deck ou lista na ficha também vai para a serifa.
-   **Contador de dano como instrumento:** cada número fica num mostrador graduado, com um
    índice que anda um traço por ponto de dano e dá uma volta inteira em 30 de dano; números em Cinzel; jogadores em azul e
    vermelho, como as iniciais dos manuscritos; o botão do meio vira o selo ✧.
    No fundo, no lugar da fumaça, uma prancha de atlas celeste: anéis, estrelas e uma órbita
    inclinada com dois planetas, que gira bem devagar (parada com "reduzir movimento").
-   **Correção:** com o celular deitado, o botão do meio cobria os dois números, que também
    encostavam no alto e no pé da tela.

## 2.0.0 (2026-12-15)

Redesenho do site inteiro: uma linguagem de livro e de arquivo, com vidro só na navegação.

-   **Tipografia:** títulos de página, diálogo e seção numa serifa de leitura (Alice); a
    Cinzel fica na marca e nos numerais das seções.
-   **Ornamento com contenção:** molduras retas de filete duplo, rubricas numeradas (o
    numeral em vermelho, como nos manuscritos), um ✧ como marca do site e o dourado reservado
    para ação e estado ativo.
-   **Cabeçalho em vidro:** de ponta a ponta da tela, com uma lente que desliza até o link
    apontado e uma sombra que cresce ao rolar. No editor, ao rolar, o nome do deck sobe para o
    centro do cabeçalho.
-   **Cartas com luz:** no topo da página inicial e no detalhe da carta, o reflexo segue o
    ponteiro e a carta inclina levemente (só o reflexo com "reduzir movimento").
-   **Página inicial nova:** o nome grande com Champions do catálogo, os números do catálogo,
    uma frase sobre o que o site faz, quatro princípios, o índice de recursos em abas e um
    convite final. Rodapé com mapa do site e colofão.
-   **Decks como fichas de biblioteca:** os cartões do hub e da lista de decks ganham um número
    de chamada; no hub, cada linha da ficha fica sobre a sua pauta e a saudação ganha ferros
    de canto na moldura. Listas vazias ficam com um ✧ no lugar da caixa tracejada.
-   **Telas menores:** em 1024×768 o cabeçalho cabe em uma linha (antes eram duas), e em
    telas baixas como 800×600 o botão "Novo deck" aparece sem rolar.
-   **Legendas nas artes sorteadas:** a faixa do índice de recursos e a arte do convite final
    dizem qual carta está ali ("Arte: …"), como a legenda do leque no topo.
-   **Colofão:** o rodapé da página inicial fecha com "Vanitas vanitatum et omnia vanitas".
-   **Polimento geral** (auditoria de alinhamento em 5 tamanhos de tela e 2 temas): os pilares
    da página inicial alinham com a coluna do texto, o convite final não tem mais recuo, a
    faixa do índice perde o canto assimétrico que sobrou, o colofão ganha o respiro que uma
    regra do rodapé apagava, as ações do cartão de deck ficam em colunas, a faixa de resumo
    do editor não estoura em 1024–1280 px, o formulário de wantlist não passa da borda do
    detalhe da carta em 800 px, os links do topo da importação ficam juntos, o texto de
    apresentação das listas tem o mesmo respiro em todas, a classe do Champion não quebra
    sozinha numa linha e os ferros de canto não encostam no título no celular.
-   **Testes:** os e2e que esperam animações terminarem ignoram as guiadas pela rolagem; o
    teste de duplicar deck espera a cópia abrir antes de conferir (corrida antiga do teste);
    o cabeçalho de uma linha é medido também em 1024 e 1099 px.

## 1.2.0 (2026-12-14)

-   **Rodapé sem o crédito nominal:** o rodapé deixa de mostrar o nome do lead dev, e os termos
    de uso e a política de privacidade citam só "o mantenedor". Os termos têm data nova; nada
    mudou no que eles permitem ou proíbem.

## 1.1.4 (2026-12-13)

-   **Baixar imagem avisa quando falha:** se o arquivo PNG não puder ser gerado, os botões
    "Baixar imagem" (deck, wantlist, tierlist e torneio) agora mostram um aviso em vez de
    não fazer nada. Investigação de um relato no Opera GX para celular, onde o botão não
    respondia.

## 1.1.3 (2026-12-10)

-   **Catálogo volta sozinho se a primeira sincronização falhar:** quando o servidor sobe sem
    catálogo salvo e a busca das cartas falha (ex.: a fonte oficial demora demais), ele ficava
    respondendo "indisponível" até o ciclo seguinte, 24 h depois. Agora tenta de novo em 30 s,
    dobrando a espera até 15 min, até conseguir; os preços vêm logo em seguida. Com um catálogo
    já salvo nada muda (ele continua sendo servido enquanto a atualização tenta de novo no ciclo
    normal).
-   **Testes:** o `e2e:print` também confere o tamanho das páginas do PDF gerado pelo navegador
    (A4: 209,89 × 297,01 mm; Carta: 215,90 × 279,40 mm), além da carta de 63 × 88 mm.

## 1.1.2 (2026-12-05)

-   **Aviso do endereço antigo não fecha mais com Esc:** apertar Esc duas vezes seguidas
    fechava o aviso em `archivist-ga.vercel.app` (o Chrome só deixa um diálogo recusar o
    primeiro Esc sem clique no meio). O aviso agora usa `closedby="none"` e, se fechar por
    qualquer outro caminho, reabre na hora. O teste aperta Esc várias vezes seguidas.

## 1.1.1 (2026-12-05)

-   **Cabeçalho no tablet:** entre 760 e 979 px, onde o cabeçalho fica em uma linha, o botão
    **Entrar** (ou o avatar) passava da tela: em 768 px a página ficava com 844 px de largura
    e rolava para o lado. O idioma e a conta passam a mostrar só o ícone, como no celular (os
    nomes continuam nos rótulos acessíveis), e o menu ficou um pouco mais justo, com folga
    para fontes mais largas.
-   **Contagens de uso desativadas** não geram mais erro no console de quem visita: com a
    coleta desligada, `/api/usage` responde 204 (nada a fazer) em vez de 503; o 503 fica só
    para falha real ao gravar.
-   **Aviso do endereço antigo:** a confirmação "Backup baixado…" ganhou espaço em relação
    aos botões.
-   **Testes:** a verificação automática no GitHub voltava a falhar desde 2026-12-03 por esses
    dois motivos e passa de novo. O `e2e:account` confere o cabeçalho em 760, 768 e 979 px
    (com o botão Entrar e com o avatar, nos dois idiomas) e os erros de carregamento nos
    testes passam a mostrar o endereço que falhou.

## 1.1.0 (2026-12-05)

-   **Backup completo:** nova tela **Backup** (`#/backup`, link em Importar decklist). Baixa
    num arquivo só tudo o que está no navegador: decks, wantlists, binders, tierlists, torneios
    e as fotos das listas dos torneios. A restauração mostra uma prévia e **nunca sobrescreve**:
    o que já existe no navegador fica como está, então restaurar o mesmo arquivo duas vezes não
    muda nada. Registros que não passam na leitura do app (corrompidos ou de versão mais nova)
    ficam de fora e são contados. O backup antigo, só de decks, continua em Importar decklist.
-   **Endereço antigo desativado:** em `archivist-ga.vercel.app` o site fica bloqueado por um
    aviso que não fecha, com o botão **Baixar backup completo** e o link para restaurar em
    archivist.moe. Quem tem conta só precisa entrar no novo endereço (decisão de projeto em
    2026-12-05).
-   **Testes ponta a ponta:** `e2e:backup` (ida e volta com foto conferida byte a byte, prévia,
    segunda restauração, arquivos que não são backup, bloqueio no endereço antigo servido por
    interceptação de rede, axe nos três temas) e `e2e:admin` (painel de administração com o
    banco simulado: números, período, atualizar, saúde, recusa, erro, sem login, celular, axe).

## 1.0.0 (2026-12-05)

**Lançamento 1.0** com o domínio próprio, https://archivist.moe: o site
sai da beta e passa a numerar `maior.geral.hotfix`. Junto, a correção da
atualização geral do índice do Grand Archive (2026-12-04):

-   **Cartas novas que não apareciam:** as 7 Songs de .asphodel/cantabile
    (Chromatic, Re:Spark e outras) usam um custo novo, o de **aria**, e
    eram descartadas na leitura do catálogo; Dielectric Prelate vinha com
    a legalidade do Draft vazia e também era descartada. Agora entram
    (catálogo com 2.791 cartas e nenhuma descartada), e o custo aparece
    como "Aria" no detalhe da carta e no agrupamento por custo.
-   **Song Deck:** a zona nova das regras oficiais. Aparece no editor
    quando a **Casella, Volant Songstress** (Lv.1) está no Material Deck;
    "Adicionar ao deck" leva as Songs para ela. Até 4 Songs, 1 cópia de
    cada; uma Song no Sideboard vale 3 pontos. Songs sem a Casella são
    acusadas pela validação (a zona continua visível, nada some). Entra
    na exportação e na importação do Omnidex (`# Song Deck`), no código do
    deck, na imagem, nas estatísticas e na sincronização. Conferido no
    validador oficial.
-   **Decks voltaram a aparecer como válidos:** com a zona nova nas
    regras oficiais, todo deck de Standard e Draft tinha passado a ficar
    "incompleto". Um deck sem Song Deck é válido, como no oficial.
-   **Preços dos sets novos:** .asphodel/cantabile, o Pantheon e os
    Pantheon Decks (Sky's Cantatrice e Hemomancer) e os Re:Collection de
    Casella e Beatrice ligados aos grupos certos do TCGplayer. Hoje só há
    produtos selados nesses grupos; os preços das cartas aparecem quando
    elas forem listadas, a partir do lançamento (2026-12-11).
-   **Contas:** a sincronização exige a migração
    `20261205000000_deck_song_zone.sql` no banco, aplicada antes do deploy.
-   **Testes ponta a ponta:** novo `e2e:song-deck`; o teste do catálogo lê o total de cartas do
    servidor em vez de esperar 2.535 fixas, que quebravam a cada
    atualização do índice.

## 0.16.1 (2026-12-04)

-   **Metagame: escolher um a um** as wantlists, os torneios e os
    binders que entram no pacote. A caixa de cada lista continua
    marcando ou desmarcando tudo e fica parcial quando só alguns estão
    marcados; "Escolher um a um (N de M)" abre a lista. Tudo continua
    entrando por padrão, e listas novas também.
-   **Testes ponta a ponta:** o aviso solto `TargetClosedError` que o
    Playwright imprimia ao fechar um contexto deixa de aparecer no log
    (era ruído interno, sem teste falhando); qualquer outra rejeição
    não tratada agora reprova o script, em vez de só ser impressa.
-   **Desenvolvimento:** o `bun run dev` se reinicia sozinho quando a
    versão do `apps/web/package.json` muda, para o rodapé (e o e2e
    que o confere) não ficar com a versão anterior.

## 0.16.0 (2026-12-04)

**Metagame**: pacote para estudar o metagame num Projeto
do app do Claude. Função pessoal do mantenedor: só
administradores veem.

-   **Tela "Metagame"** (`#/metagame`), aberta pelo menu da conta:
    escolha dos decks (busca, filtro por pasta, marcar e desmarcar
    todos; começa sem nenhum marcado), wantlists, log de torneios e
    binders (ligados, com a contagem) e opções (Maybeboard e notas dos
    decks ligados, nomes dos oponentes desligado).
-   **Arquivo Markdown** `archivist-claude-AAAA-MM-DD.md` (baixar ou
    copiar): instruções de como devolver listas no texto do Omnidex,
    cada deck com validação, contagens, curva e o texto do Omnidex,
    wantlists, retrospecto dos torneios (geral, por Champion adversário
    e por deck) com o texto de cada torneio, e binders. Cartas fora do
    catálogo saem pelo nome salvo, marcadas, com aviso. Nunca entram
    fotos, códigos de lista, preços nem dados da conta.
-   Resumo com o tamanho estimado e aviso acima de 500 KB. Tudo é
    gerado neste aparelho, sem servidor e sem contagem de uso.

## 0.15.1 (2026-12-04)

-   **Link do painel de administração no menu da conta** (spec 13,
    parte A): para administradores, o menu aberto pela foto do perfil
    mostra "Painel de administração", que leva a `#/admin`. Outras
    contas não veem o item. O site pergunta ao banco uma vez por login,
    pela função nova `am_i_admin()` (migração
    `20261204000000_am_i_admin.sql`), que responde só sobre a própria
    conta. Sem a função ou com qualquer erro, o item fica escondido. O
    acesso ao painel continua decidido pelo banco. Migração aplicada
    no Supabase pelo mantenedor em 2026-12-04.

## 0.15.0 (2026-12-03)

**Binder**: a sua coleção de cartas.

-   **Binders com nome**, como as wantlists: cada entrada guarda carta,
    edição, acabamento (Normal, Foil, Curio Foil), condição (NM, LP,
    MP, HP, DMG) e quantidade, com observação livre (idioma, assinatura).
    Lista com contagens e valor, editor com busca do catálogo, "+"
    rápido (edição padrão, Normal, NM), grade ou lista com a arte da
    edição escolhida, filtros e ordenação, desfazer/refazer e modo
    Visualizar. Até 4.000 entradas diferentes por binder.
-   **"Adicionar ao Binder"** no detalhe da carta (catálogo, editor de
    deck e editor do binder), com "No Binder: N".
-   **Valor de referência** sempre à vista (cabeçalho do editor e
    cartão da lista), pelo preço de mercado do TCGplayer da edição e do
    acabamento de cada entrada; a condição não altera o valor; cópias
    sem preço contadas à parte.
-   **Preço do Curio Foil:** o TCGplayer lista cada Curio como produto
    à parte (`(Curio Foil)` e `(Interference Curio Foil)`); o snapshot de
    preços passa ao esquema 2 com essas variantes e, para a futura wantlist para lojas, o
    nome do produto e o grupo de cada edição.
-   **Exportar e importar:** texto próprio e CSV (UTF-8 com BOM,
    separador por idioma, proteção contra fórmulas; com os ids oficiais,
    serve de backup), importação de texto/CSV com prévia e escolha nas
    linhas ambíguas ou não reconhecidas.
-   **Conta:** binders sincronizam como decks e wantlists. **Exige a
    migração `20261203000000_user_records_binder.sql` aplicada no
    Supabase antes do deploy** (`docs/ACCOUNTS.md` §11).
-   Link "Binders" só na navegação do desktop (a barra do celular será
    reformulada à parte); no celular, `#/binders` e a página inicial.
-   Cabeçalho de 760--979 px: links com menos respiro e o status do
    catálogo com reticências, para caber em uma linha com o link novo.

## 0.14.5 (2026-12-02)

-   **Editores em telas pequenas e baixas (800×600, 768×576):**
    o estado "Salvo" do deck, da wantlist e da tierlist deixa de ocupar
    uma linha própria entre 600 e 959 px (o conteúdo sobe ~50 px); em
    telas com até 700 px de altura, as faixas vazias da tierlist são
    mais baixas e, no torneio, a arte do Champion e as folgas do topo
    encolhem (a seção "Lista usada" passa a aparecer sem rolar).
    Conferido por `e2e` de tierlists, torneios, wantlist, decks,
    responsividade e acessibilidade.

## 0.14.4 (2026-12-02)

-   **Telas 4:3 pequenas (800×600, 768×576):** entre 760 e 979 px o
    cabeçalho fixo quebrava em duas linhas e ocupava ~20% da altura;
    agora cabe em uma linha (marca só com o emblema, o nome segue para
    leitores de tela). Conferido sem rolagem horizontal em 760×570,
    768×576, 800×600, 1024×768, 1280×960 e 1600×1200 (início, editor,
    decks, catálogo, wantlists, tierlists e torneios).

## 0.14.3 (2026-12-02)

Domínio próprio: o site passa a ter o endereço oficial https://archivist.moe.

-   **Endereço oficial:** `og:url` e `og:image`, páginas de privacidade
    e termos, README e SECURITY apontam para `archivist.moe`; o padrão
    de `PRICES_FALLBACK_URL` passa a `https://archivist.moe/api/prices`
    (o override por variável continua).
-   **Docs:** `DEPLOYMENT.md` e `ACCOUNTS.md` com os novos endereços
    (Site URL, Redirect URLs, origens e domínios do Google).
-   **Exportar todos os decks:** botão na lista de decks que baixa um
    arquivo de texto com um código de deck por linha (cada deck inteiro:
    zonas, edições, nome e formato). Em Importar decklist, colar ou abrir
    esse arquivo mostra "N decks encontrados" e importa todos como decks
    novos. Não leva pastas, tags, notas, versões salvas nem favoritos
    (limite de 200 KB por arquivo).
-   **Aviso no endereço antigo:** quem abre `archivist-ga.vercel.app`
    vê uma faixa pedindo que, sem conta, exporte os decks antes de
    mudar (os decks locais não passam para o novo endereço).
-   **Sem redirecionamento** do `archivist-ga.vercel.app`, que continua
    no ar: IndexedDB e service worker são por origem.

## 0.14.2 (2026-11-29)

Correção de segurança: o servidor deixa de confiar no que o navegador grava.

-   **Validação no banco:** decks, wantlists, tierlists e torneios
    gravados na conta passam por formato e tetos de sanidade (ids de
    carta oficiais, até 99 cópias por carta numa zona, até 500 cartas
    diferentes por zona, notas até 10.000 caracteres, entre outros), e
    cada conta tem até 20 MB. Exige a migração
    `20261129000000_server_side_validation.sql`, aplicada **antes** do
    deploy (`docs/ACCOUNTS.md` §10.4). Aplicada e verificada em
    produção: 25 de 25 casos ok.
-   **No app:** os mesmos tetos ao ler o que está salvo (registro fora
    deles vira "ilegível", sem perda) e ao editar e importar. Um item
    recusado pela nuvem fica no navegador e aparece no menu da conta.
-   **Links curtos:** a página `/s/:id` refiltra título e descrição e
    só usa a imagem do próprio link; o banco só aceita código GADB1 e a
    imagem no caminho do link.
-   **Servidor:** relatórios de erro só em JSON e com limite de envios;
    IP de origem só confiado atrás da Vercel; CSP do site restrita ao
    projeto Supabase do site.

## 0.14.1 (2026-11-29)

-   **Painel de administração mais compacto:** os gráficos têm altura
    fixa (antes cresciam junto com a largura do cartão e ocupavam quase
    uma tela cada), os cartões ficam em três colunas no desktop (duas
    em telas médias, uma no celular) e itens sem uso aparecem numa
    linha "Sem uso: …" em vez de barras zeradas. No desktop, a página
    passou de ~3500 px para ~1400 px de altura.

## 0.14.0 (2026-11-28)

-   **Painel de administração (`#/admin`):** página só para o
    mantenedor, somente leitura, com visitas por dia, telas abertas,
    funções usadas (deck criado/importado, exportações, mão de exemplo,
    link curto), público (aparelho, tema, idioma, app instalado, versão),
    contas, itens sincronizados, feedbacks em aberto, erros do navegador
    e idade do catálogo e dos preços. Não há link para ela no app. Quem
    abre é decidido pelo banco: só as contas da tabela `admins` (editável
    apenas pelo SQL Editor do Supabase) recebem os números, mesmo
    chamando a API direto. Só contagens; nenhum e-mail, deck ou texto de
    relato.
-   **Contagens anônimas de uso:** o site passa a enviar eventos de uma
    lista fechada para `POST /api/usage`, que soma totais por dia. Sem
    cookies, sem identificador no aparelho, sem texto livre, e nada é
    medido com "Do Not Track" ou "Global Privacy Control". Visitantes do
    dia são contados com um código que muda todo dia e é apagado em 2
    dias. A Política de Privacidade foi atualizada (seção "Usage
    counts"). `USAGE_ENABLED=false` desliga a coleta.
-   **Antes do deploy:** rodar `20261128000000_usage_and_admin.sql` no
    Supabase e cadastrar o administrador (`docs/ADMIN.md`).

## 0.13.4 (2026-11-28)

-   **Busca com texto gigante não quebra mais a página:** colar
    milhares de caracteres sem espaço na busca do catálogo alargava a
    página (a mensagem de "nenhum resultado" repetia o texto numa linha
    só) e deixava rolar para o lado. A mensagem agora quebra a palavra
    onde precisar, e as caixas de busca do catálogo, dos torneios e das
    tierlists aceitam até 200 caracteres. Teste novo:
    `bun run e2e:long-input`.

## 0.13.3 (2026-11-28)

-   **Rodapé mais discreto:** os créditos e links passaram de seis
    linhas centralizadas para uma faixa fina, em texto menor e apagado,
    alinhada à largura do conteúdo: à esquerda o aviso de projeto de fã
    e a fonte dos dados; à direita lead dev, Privacidade, Termos,
    feedback e versão. Os links ficam na cor do texto e só ganham
    destaque ao passar o mouse ou focar. No celular, centralizado em
    até duas ou três linhas.

## 0.13.2 (2026-11-28)

-   **Torneio como imagem:** "Exportar" no torneio abre na imagem, pronta
    para compartilhar. Mostra o deck com a arte do Champion e o
    retrospecto, uma faixa por rodada com a arte do Champion do
    oponente, os selos de dado, 1º/2º e resultado, e o comentário logo
    abaixo. A altura acompanha o número de rodadas. Chaves para o nome
    do torneio, a decklist, os comentários e os nomes dos oponentes
    (estes desligados por padrão). CSV e texto continuam em "Texto e
    CSV".
-   **Celular:** textos 10% menores, inclusive no cabeçalho e nos menus.
    Só a barra de abas em pílula do rodapé fica do tamanho de antes; os
    campos de texto seguem em 16 px (abaixo disso o iPhone amplia a tela
    ao tocar).

## 0.13.1 (2026-11-28)

Redesign do log de torneios, a partir de referências de layout do mantenedor.

-   Lista com cartões maiores: arte do Champion usado, data, etiquetas
    (formato, local, finalizado), retrospecto e colocação ("5º / 24").
    No celular, "Novo torneio" vira um botão "+" flutuante.
-   Torneio com o deck em destaque (arte grande e retrospecto),
    rodadas em cartões com a arte do Champion do oponente e selos de
    dado, quem começou e resultado, comentário recolhível e uma barra
    fixa com foto da lista, "Adicionar rodada" e exportar.
-   Nova rodada numa folha que sobe de baixo, em duas etapas: o tipo
    (normal, playoff, bye ou no show) e os dados, com Champions em
    carrossel com arte e botões grandes para dado e resultado.
-   **No show** (o oponente não apareceu): conta como vitória e aparece
    à parte, como o bye.
-   **Finalizar torneio**: fica só leitura até reabrir (substitui o
    seletor Editar/Visualizar nesta tela).
-   Os dados do evento (nome, data, local, colocação…) foram para
    "Editar dados do torneio", no menu "⋮".
-   Torneios gravados por esta versão não abrem na 0.13.0 (aparecem
    como "salvos por uma versão mais nova", sem perda).

## 0.13.0 (2026-11-27)

Log pessoal de torneios.

-   Nova área **Torneios**: registre cada torneio (data, formato, local,
    colocação, deck usado) e as rodadas: resultado (vitória, derrota,
    empate ou bye), Champion e deck do oponente, Bo1/Bo3, placar em
    jogos, quem ganhou o dado ou começou o jogo 1 e um comentário.
-   Estatísticas com a fórmula à vista: retrospecto, % de vitórias,
    jogos, por Champion adversário, dado, começar o jogo 1 e Bo1 × Bo3,
    com filtros por período, formato e deck.
-   Lista usada em cada torneio: uma decklist salva (cópia congelada)
    ou uma foto, preparada no aparelho e sem os dados escondidos do
    arquivo.
-   Exportação em CSV e texto; os nomes dos oponentes ficam de fora, a
    não ser que você marque a opção.
-   Tudo é privado; com conta, sincroniza entre aparelhos (as fotos
    numa área privada da conta).
-   No celular, Torneios ocupa o lugar de Tierlists na barra de abas
    (Tierlists continua pela página inicial).

## 0.12.0 (2026-11-27)

Polimento de produto, segunda parte.

-   Excluir deck, wantlist ou tierlist não pede mais confirmação: o item
    some na hora e o aviso oferece "Desfazer" por 8 s. A exclusão só é
    gravada quando o aviso fecha; se a aba fechar antes, nada é apagado.
-   Atalhos de teclado: tecla "?" ou o botão do teclado no cabeçalho
    (desktop) mostram a lista.
-   Busca do catálogo tolerante a erros de digitação: sem resultado
    exato, mostra nomes parecidos e avisa.
-   Estados vazios revistos: deck novo sem a validação aberta mostrando
    erros; wantlists vazias sem botão repetido; catálogo sem resultados
    com dica de grafia.
-   Carregamento mais leve: telas e diálogos pouco usados (tierlists,
    impressão, contador, exportar, versões, mão de exemplo) só baixam
    quando abertos.
-   Erros de produção do site geram um relatório técnico, sem dados
    pessoais, visto só nos registros da hospedagem; política de
    privacidade atualizada.
-   Interno: CSS dividido por área (`src/styles/`), e2e de importar,
    editar, exportar e acessibilidade na CI, `bun.lock` atualizado.

## 0.11.6 (2026-11-27)

-   Microinterações para o site ficar mais agradável de usar, todas
    curtas e desligadas com "reduzir movimento" no sistema: imagens
    das cartas entram em fade ao carregar; a quantidade da carta no
    deck dá um "pulo" ao mudar; cartas novas entram na zona com fade;
    a estrela de favorito dá um "pop"; as barras das estatísticas
    crescem até o valor novo; o selo de validade troca de cor suave;
    "Copiado" aparece com ✓; as cartas da mão de exemplo entram
    distribuídas; botões, chips e seletores afundam um pouco ao
    pressionar.
-   Mais microinterações: cartões das listas (decks, wantlists,
    tierlists, início), cartas da wantlist e da tierlist, versões
    salvas e painéis de preço entram com fade; as abas do diálogo
    Exportar e a troca Deck/Buscar no celular trocam em fade; o balão
    de ajuda aparece suave; os alvos de soltar (zonas do deck e mesa de
    teste) realçam com transição; o total da importação dá um "pulo"
    ao mudar; "Salvando…" → "Salvo" troca em fade.
-   Lista de decks: o filtro "Todos / Favoritos" fica sempre à vista
    quando há decks ("Favoritos (0)" desabilitado sem favoritos). Antes
    ele surgia ao favoritar o primeiro deck e empurrava a lista.

## 0.11.5 (2026-11-27)

-   Vidro nos menus do cabeçalho: o menu de tema ficava só
    transparente, sem desfocar a página atrás. O desfoque do cabeçalho
    passou para uma camada própria, e os menus dentro dele voltam a
    desfocar o conteúdo de verdade.
-   Importar decklist: o resumo ("N cartas serão importadas") e o
    botão Criar/Substituir deck ficam logo abaixo da caixa de texto, na
    coluna da esquerda (fixa na tela no desktop), em vez do fim da
    prévia: não é mais preciso rolar a lista inteira para importar.

## 0.11.4 (2026-11-27)

-   Menu de tema: o botão do cabeçalho que percorria os temas virou um
    menu com todas as opções pelo nome (traduzido), um ícone e a atual
    marcada: Sistema, Claro, Escuro, Nightframe e Automático. A troca
    de tema ganha uma animação curta (o tema novo se revela, com a borda suave, a partir
    do botão), desligada com "reduzir movimento".
    "Sistema" volta a seguir a configuração do aparelho, o que antes
    não tinha como desfazer depois de escolher um tema.
-   Tema Automático: segue o relógio do aparelho --- claro das 7h às
    19h e escuro à noite (Nightframe no celular). Troca sozinho na
    virada, sem recarregar, e aplica o tema certo antes da primeira
    pintura.
-   O tema Midnight passa a se chamar Nightframe, em homenagem à carta
    do jogo. Quem já tinha escolhido o tema continua com ele.

## 0.11.3 (2026-11-26)

-   Créditos: o rodapé passa a mostrar o crédito do lead dev, e as
    páginas de privacidade e termos identificam o mantenedor
    (removido na 1.2.0).

## 0.11.2 (2026-11-24)

-   Cabeçalho no desktop com a marca centralizada (navegação à
    esquerda, idioma, tema e conta à direita); o subtítulo "para Grand
    Archive TCG" saiu da marca.
-   Página inicial para quem já tem decks, wantlists ou tierlists: um
    painel com o que foi alterado por último em cada seção, links para
    ver tudo e atalhos para criar um deck, importar ou explorar o
    catálogo.
-   Nova apresentação para quem chega pela primeira vez: o que é o
    Archivist, Champions do catálogo em leque (sorteados a cada visita,
    com um brilho na cor do elemento e o reflexo foil do catálogo ao
    passar o mouse), os números do catálogo (cartas,
    Champions, coleções e elementos) e um índice de tudo o que o site
    faz, em quatro grupos (Montar, Testar, Compartilhar e Além do
    deck), cada um com a arte de um Champion e links para as seções.
    No fim, um convite para o primeiro deck.
-   Correção: o Contador voltou a aparecer na navegação só no celular
    (no desktop, ele abre pelo endereço).

## 0.11.1 (2026-11-24)

-   Correção: no Firefox e no Safari, o efeito de vidro (desfoque atrás
    do cabeçalho, dos diálogos, dos menus e do contador) não aparecia e
    as superfícies ficavam só transparentes. Agora o desfoque funciona em
    todos os navegadores; com "reduzir transparência" ativado no
    sistema, as superfícies continuam opacas.

## 0.11.0 (2026-11-24)

Revisão de design e usabilidade.

-   Editor de deck: o nome do deck vira o título da tela (dá para
    renomear clicando nele); Exportar fica em destaque e Importar,
    Versões e Para a wantlist foram para o menu "Mais"; o botão de
    recolher o catálogo ocupa menos espaço; zonas vazias (Tokens,
    Maybeboard) ocupam uma linha só; enquanto a imagem carrega, a
    carta mostra o nome.
-   Celular: menos controles antes das cartas no editor, sem menus
    cortados; o detalhe da carta mostra uma imagem menor e o texto logo
    em seguida.
-   Detalhe da carta: tipo, atributos e texto vêm primeiro; "Adicionar a
    uma wantlist" fica recolhido, abaixo do texto.
-   Campos numéricos (como a quantidade da wantlist) com o visual do
    site.
-   Cabeçalho: o status do catálogo virou só o ponto verde (detalhes ao
    passar o mouse); navegação com "Wantlists" e o Contador também no
    computador.
-   Página inicial: quem já tem decks vê uma apresentação compacta e os
    decks recentes logo no topo.
-   Meus decks: ações com ícones; "Organizar" passou a se chamar "Pasta
    e tags". Tierlists vazias sem o botão repetido.
-   Visual mais consistente: títulos de seção e rótulos com o mesmo
    estilo em todas as telas; botões, seletores e grupos de opções com
    as mesmas alturas.

## 0.10.1 (2026-11-24)

-   Correção: criar um link com prévia falhava com "Não foi possível
    salvar o link". Faltava uma permissão no banco; é preciso aplicar a
    migração `20261124000200_shared_links_grants.sql`. Se faltar alguma
    configuração, a tela agora diz que o recurso ainda não está
    disponível.
-   Exportar → Link e código: um só link para compartilhar. Com conta, o
    principal é o link curto com prévia, no visual do site; o link longo
    (sem conta) e o código para embutir ficam recolhidos. Sem conta, o
    link longo continua à vista, com o convite para entrar.

## 0.10.0 (2026-11-24)

-   Link com prévia: com conta, crie em Exportar → Link e código um link
    curto (`/s/…`) que mostra o nome do deck, um resumo e a imagem da
    decklist ao ser colado no Discord, WhatsApp, Telegram ou X. O link
    guarda uma foto do deck; atualize ou revogue quando quiser. Os links
    não são listados nem buscáveis.
-   Código para embutir a imagem com o link em fóruns, blogs e Notion
    (HTML, Markdown e BBCode).
-   "Meus links" no menu da conta, com até 200 links por conta.

## 0.9.0 (2026-11-24)

-   Tierlists: uma seção nova para classificar cartas em tiers. Comece
    com todos os Champions (por nível, elemento e classe) ou com as
    cartas de um filtro, e mova cada carta pelo menu, pelo teclado
    (teclas 1 a 9) ou arrastando, com mouse ou no toque. Tiers com nome
    e cor à sua escolha, desfazer e refazer.
-   Exporte a tierlist como imagem (nos formatos do site) ou texto, e
    compartilhe por link: quem abre pode salvar uma cópia.
-   As tierlists ficam salvas no navegador e sincronizam com a conta.

## 0.8.0 (2026-11-24)

-   Print & Play: "Imprimir proxies" (em Exportar e no menu do deck)
    abre uma página com as cartas em tamanho real, 63 × 88 mm, em grade
    3 × 3 com marcas de corte, em A4 ou Carta. Imprima ou salve em PDF
    pelo navegador. Escolha as zonas, todas as cópias ou uma de cada,
    só as cartas do Proxia's Vault, os versos das dupla-face e escala de
    cinza. Proxies servem para testar o deck e para partidas casuais;
    as cartas do Proxia's Vault (que valem em torneio) saem em cores.
-   Vale também para decks compartilhados por link.

## 0.7.0 (2026-11-24)

-   Mão de exemplo: a mão inicial sai do Spirit nível 0 do deck (7 ou 6
    cartas, ou para a memória, conforme o texto dele), com "Nova mão" e
    "Comprar (próximo turno)" seguindo a regra de quem começa. As regras
    do jogo não têm mulligan.
-   Chances de compra: probabilidade exata de ver cada carta do Main
    Deck na mão inicial e até o turno escolhido, e de ver ao menos 1 a 4
    cartas de um grupo de cartas relevantes que você marca.
-   Mesa de teste: "Abrir mesa" leva a mão para uma tela com o seu lado
    da mesa (field com o Spirit, memória, mão, deck, cemitério,
    banimento e Material Deck). Arraste as cartas ou toque nelas para
    mover, repousar ou ver detalhes; próximo turno compra uma carta. O
    site não confere regras na mesa.
-   Vale no editor e no deck compartilhado, para Standard, Draft e
    Pantheon.

## 0.6.0 (2026-11-24)

-   Agrupar e ordenar a lista do deck: "Agrupar por" tipo, custo,
    elemento, classe, raridade ou coleção, com subtítulo e contagem de
    cópias dentro de cada zona, e "Ordenar por" nome, custo, quantidade,
    raridade ou coleção. Vale em Imagens e Lista, ao editar e ao
    visualizar, e no deck compartilhado; no celular, no botão
    "Organizar lista". A escolha é lembrada neste navegador. O deck e as
    exportações não mudam.
-   Topo do deck mais enxuto: validade, estatísticas e preço numa faixa
    só, com os detalhes abrindo logo abaixo; barra numa linha, com
    Imagens/Lista em ícones, "Organizar" num painel suspenso e as dicas
    de onde vai cada carta e de arrastar num ícone (i). No celular, as
    primeiras cartas já aparecem na primeira tela.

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

-   Preços do TCGplayer (via TCGCSV): preço da edição exibida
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

-   Ajustes a partir de feedbacks (PR #6): busca por tipo,
    classe e subtipo (F02); Sideboard em pontos (F05); menu "Adicionar
    em…" no detalhe da carta (F06); modos Editar / Visualizar (F01);
    wantlist separada em Material Deck e Main Deck (F04).
-   Versão do site no rodapé.

## 0.4.4 (2026-11-19)

-   Contador de dano: fumaça da cor do jogador e vidro (`ea8688e`).

## 0.4.3 (2026-11-19)

-   Contador de dano: cores dos jogadores mais distintas (`0a47499`).

## 0.4.2 (2026-11-19)

-   Tema Midnight (preto puro para telas OLED), padrão escuro no celular
    (`5f7694d`).

## 0.4.1 (2026-11-19)

-   Contador de dano: um toque no botão do meio abre o menu, sem zerar
    (`4123a5f`).

## 0.4.0 (2026-11-19)

-   Contador de dano em `#/counter` (PR #5).

## 0.3.2 (2026-11-19)

-   Catálogo: filtro de coleção/raridade mostra a edição certa (PR #4).

## 0.3.1 (2026-11-19)

-   Formulário de contato: todos os relatos também por e-mail (PR #3).

## 0.3.0 (2026-11-19)

-   Repositório privado, formulário de contato e filtro de palavrões nos
    nomes (PR #2 e `9b7960d`).

## 0.2.5 (2026-11-19)

-   Arrastar e soltar, revisão dos botões e filtro de coleção na
    wantlist (PR #1).

## 0.2.4 (2026-11-19)

-   App instalável, link de compartilhamento, desfazer nas wantlists e
    perfil (`a9ee0cd`).

## 0.2.3 (2026-11-18)

-   Página inicial, exclusão de conta, limite de gravações e revisão de
    segurança (`fc65614`).

## 0.2.2 (2026-11-18)

-   Política de privacidade e termos de serviço (`6be7951`).

## 0.2.1 (2026-11-18)

-   Contas: aceita o URL da API REST do Supabase (`2e5cd32`).

## 0.2.0 (2026-11-18)

-   Contas opcionais (Google/Discord) e sincronização de decks e
    wantlists (`37c72de`).

## 0.1.2 (2026-11-18)

-   Cabeçalho: "Archivist" alinhado com o ícone e a navegação
    (`29268f4`).

## 0.1.1 (2026-11-18)

-   Visual: prévia do link, foil, transições, barra de abas e botão de
    adicionar (`21cca82`).

## 0.1.0 (2026-11-18)

-   Primeira publicação como Archivist (`2253d6e`): etapas iniciais
    (catálogo, decks, validação, importação/exportação, estatísticas,
    organização, identidade visual, idiomas, conforto de uso e
    wantlist).
