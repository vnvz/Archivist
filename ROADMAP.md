# Roadmap --- Grand Archive TCG Deckbuilder

Este roadmap organiza o desenvolvimento em etapas incrementais. A ordem
sugerida prioriza primeiro uma base funcional e confiável, depois os
recursos avançados.

## Como atualizar este roadmap

-   Marque uma tarefa como concluída somente após implementação e
    verificação.
-   Registre decisões e bloqueios relevantes.
-   Não avance uma etapa deixando defeitos críticos conhecidos nas
    funcionalidades fundamentais.
-   Ajuste prioridades conforme o aprendizado obtido durante o
    desenvolvimento.
-   Mantenha este arquivo sincronizado com o estado real do repositório.

## Visão geral das fases

  -----------------------------------------------------------------------
  Fase                    Objetivo                Prioridade
  ----------------------- ----------------------- -----------------------
  0                       Inspeção, planejamento  Essencial
                          e fundação técnica      

  1                       Integração com a API e  Essencial
                          catálogo de cartas      

  2                       Pesquisa e visualização Essencial
                          de cartas               

  3                       Criação, edição e       Essencial
                          persistência de decks   

  4                       Categorias e validação  Essencial
                          de decks                

  5                       Importação e exportação Alta

  6                       Estatísticas e análise  Alta

  7                       Experiência avançada e  Média
                          compartilhamento        

  8                       Qualidade, otimização e Essencial antes do
                          publicação              lançamento
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## Fase 0 --- Inspeção e fundação técnica

**Objetivo:** entender o estado atual do repositório e estabelecer uma
base de desenvolvimento sustentável.

-   [x] Inspecionar a estrutura, tecnologias e dependências existentes.
    *(2026-11-13: repositório continha apenas `CLAUDE.md` e
    `ROADMAP.md`; sem código, stack ou git.)*
-   [x] Identificar comandos de instalação, desenvolvimento, testes,
    lint, type-check e build. *(Definidos: ver `README.md`.)*
-   [x] Registrar a arquitetura atual e os principais pontos de entrada.
    *(`docs/ARCHITECTURE.md`.)*
-   [x] Definir ou documentar a arquitetura de módulos. *(Bun workspaces:
    `apps/web`, `packages/core`, `packages/gatcg-api`.)*
-   [x] Definir convenções de código, tipagem e nomenclatura.
    *(`docs/ARCHITECTURE.md` §6.)*
-   [x] Configurar verificações automatizadas disponíveis na stack.
    *(Configuradas: `bun test`, `tsc`, ESLint, Prettier, `vite build`,
    agregadas em `bun run check`. Executados até agora: `bun test`
    (39 testes ok), type-check de `core` e `gatcg-api`, bundle e
    renderização do app em navegador headless. 2026-11-13: primeira
    execução de `bun run check` pelo usuário falhou no type-check
    (`typeof fetch` do Bun exige `fetch.preconnect`); corrigido com um
    tipo `FetchFn` próprio. 2026-11-13: `bun run check` completo
    passou na máquina do usuário (type-check, lint, formatação, testes
    e build) e o app abriu com `bun run dev`.)*
-   [x] Criar ou revisar o README com instruções para executar o
    projeto.
-   [x] Criar a estrutura de documentação em `docs/`.
-   [x] Definir os critérios mínimos de qualidade para cada entrega.
    *(`docs/ARCHITECTURE.md` §7.)*

**Critério de conclusão:** qualquer pessoa com o ambiente necessário
consegue instalar, executar e verificar o projeto seguindo a
documentação.

## Fase 1 --- Integração com a API oficial

**Objetivo:** obter os dados oficiais das cartas de forma confiável.

Referência: https://api-docs.gatcg.com/

-   [x] Estudar a documentação e identificar os endpoints necessários.
-   [x] Confirmar os modelos de resposta e os identificadores oficiais.
    *(Com respostas reais; divergências das docs registradas.)*
-   [x] Implementar uma camada de serviço para comunicação com a API.
    *(`packages/gatcg-api`.)*
-   [x] Implementar tipagem dos dados recebidos. *(DTOs + validação em
    tempo de execução + mapeamento para o domínio.)*
-   [x] Implementar tratamento de timeout, erros HTTP e respostas
    inválidas.
-   [x] Implementar cache e estratégia de atualização. *(Servidor
    Elysia sincroniza e guarda o snapshot; navegador guarda em
    IndexedDB e só baixa quando a versão muda. Ver
    `docs/API-INTEGRATION.md` §5.)*
-   [x] Criar o servidor Elysia (`apps/server`) com `/api/health`,
    `/api/catalog/meta` e `/api/catalog` (ETag, gzip, 503 enquanto
    sincroniza).
-   [x] Exibir no app o estado do catálogo (carregando, atualizado,
    modo offline, erro com nova tentativa).
-   [x] Avaliar paginação, limites e volume de dados. *(2.535 cartas,
    51 páginas, ~47 s para carga completa.)*
-   [x] Identificar como obter e armazenar as imagens oficiais.
    *(`/cards/images/{edition}.jpg`, CORS `*`; URL montada a partir de
    `snapshot.source.baseUrl`; cache HTTP do navegador (4 h) e
    carregamento sob demanda. Service Worker avaliado na Fase 8.)*
-   [x] Criar testes para transformação e tratamento dos dados.
-   [x] Documentar endpoints e decisões em `docs/API-INTEGRATION.md`.

**Critério de conclusão:** a aplicação consegue consultar e apresentar
dados reais da API, tratando falhas sem quebrar a experiência.

## Fase 2 --- Catálogo, pesquisa e visualização de cartas

**Objetivo:** permitir localizar e consultar cartas com rapidez.

-   [x] Criar a tela ou área de catálogo.
-   [x] Implementar pesquisa por nome. *(Ignora maiúsculas, acentos e
    apóstrofos tipográficos; opção de buscar também no texto da carta.)*
-   [x] Implementar filtros com base nos campos realmente disponíveis na
    API. *(Tipo, elemento, classe, tipo e valor de custo, raridade e
    coleção de qualquer edição, ocultar banidas por formato. Opções e
    rótulos vindos de `/option/search`.)*
-   [x] Permitir combinar filtros. *(OU dentro do grupo, E entre
    grupos — mesma lógica padrão da API.)*
-   [x] Implementar ordenação. *(Nome, custo, nível, poder, vida,
    raridade, coleção; crescente/decrescente; valores ausentes no fim.)*
-   [x] Exibir imagens oficiais e informações relevantes.
    *(2026-11-13, verificado na máquina do usuário com navegador
    headless (Edge): imagens reais 500×700 de `api.gatcg.com` na grade
    e no detalhe, sem substitutos nem erros de rede.)*
-   [x] Implementar visualização ampliada/detalhada da carta.
    *(Diálogo com imagem, tipos, stats, texto, texto impresso quando
    difere, flavor, limitações por formato, rulings, edições e verso
    de cartas dupla-face.)*
-   [x] Implementar estados de carregamento, erro e resultado vazio.
    *(Inclui novas tentativas automáticas enquanto o servidor faz a
    primeira sincronização: a cada 5 s, até 24 vezes.)*
-   [x] Otimizar carregamento de imagens e listas. *(Busca em memória
    com `useDeferredValue`; grade incremental de 60 em 60 com rolagem
    infinita e botão; imagens `loading="lazy"` com proporção
    reservada.)*
-   [x] Verificar usabilidade com coleções extensas. *(2026-11-13,
    catálogo completo (2.535 cartas): grade em ~0,3 s sem cache e
    ~0,16 s com cache; nenhuma tarefa longa (>200 ms) ao digitar;
    rolagem incremental alcança todas as 2.535 cartas (~10 mil nós
    DOM, sem travamentos). Filtros combinados, ordenação, diálogo (Esc,
    clique fora, botão Fechar, teclado, verso de dupla-face), layout
    sem rolagem horizontal em 360, 390 e 768 px, estados de
    carregamento, vazio, erro, modo offline e nova tentativa
    automática (503 simulado) verificados — 44 verificações
    automatizadas, todas aprovadas.)*

**Critério de conclusão:** o usuário consegue localizar uma carta e
consultar suas informações sem atrasos ou navegação desnecessária.

## Fase 3 --- Gerenciamento básico de decks

**Objetivo:** entregar o fluxo principal de criação e edição.

-   [x] Criar a estrutura de dados do deck. *(Esquema v2 com
    `revision`, migração 1→2, uma entrada por carta em cada zona;
    operações puras em `core/domain/deck-ops.ts`, com testes.)*
-   [x] Criar a tela de listagem de decks. *(Contagens por zona,
    formato, data; decks ilegíveis exibidos, nunca descartados.)*
-   [x] Criar, renomear, duplicar e excluir decks. *(Exclusão com
    confirmação; formato escolhido na criação.)*
-   [x] Criar a interface de edição. *(Catálogo embutido ao lado do
    deck; abas Buscar/Deck no celular.)*
-   [x] Adicionar cartas ao deck a partir da pesquisa. *(Botão + na
    grade e "Adicionar" no detalhe. Destino "Deck" usa o ruleset
    oficial: Champions/Regalias no Material, Boons na zona Pantheon,
    demais no Main; Sideboard/Maybeboard por escolha explícita.)*
-   [x] Exibir o deck com as imagens das cartas, separado por zona.
    *(Cópias empilhadas com quantidade; lista compacta opcional.)*
-   [x] Trocar a versão (edição/arte) de uma carta do deck. *(No
    detalhe aberto pelo deck: a edição em uso é marcada "no deck" e a
    selecionada pode ser aplicada à entrada daquela zona; grava
    `editionId`. Pedido do usuário em 2026-11-13; 6 verificações e2e.)*
-   [x] Remover cartas e alterar quantidades.
-   [x] Implementar movimentação de cartas entre categorias. *(1 cópia
    ou todas; soma no destino.)*
-   [x] Implementar persistência local ou a solução definida para o
    projeto. *(IndexedDB `ga-deckbuilder-user`, separado do cache.)*
-   [x] Garantir recuperação dos decks ao reabrir a aplicação.
    *(Também sem catálogo, pelo `nameSnapshot`.)*
-   [x] Tratar falhas de salvamento e alterações pendentes.
    *(Salvamento automático com indicador, novas tentativas, aviso ao
    fechar, conflito entre abas com escolha do usuário.)*

*Verificação (2026-11-13): 151 testes no `bun run check` (operações,
esquema/migração, elegibilidade de zona pelo ruleset, repositório
IndexedDB real via `fake-indexeddb`, salvamento automático) e 66
verificações ponta a ponta em navegador headless (`bun run e2e:decks`),
incluindo destino automático, deck em imagens, recarregar a página, uso
sem catálogo, falha de gravação simulada, duas abas e celular.*

**Critério de conclusão:** o usuário consegue criar, editar, salvar,
fechar e reabrir um deck sem perder sua composição.

## Fase 4 --- Categorias e validação de regras

**Objetivo:** representar corretamente a estrutura de decks de Grand
Archive.

### Categorias

-   [x] Implementar Main Deck. *(Fase 3)*
-   [x] Implementar Material Deck. *(Fase 3)*
-   [x] Implementar Sideboard. *(Fase 3)*
-   [x] Implementar Maybeboard. *(Fase 3; marcado na interface como
    lista pessoal fora da legalidade.)*
-   [x] Implementar a categoria Tokens. *(2026-11-13, pedido do
    usuário: TOKEN, MASTERY e STATUS; fora da legalidade e das
    exportações competitivas por padrão; esquema de deck v3 com
    migração. Verificado por testes unitários e e2e.)*
-   [x] Exibir contagem individual por categoria. *(Editor e lista.)*
-   [x] Permitir movimentação de cartas entre todas as categorias.
    *(Inclui Pantheon em decks Pantheon.)*
-   [x] Garantir que Maybeboard não seja incluído na legalidade do deck.
    *(Nem Tokens; testado, inclusive com carta banida no Maybeboard.)*

### Validação

-   [x] Identificar as regras oficiais vigentes e suas fontes.
    *(Ruleset do validador oficial do Omnidex + legalidade da API.)*
-   [x] Identificar formatos de jogo que serão suportados inicialmente.
    *(Standard, Draft e Pantheon.)*
-   [x] Implementar validação isolada da interface.
    *(`core/rules/validate-deck.ts`, interpreta o ruleset em JSON.)*
-   [x] Implementar limites e requisitos confirmados para cada formato.
    *(Total por zona, cópias por nome somando o sideboard, pontos do
    sideboard, Champion Spirit nível 0, Divine Relic, Boons do
    Pantheon e bônus da Proxia, banidas, zonas permitidas.)*
-   [x] Implementar avisos e erros com explicações claras.
    *(Painel no editor citando regra e cartas; selos "banida" e
    "cópias acima do limite"; status na lista de decks.)*
-   [x] Diferenciar deck válido, inválido e validação incompleta.
-   [x] Criar testes para casos válidos e inválidos. *(26 decklists
    conferidas no validador oficial como oráculo + casos de lacuna.)*
-   [x] Documentar as regras implementadas em `docs/GAME-RULES.md` e
    `docs/DECK-VALIDATION.md`.

**Critério de conclusão:** o deckbuilder valida corretamente as regras
documentadas para os formatos suportados e não apresenta como legal um
deck cuja validação esteja incompleta.

## Fase 5 --- Importação e exportação de decklists

**Objetivo:** permitir intercâmbio de listas entre o deckbuilder e
outras ferramentas, além de facilitar o compartilhamento.

### Arquitetura

-   [x] Criar uma camada independente para importadores e exportadores.
    *(`core/interchange`.)*
-   [x] Separar o modelo interno do deck dos formatos externos.
-   [x] Definir como cada formato representa categorias, quantidades e
    identificadores. *(`docs/IMPORT-EXPORT.md`.)*
-   [x] Criar testes com exemplos reais de entrada e saída.

### Exportação Omnidex

-   [x] Pesquisar e confirmar a especificação oficial e vigente de
    decklists do Omnidex. *(Confirmada contra o validador oficial
    `POST /omnidex/decklist-validator`; ver `docs/IMPORT-EXPORT.md`.)*
-   [x] Obter exemplos válidos de decklists aceitas pelo Omnidex.
    *(2026-11-13: o usuário confirmou que a decklist de exemplo, no
    formato de texto com seções `#`, é aceita pela importação do
    Omnidex. Fixture: `packages/core/test/fixtures/omnidex/`.)*
-   [x] Confirmar se o formato utiliza nomes, IDs, códigos de cartas ou
    outra estrutura. *(Nomes.)*
-   [x] Confirmar como são representados Main Deck, Material Deck e
    Sideboard. *(`# Material Deck`, `# Main Deck`, `# Sideboard`.)*
-   [x] Identificar limitações para Maybeboard. *(Não suportado; seção
    ignorada em silêncio pelo validador.)*
-   [x] Implementar exportação compatível com a especificação
    confirmada.
-   [x] Testar a saída por importação no Omnidex, se o fluxo permitir.
    *(Formato confirmado pelo usuário; a saída das 26 decklists do
    oráculo recebe do validador oficial o mesmo resultado do original.)*
-   [x] Documentar compatibilidade, limitações e exemplos em
    `docs/IMPORT-EXPORT.md`.

**Importante:** não implementar um formato presumido. A compatibilidade
só deve ser considerada concluída após validação prática ou por testes
contra exemplos oficiais confiáveis.

### Outros formatos

-   [x] ~~Implementar exportação em texto simples.~~ *(Substituída pelo
    código do deck, decisão do usuário em 2026-11-13; o texto do
    Omnidex já é legível.)*
-   [x] Implementar exportação em formato estruturado para
    backup/intercâmbio. *(Código do deck `GADB1`, com importação.)*
-   [x] Definir opções para incluir ou excluir categorias.
-   [x] Garantir que Maybeboard seja excluído por padrão em exportações
    competitivas.
-   [x] Informar quando o formato escolhido não suportar alguma
    categoria.

### Exportação para imagem

-   [x] Definir layouts de imagem para compartilhamento. *(Referências
    do usuário: 9:16, 4:5, 1:1, 16:9.)*
-   [x] Incluir nome do deck e categorias selecionadas.
-   [x] Exibir nome e quantidade de cada carta.
-   [x] Utilizar imagens oficiais quando disponíveis e apropriadas.
-   [x] Permitir selecionar quais categorias serão exibidas.
-   [x] Definir dimensões e proporções adequadas para compartilhamento
    digital.
-   [x] Garantir legibilidade em telas menores. *(Aviso quando as
    cartas ficam pequenas; diálogo sem rolagem horizontal no celular.)*
-   [x] Evitar cortes, distorções e conteúdo omitido silenciosamente.
-   [x] Implementar geração e download de um arquivo de imagem.
-   [x] Testar a exportação nos navegadores suportados. *(Edge nos
    testes; Firefox e Safari conferidos pelo usuário em 2026-11-27.)*
-   [x] Qualidade das imagens (2026-11-24, versão 0.5.4;
    `docs/IMPORT-EXPORT.md` §4): exportação sempre em 2× (decisão do
    usuário), cartas reduzidas em etapas com suavização alta (sem
    serrilhado) e arte do cabeçalho desfocada de propósito; cartões das
    listas de decks e wantlists com a arte recortada sem `transform`
    (pixelava) e redesenhada com filtro cúbico em telas de alta
    densidade; a primeira versão (carta sobre a arte desfocada) foi
    descartada pelo usuário por ficar menos bonita. Verificado com testes de
    `planDownscale`, comparação antes/depois em 100% nos 4 formatos × 2
    temas (deck de 64 cartas distintas), DPR 1–3 na lista e e2e
    (`export`, `wantlist`, `decks`, `a11y`, `responsive`). Firefox
    conferido pelo usuário em 2026-11-27.

### Importação

-   [x] Identificar formatos de entrada prioritários. *(Texto do
    Omnidex, pedido do usuário em 2026-11-13; JSON virá com o backup.)*
-   [x] Implementar leitura e validação do arquivo ou texto. *(Colar
    texto ou abrir `.txt`; erros por linha.)*
-   [x] Resolver cartas por identificadores oficiais sempre que
    possível. *(O formato do Omnidex usa nomes; cada nome é
    resolvido para o `uuid` oficial no catálogo local.)*
-   [x] Apresentar prévia antes de salvar.
-   [x] Tratar nomes ambíguos e cartas não reconhecidas. *(Escolha
    explícita; sugestões de nomes parecidos; nada é escolhido ou
    descartado em silêncio.)*
-   [x] Preservar categorias quando suportadas pelo formato.
-   [x] Testar listas incompletas, inválidas e com dados duplicados.
    *(Testes unitários com a decklist real e 19 verificações e2e.)*
-   [x] Importar substituindo o conteúdo de um deck existente.
    *(Destino na importação ou "Importar" no editor; confirmação.)*
-   [x] Importar o código do deck (substitui o JSON de backup).

**Critério de conclusão:** o usuário consegue exportar decks em texto,
formato Omnidex validado, formato estruturado e imagem; consegue
importar os formatos definidos pelo escopo sem perda silenciosa de
informações.

## Fase 6 --- Estatísticas e análise

**Objetivo:** oferecer ferramentas para compreender a composição do
deck.

-   [x] Exibir quantidade de cartas por categoria.
-   [x] Exibir curva/distribuição de custos. *(Indica se é custo de
    memória ou de reserva; custo médio; cartas sem custo informadas.)*
-   [x] Exibir distribuição por elemento.
-   [x] Exibir distribuição por tipo.
-   [x] Exibir distribuição por raridade. *(Pela edição escolhida de
    cada carta, ou a padrão.)*
-   [x] Exibir quantidade de cópias por carta.
-   [x] Atualizar estatísticas automaticamente após alterações.
-   [x] Permitir identificar quais categorias são consideradas em cada
    métrica. *(Uma zona por vez, escolhida e nomeada no painel.)*
-   [x] Verificar a consistência dos cálculos com decks de teste.
    *(`deck-stats.test.ts` com a decklist real e `bun run e2e:stats`.)*
-   [x] Extra: contagem de Floating Memory (palavra-chave no texto
    oficial; condicionais indicadas, não avaliadas).

**Critério de conclusão:** as estatísticas refletem a composição atual e
não misturam categorias indevidamente.

## Fase 7 --- Organização e compartilhamento avançados

**Objetivo:** melhorar o gerenciamento de decks e a colaboração.

-   [x] Implementar favoritos. *(Esquema v4 com `favorite`; estrela
    na lista, favoritos no topo e filtro "Favoritos"; não muda a data
    de alteração; cópias não herdam.)*
-   [x] Avaliar organização por pastas, tags ou categorias
    personalizadas. *(Pastas e tags, decisão do usuário: uma pasta por
    deck, várias tags; filtros combináveis na lista; diálogo
    "Organizar".)*
-   [x] Implementar histórico ou versões de decks. *(Versões manuais,
    decisão do usuário: "Salvar versão" no editor; restaurar com
    confirmação; até 50 por deck.)*
-   [x] Permitir comparar duas versões de uma lista. *(Versão × deck
    atual ou versão × versão, por zona e carta.)*
-   [x] Implementar compartilhamento por URL (2026-11-19): o deck
    vai inteiro no link (`#/share/<código>`), sem servidor nem conta;
    quem abre vê o deck só para leitura e pode salvar uma cópia.
    `docs/IMPORT-EXPORT.md` §3.1.
-   [x] ~~Avaliar coleção pessoal de cartas.~~ *(Descartado pelo
    usuário em 2026-11-14: o produto é só um deckbuilder.)*
-   [x] ~~Avaliar indicação de cartas faltantes para completar um
    deck.~~ *(Depende da coleção pessoal; descartado junto.)*
-   [x] Avaliar integração com outras ferramentas, respeitando formatos
    e APIs documentados. *(Omnidex: importação/exportação de texto
    conferida no validador oficial. Nenhuma outra ferramenta com
    formato documentado identificada.)*

**Critério de conclusão:** recursos avançados não comprometem o fluxo
básico nem a performance do deckbuilder.

## Fase 8 --- Qualidade, otimização e publicação

**Objetivo:** preparar uma versão estável para uso.

-   [x] Revisar acessibilidade e navegação por teclado. *(axe-core
    WCAG 2.1 A/AA, temas claro e escuro: zero violações após corrigir
    contraste e o link "Pular para o conteúdo". `docs/QUALITY.md` §3.)*
-   [x] Revisar responsividade em desktop, tablet e dispositivos móveis.
    *(`e2e:responsive`: 360, 768, 1024 e 1366 px.)*
-   [x] Medir e otimizar carregamento inicial. *(`bun run perf`;
    imagens só perto da tela: celular 4,0 → 2,1 MB.)*
-   [x] Revisar consumo de memória e renderizações. *(Heap ~22 MB com o
    catálogo; prévia de 11.000 linhas em ~250 ms.)*
-   [x] Revisar cache e comportamento offline/degradação em falhas da
    API. *(Catálogo no IndexedDB + ETag/304; modo offline e erro sem
    cache cobertos em `e2e:catalog`. App sem service worker: abrir o
    site sem rede ainda depende do cache HTTP do navegador.)*
-   [x] Executar testes de regressão. *(Todos os e2e também contra o
    build de produção com CSP.)*
-   [x] Verificar erros de console e falhas de rede. *(Os e2e falham com
    qualquer erro de console ou de rede.)*
-   [x] Revisar segurança e exposição de dados. *(CSP e cabeçalhos,
    entrega de arquivos protegida, limite de importação, `bun audit`;
    `docs/QUALITY.md` §4.)*
-   [x] Revisar documentação de instalação e uso. *(README.)*
-   [x] Definir estratégia de build e publicação. *(`docs/DEPLOYMENT.md`:
    um serviço ou frontend + API; provedor ainda não escolhido.)*
-   [x] Validar o fluxo completo com decks reais de teste. *(Decklist
    Silvie em todos os fluxos.)*
-   [x] Testar em Firefox e Safari. *(Conferido à mão pelo usuário em
    2026-11-19, sem problemas aparentes.)*
-   [x] Publicar em uma URL própria. *(Publicado em 2026-11-18 em
    https://archivist-ga.vercel.app/ — Vercel, plano gratuito; o
    endereço inicial, ga-deckbuilder.vercel.app, redireciona para ele.
    Build estático com catálogo gerado no deploy; todos os e2e
    passaram contra a URL publicada. Atualização diária via GitHub
    Actions depende do secret `VERCEL_DEPLOY_HOOK_URL`.)*

**Critério de conclusão:** a aplicação está documentada, testada e
estável nos navegadores definidos como suportados.

## Fase 9 --- Identidade visual

**Objetivo:** um tema mais agradável, sem perder leveza nem
acessibilidade.

-   [x] Tema "Arquivo noturno": novos tokens de cor, sombras e raios
    (escuro padrão; claro revisado). *(Escolhido pelo usuário em
    2026-11-14.)*
-   [x] Botão claro/escuro no cabeçalho, lembrado no navegador; sem
    escolha, segue o sistema.
-   [x] Lista de decks com a arte do Champion, formato e validade em
    selos, e ações em botões.
-   [x] Polimento geral: cabeçalho com emblema, botões, campos, chips,
    seletores, diálogos e estados de foco/hover.
-   [x] Fonte própria nos títulos (Cinzel, ~26 KB, servida pelo site).
-   [x] Verificado: `bun run check`, todos os e2e (também contra o
    build de produção com CSP), axe nos dois temas.
-   [x] Toques de vidro inspirados no Liquid Glass (pedido do usuário
    em 2026-11-18), mínimos: fundo dos diálogos desfocado, diálogos
    com véu translúcido, menu "Mais" e aviso de "Desfazer" em vidro,
    e brilho especular no topo de diálogos, botões e moldura da
    carta. Opaco sem suporte a `backdrop-filter` ou com "reduzir
    transparência" no sistema. Tokens `--glass-*` em `theme.css`.
-   [x] Segunda rodada de vidro (2026-11-18): cabeçalho fixo no topo
    no desktop, em vidro (o conteúdo passa desfocado; painéis fixos
    ao rolar começam abaixo dele via `--header-h`); navegação e
    seletores segmentados em "cápsula" com lente no item ativo;
    botões em pílula; painéis levemente translúcidos com filete de
    luz; brilho ambiente fixo no fundo. No celular o cabeçalho
    continua rolando junto.
-   [x] Novo nome: **Archivist** (decisão do usuário em 2026-11-18;
    antes "Grand Archive Deckbuilder"), com o subtítulo "for Grand
    Archive TCG" no cabeçalho em telas largas. Mudam o cabeçalho, o
    título da aba e o rodapé das imagens; nomes internos (pacotes
    `@ga-deckbuilder/*`, bancos IndexedDB `ga-deckbuilder-*`), URL
    da Vercel e repositório ficaram de início; depois o usuário
    renomeou o projeto e o repositório para `archivist`/`Archivist` e o
    site passou a `archivist-ga.vercel.app`. Nomes internos e bancos
    continuam iguais, para não perder dados.
-   [x] Animações de abrir e fechar (pedido do usuário em
    2026-11-18): só `opacity`/`transform`, curva de desaceleração
    forte; diálogos (e o fundo), menu "Mais", filtros no celular e
    seções recolhíveis. Abrir: 135–180 ms. Fechar: o mesmo movimento
    ao contrário, 80–110 ms, em CSS (`transition-behavior:
    allow-discrete`, `overlay`, `::details-content`); navegadores sem
    suporte fecham na hora. Todas as transições do site ficaram 10%
    mais rápidas. Desligadas com "reduzir movimento". Nos e2e, o axe
    espera as animações e os testes do menu esperam ele sumir.
-   [x] Rodada visual de 2026-11-18 (pedido do usuário):
    -   Prévia do link (Open Graph, `og.png` 1200×630), favicon em
        vidro e `apple-touch-icon`; geradas por `bun run brand:assets`.
    -   Brilho "foil" nas cartas ao passar o mouse (catálogo e deck),
        mais forte nas raridades altas: suave (C/U), claro (R),
        dourado (SR/UR/PR) e arco-íris holográfico (Collector).
    -   Transição entre telas com a View Transitions API (fade curto;
        imediata sem suporte ou com "reduzir movimento").
    -   Skeleton com brilho enquanto as imagens das cartas carregam.
    -   Cores de elemento como acento: moldura do detalhe da carta e
        brilho/filete do Champion nos cartões de deck.
    -   Tamanho das cartas na grade (pequenas, médias, grandes), lembrado
        no navegador.
    -   Celular: navegação numa barra de abas em vidro no rodapé, com
        ícones; cabeçalho numa linha só.
    -   Botão de adicionar carta redesenhado (referência do usuário,
        `referências/botao_adicionar.png`): de disco dourado sólido de
        40px para uma lente de vidro de 28px (área de toque de 40px);
        dourada com blur real só sob o mouse. Com cópias no deck, vira
        uma cápsula "2 +" no mesmo canto, sem cobrir o custo da carta.
-   [x] Tema Midnight (2026-11-19, pedido do usuário;
    `docs/ARCHITECTURE.md` §5.6): fundo #000000 e superfícies quase
    pretas para telas OLED/AMOLED economizarem bateria, no desktop e no
    celular. É o escuro padrão no celular (sistema escuro, sem escolha
    salva); o botão do cabeçalho passa a percorrer claro → escuro →
    Midnight. Barra do navegador na cor do tema. Verificado:
    `bun run check` (consistência CSS/HTML/script testada) e
    `e2e:a11y` (axe no Midnight; celular em pé e deitado, tablet e
    desktop).
-   [x] Tema pelo horário (2026-11-27, pedido do usuário;
    `docs/ARCHITECTURE.md` §5.6): opção Automático do tema, segue
    o relógio do aparelho (claro das 7h às 19h, escuro à noite,
    Nightframe no celular), troca sozinho na virada. Verificado:
    `bun run check` (horas e query iguais no script de pré-pintura
    testadas).
-   [x] Menu de tema e nome Nightframe (2026-11-27, pedido do usuário;
    `docs/ARCHITECTURE.md` §5.6): o botão de ciclo virou um menu com
    Sistema, Claro, Escuro, Nightframe e Automático; o Midnight passa
    a se chamar Nightframe (id interno mantido). Verificado:
    `bun run check` e `e2e:a11y` (axe com o menu aberto, desktop e
    celular).

## Fase 10 --- Idiomas

**Objetivo:** interface em inglês por padrão, com português disponível.

-   [x] Inglês como idioma padrão e seletor de idioma no cabeçalho, ao
    lado do botão de tema; escolha lembrada no navegador. *(Pedido do
    usuário em 2026-11-14.)*
-   [x] Dicionários tipados (`apps/web/src/i18n/`), sem dependência
    nova; datas e números no formato do idioma.
-   [x] Mensagens do domínio (validação, importação, código do deck,
    avisos de exportação) nos dois idiomas; erros traduzidos pelo
    código.
-   [x] Imagem exportada no idioma da interface.
-   [x] Verificado: `bun run check`, todos os e2e em português e a nova
    `e2e:i18n` em inglês (sem português sobrando, axe, troca de idioma).

------------------------------------------------------------------------

## Fase 11 --- Conforto de uso

**Objetivo:** polir a experiência antes dos testes com usuários.
*(Pedido do usuário em 2026-11-14, a partir de uma auditoria com
capturas de tela no desktop e no celular.)*

-   [x] Desfazer/refazer no editor (botões e Ctrl+Z / Ctrl+Shift+Z /
    Ctrl+Y), com aviso breve "carta adicionada/removida · Desfazer".
-   [x] Celular mais enxuto: cabeçalho de ~170 px para ~105 px, barra
    do editor em duas linhas com menu "Mais" (Importar, Versões,
    Exportar), ordenação e Filtros na mesma linha.
-   [x] Atalhos e título da aba: "/" foca a busca de cartas, Esc limpa;
    a aba do navegador mostra a tela ou o nome do deck.
-   [x] Primeiros passos: boas-vindas na lista vazia, "Deck sem nome"
    como nome padrão, orientação no deck vazio e dica das zonas
    recolhível.
-   [x] Ordem das cartas no editor por prioridade (pedido do usuário em
    2026-11-14): Main/Sideboard por elemento > custo > classe >
    velocidade; Material com Champions por nível (Spirit, 1, 2, 3) e
    depois elemento > classe > custo. Ver `docs/ARCHITECTURE.md` §5.8.
-   [x] Exportação em imagem com a mesma ordem do editor e redesenhada
    no tema do site (fundo grafite e dourado, Cinzel, arte do Champion
    no cabeçalho), com opção de tema escuro ou claro (2026-11-15).
-   [x] Detalhe da carta reorganizado (pedido do usuário em
    2026-11-18). Desktop: à esquerda, parados, a carta com moldura no
    tema (filete dourado duplo), o menu de edições (antes uma lista de
    botões) e as informações curtas (tipo, elemento/classe, custo e
    atributos, restrições por formato lado a lado); à direita, só
    essa coluna rola: adicionar ao deck/wantlist, texto, errata
    impressa, flavor e rulings, com título e "×" sempre visíveis. A
    carta encolhe para caber (mín. 300 px de altura; abaixo disso a
    coluna esquerda rola). Celular: título, carta, edição, informações
    curtas e o resto, numa rolagem só. Verificado nos e2e.
-   [x] Verificado: `bun run check` (262 testes) e todos os e2e no
    `bun run dev` e no build de produção com CSP, incluindo a nova
    `e2e:comfort` (88 verificações) e o axe no celular.

-   [x] Arrastar e soltar no editor (pedido do usuário em
    2026-11-19): do catálogo para qualquer zona (1 cópia) e entre zonas
    (todas as cópias; Shift = uma), com destaque das zonas que aceitam
    a carta e motivo nas bloqueadas. Main ↔ Material é sempre
    bloqueado (também no "Mover…"). API nativa, sem dependência; só
    mouse (teclado e toque seguem pelos botões). Verificado:
    `bun run check` (335 testes) e `e2e:dragdrop` (22 verificações),
    além de `e2e:decks`, `a11y`, `i18n`, `comfort` e `organize` no
    `bun run dev`.

-   [x] Revisão dos botões (pedido do usuário em 2026-11-19): removido
    o "Ver todos os decks" da página inicial (repetia "Seus decks" do
    topo); ações que apareciam como link sublinhado viraram botões
    (voltar nos editores e na importação, limpar busca/filtros,
    limpar texto da importação, tentar de novo o catálogo, comparar/
    restaurar/excluir versões, foto do perfil, abrir wantlist, ações
    do aviso de salvamento); botão "Exportar" adicionado ao deck
    compartilhado por link. Convenção em `docs/ARCHITECTURE.md` §5.6.
    Verificado: `bun run check` e todos os e2e exceto `e2e:pwa` no
    `bun run dev`.
-   [x] Botões novos (pedido do usuário em 2026-11-19): "Novo deck" na
    página inicial quando não há nenhum deck (abre o diálogo de
    criação; com decks continua "Seus decks"); "Duplicar" (abre a
    cópia) e "Excluir" (com confirmação, volta à lista) no menu "Mais"
    do editor. Verificado: `bun run check` e todos os e2e exceto
    `e2e:pwa` no `bun run dev`.

## Fase 12 --- Wantlist

**Objetivo:** guardar e compartilhar listas de cartas procuradas.
*(Pedido do usuário em 2026-11-16. Não reabre a "coleção pessoal",
descartada em 2026-11-14: a wantlist é uma lista de pedidos, sem
controle de cartas possuídas.)*

Decisões do usuário (2026-11-16): várias wantlists com nome; versão
= edição oficial (ou qualquer) + observação livre (foil não vem da
API); imagem no mesmo visual da do deck; texto para copiar; enviar
cartas de um deck; **sem** estatísticas (são do deckbuilder).

-   [x] Modelo e operações no `core` (versão, observação, junção de
    entradas, deck → wantlist pelo maior valor), leitura segura e
    contrato de persistência, com testes.
-   [x] Persistência no mesmo banco dos decks (object store
    `wantlists`, banco versão 2, decks preservados na atualização),
    salvamento automático e conflitos entre abas como nos decks.
-   [x] Seção "Wantlist" no cabeçalho: lista (criar, renomear,
    duplicar, excluir) e editor (busca com "+", versão, observação,
    quantidades, notas).
-   [x] "Adicionar à wantlist" no detalhe da carta: catálogo, editor
    de deck e editor da wantlist.
-   [x] Editor de deck → "Para a wantlist" (zonas, versões opcionais).
-   [x] Exportação: imagem (4 formatos, tema claro/escuro) e texto
    (`docs/IMPORT-EXPORT.md` §5).
-   [x] Celular: navegação com três links; status do catálogo em dia
    vira só o ponto verde para caber.
-   [x] Verificado: `bun run check` (309 testes) e todos os e2e no
    `bun run dev` e no build estático de produção com CSP, incluindo
    a nova `e2e:wantlist` (28 verificações) e o axe nas telas novas.
-   [x] Painel "Raridade" na imagem da wantlist (pedido do usuário em
    2026-11-18; revê a decisão "sem estatísticas" só para a
    raridade): cópias por raridade da versão pedida ou, em "qualquer
    versão", da edição padrão, como nas estatísticas do deck.
    `docs/IMPORT-EXPORT.md` §5.2.
-   [x] Desfazer/refazer no editor da wantlist (2026-11-19, pedido do
    usuário): botões e Ctrl+Z / Ctrl+Shift+Z, com o mesmo motor do
    editor de deck (`lib/edit-history.ts`).
-   [x] Filtro de coleção na exportação da wantlist (2026-11-19,
    feedback de usuários): campo "Coleção" no diálogo, para imagem e
    texto, sem gravar nada. Regras, ordem e escolha da arte em
    `docs/IMPORT-EXPORT.md` §5.3; lógica em
    `core/domain/wantlist-sets.ts`. Verificado: `bun run check` e
    `e2e:wantlist` (41 verificações).
-   [ ] Próximo passo: filtro ou agrupamento por coleção no editor de
    wantlist, reaproveitando as funções de `core/domain/wantlist-sets.ts`.
-   [ ] Em aberto: agrupar coleções da mesma "família" (ex.: DTR com DTR
    1st, DTRSD e DTR Alter) no filtro? A API não informa essa relação;
    exige regra confirmada pelo usuário.

------------------------------------------------------------------------

## Fase 13 --- Contas e sincronização

**Objetivo:** salvar decks e wantlists numa conta e abri-los em outros
dispositivos, sem o projeto guardar senhas. *(Pedido do usuário em
2026-11-18.)*

Decisões do usuário (2026-11-18): login só por provedores (Google e
Discord); Supabase como backend (Auth + Postgres com RLS; site segue
estático na Vercel); conta **opcional** e local-first; no primeiro
login, os dados do navegador sobem para a conta automaticamente.
Funcionamento e configuração: `docs/ACCOUNTS.md`.

-   [x] Motor de sincronização puro em `core/sync` (envio, download,
    exclusão propagada, conflito guardando as duas versões, edição
    vence exclusão, registros ilegíveis intocados, bases por conta),
    com testes.
-   [x] Banco do navegador versão 3 (`syncBases`), decks e wantlists
    preservados na atualização.
-   [x] Tabela `user_records` com RLS, versão controlada pelo banco e
    limites contra abuso (`supabase/migrations/`).
-   [x] Botão de conta no cabeçalho (Entrar → Google/Discord; avatar
    com estado da sincronização; Sincronizar agora; Sair mantendo os
    dados). Cliente do Supabase carregado sob demanda. CSP liberando
    `https://*.supabase.co`.
-   [x] Verificado: `bun run check` e `e2e:account` (19 verificações,
    Supabase simulado na rede do navegador).
-   [x] Configurar o projeto Supabase, Google, Discord e as variáveis
    na Vercel (passo a passo em `docs/ACCOUNTS.md` §3) e conferir o
    login real com os dois provedores (confirmado pelo usuário em
    2026-12-05, com todas as contas, em archivist.moe).
-   [x] Excluir a conta e os dados da nuvem pelo próprio app
    (2026-11-18, pedido do usuário): função `delete_my_account` no
    banco, confirmação explícita, opção de apagar também os dados do
    navegador; política de privacidade atualizada. Requer rodar a
    migração `20261118000100_delete_my_account.sql` no Supabase.
-   [x] Revisão de segurança do repositório público (2026-11-18,
    `docs/QUALITY.md` §4.1): nenhum segredo no código ou histórico;
    erro do login passou a mostrar só mensagens próprias. Login por
    e-mail e senha desativado no Supabase (conferido em 2026-12-05 em
    `/auth/v1/settings`: só Google e Discord ativos).
-   [x] Limite de gravações por conta (300 e 10 MB por minuto) no
    banco, com aviso e retomada automática no app. Requer rodar a
    migração `20261118000200_write_rate_limit.sql` no Supabase.
-   [x] Perfil (2026-11-19): "Conectado com" mostra o provedor do
    último login; foto de perfil opcional, privada (tabela
    `user_profiles`). Requer rodar a migração
    `20261118000300_user_profiles.sql` no Supabase.
-   [x] Política de privacidade e termos de serviço
    (`/privacy.html`, `/terms.html`), exigidos pelo Google.

------------------------------------------------------------------------

## Fase 14 --- Repositório privado, contato e nomes

**Objetivo:** com o repositório do GitHub privado, dar a qualquer
visitante um jeito de reportar problemas e mandar sugestões, e
filtrar palavrões nos nomes escolhidos pelo usuário. *(Pedido do
usuário em 2026-11-19.)*

-   [x] Site sem referências ao repositório (2026-11-19): links das
    páginas de privacidade e termos apontam para o formulário de
    contato; `SECURITY.md` passa a usar o formulário (tipo
    Segurança, por e-mail).
-   [x] Formulário de contato (2026-11-19, `docs/ARCHITECTURE.md`
    §5.11): função da Vercel `/api/feedback` → Supabase (painel);
    todos os relatos também por e-mail ao mantenedor (Resend; no início
    só os de Segurança, ampliado a pedido do usuário). Limite de envios
    por origem sem guardar o IP, campo-armadilha, contexto técnico
    visível e desmarcável, deck anexado só por opção. Atalhos no
    rodapé, nas telas de erro e em `#/feedback`. Verificado:
    `bun run check` e `e2e:feedback` (23 verificações, destino
    simulado).
-   [x] Configurar na Vercel e no Supabase (`docs/DEPLOYMENT.md`
    §2.1: migração `20261119000000_feedback.sql`, chave secreta, sal,
    Resend). Envio real em produção (2026-12-05, autorizado pelo
    usuário): `POST /api/feedback` respondeu 201, que só sai depois de
    gravar no banco (sem a configuração seria 503).
-   [x] E-mail desse envio recebido (confirmado pelo usuário em
    2026-12-05).
-   [x] Filtro de palavrões nos nomes (2026-11-19,
    `docs/DECK-VALIDATION.md` §8): função pura em `core/moderation`
    (inglês e português, contra leetspeak, acentos, letras parecidas,
    repetidas e separadas, sem bloquear palavras que só contêm um
    termo); aviso ao digitar e gravação barrada em deck, wantlist,
    pasta, tag e versão; nomes antigos continuam carregando; exportar
    pede nome aceito; link compartilhado e importação trocam o nome
    sem descartar o deck. Verificado contra os nomes de todas as
    cartas (nenhum bloqueado), `bun run check` e `e2e:names`.

### Correções

-   [x] Catálogo mostrava a arte da edição padrão com filtro de
    coleção (2026-11-19, relatado por usuários; `docs/ARCHITECTURE.md`
    §3.1): coleção e raridade passam a valer para a mesma edição; a
    grade, o detalhe e a ordenação usam a edição exibida (regra comum
    `resolveDisplayEdition`, também usada pela wantlist). Verificado
    com cartas reais (Aesan Protector no SP2), `bun run check`,
    `bun run e2e` e medição de desempenho.

------------------------------------------------------------------------

## Fase 15 --- Ferramentas de mesa

**Objetivo:** ferramentas para usar durante a partida, no celular,
independentes dos decks. *(Pedido do usuário em 2026-11-19.)*

-   [x] Contador de dano para o celular (2026-11-19, pedido do
    usuário; `docs/ARCHITECTURE.md` §5.12): tela cheia em `#/counter`
    para dois jogadores (metade de cima girada), dano de 0 a 99, toque
    ±1 e segurar ±5, indicador flutuante, menu central (zerar, nomes,
    sair), segurar o centro zera com Desfazer, tela sempre acesa (Wake
    Lock), nomes e valores salvos no navegador. Item na barra de abas só
    no celular. Verificado: `bun run check`, `e2e:counter` (celular e
    desktop, axe) e `bun run e2e`. Conferido em celulares reais, em
    partidas, pelo usuário (2026-11-27).

------------------------------------------------------------------------

## Fase 16 --- Ajustes a partir de feedbacks de usuários

**Objetivo:** ajustes pedidos por usuários (IDs F01--F06), especificados
com o produto em 2026-11-19. F03 ficou fora deste pacote.

-   [x] **F02** --- Busca por tipo, classe e subtipo (2026-11-19;
    `docs/ARCHITECTURE.md` §3): o texto da busca também casa com tipos,
    classes e subtipos, por palavra inteira (`ally` traz os Allies, mas
    não casa com "Allysia"); no nome continua valendo trecho de palavra.
    Várias palavras: cada uma no nome ou num desses campos. Na ordem
    padrão, cartas que casam pelo nome vêm primeiro. Limitação: os
    valores vêm da API em inglês, então em português também se busca
    por "ally" (não "aliado"). Verificado com cartas reais e medição
    (< 0,25 ms no catálogo inteiro).
-   [x] **F05** --- Sideboard contado em pontos (2026-11-19;
    `docs/DECK-VALIDATION.md` §5): no Standard o cabeçalho mostra
    `X / 15 pts` (limite lido do ruleset, destaque acima dele), com a
    contagem de cartas num balão que abre também com toque. A soma é a
    mesma função da validação. Draft (sem limite de pontos), Pantheon e
    sem ruleset: contagem de cartas. Regra de validação inalterada.
    Verificado com o deck do validador oficial (20/15), testes do
    `core` e `e2e:ajustes` (desktop e celular).
-   [x] **F06** --- Menu "Adicionar em…" no detalhe da carta
    (2026-11-19; `docs/DECK-VALIDATION.md` §5): ao lado do botão
    principal, um menu com Sideboard e Maybeboard (os destinos que não
    são o do botão). Sideboard bloqueado (tokens/Masteries, Pantheon)
    aparece desativado com o motivo. Mesmo aviso do botão principal; a
    carta continua aberta; navegação por teclado com foco devolvido ao
    botão. Ausente na wantlist. Verificado em `e2e:ajustes`.
-   [x] **F01** --- Modos Editar / Visualizar no deck e na wantlist
    (2026-11-19; `docs/ARCHITECTURE.md` §5.13): Visualizar esconde o
    catálogo e os controles de edição e a lista ocupa o espaço todo.
    Deck vazio (novo) abre em Editar; os demais e a wantlist, no último
    modo usado (preferência única, protegida contra falha do
    armazenamento). Verificado com testes da preferência e
    `e2e:ajustes` (desktop e celular, sem rolagem horizontal).
-   [x] **F04** --- Wantlist separada em Material Deck e Main Deck
    (2026-11-19; `docs/ARCHITECTURE.md` §5.9, `docs/IMPORT-EXPORT.md`
    §5): seção pela mesma regra do deckbuilder (ruleset Standard),
    calculada na exibição e na exportação, sem gravar (decisão de
    2026-11-19: sem mudança de esquema nem migração; aparelhos com a
    versão anterior continuam lendo as wantlists sincronizadas). Carta
    sem classificação certa fica no Main com aviso visível. Contagem por
    seção na tela; texto e imagem exportados com as duas seções.
    Verificado com testes do `core` (110 cartas reais, registro do
    esquema 1, dados corrompidos) e `e2e:ajustes`/`e2e:wantlist`.
-   [x] **Versão do site no rodapé** (2026-11-19; `CHANGELOG.md`,
    `docs/ARCHITECTURE.md` §5.14): beta `0.y.z` (fase nova sobe o
    `y`; melhorias, correções e hotfixes, o `z`) a partir de 0.1.0 na
    primeira publicação; com este pacote, 0.4.5. A 1.0.0 fica para o
    lançamento com domínio próprio.
    Fonte única em `apps/web/package.json`. Verificado com teste de
    formato/CHANGELOG e `e2e:ajustes` (desktop e celular).
-   [x] **Catálogo recolhível** (2026-11-19, versão 0.4.6;
    `docs/ARCHITECTURE.md` §5.15): botão "Recolher catálogo" no topo
    da coluna do catálogo, no deck e na wantlist, a partir de 960 px.
    Recolhido, o catálogo vira uma faixa com "Mostrar catálogo" e a
    lista ganha o espaço, continuando editável; a busca é preservada.
    Escolha lembrada (preferência única, protegida contra falha do
    armazenamento). No celular nada muda (abas). Verificado com testes
    da preferência e `e2e:ajustes` (desktop e celular).

------------------------------------------------------------------------

## Fase 17 --- Preços (TCGplayer)

**Objetivo:** mostrar o preço de mercado das cartas e do deck, pela
edição exibida, com conversão opcional para a moeda local. *(Pedido do
usuário; especificação em `docs/PRICES-SPEC.md`, 2026-11-23.)*
Documentação: `docs/PRICES.md` e `docs/ARCHITECTURE.md` §5.16.

-   [x] Verificações com respostas reais do TCGCSV e do Frankfurter
    (2026-11-23; `docs/PRICES.md` §2): formato de número, nomes,
    raridades, Re:Collection Lite, link do produto e tamanho. Fixtures
    reais registradas.
-   [x] Domínio (`core/prices`): tabela set → grupo do TCGplayer
    (conferida), casamento edição → produto, preço do deck em centavos,
    moeda pela região do idioma. Cobertura medida: **90,7%** das
    edições com preço.
-   [x] `packages/prices-api` (TCGCSV com User-Agent próprio e 100 ms
    entre requisições; Frankfurter v2) e `HttpClient` com cabeçalhos
    extras e `requestText`.
-   [x] Build estático (`build-static-prices.ts`, reescritas no
    `vercel.json`): nunca falha o build; usa o deploy anterior por até
    7 dias.
-   [x] Servidor: `PriceService` e rotas `/api/prices` e
    `/api/prices/meta` (ETag, gzip, 503); `/api/health` com os preços.
-   [x] Web: carga e cache próprios, bloco de preço no detalhe da carta
    (Normal/Foil, menor preço, link, data, balão "não encontrada"),
    painel "Preço do deck" no editor e no deck compartilhado (Tokens e
    Maybeboard fora do total), seletor de moeda lembrado.
-   [x] Balão de informação genérico (`ui/InfoTip.tsx`); Esc passou a
    esconder também o balão aberto pelo foco, sem fechar o diálogo
    (WCAG 1.4.13), inclusive no Sideboard em pontos.
-   [x] Termos de uso: preços como estimativas de terceiros, sem
    garantia. Privacidade: só a moeda entre as preferências locais (sem
    coleta nova).
-   Verificado: `bun run check`, `bun run build:static` com o TCGCSV
    real, `e2e:prices` (desktop, celular, sem `/api/prices`, axe nos três
    temas) contra o build estático e contra `bun run dev`, e todas as
    outras suítes e2e contra o build estático (o `e2e:counter`, que usa
    `waitForFunction` e é barrado pela CSP de produção, contra
    `bun run dev`).
-   [x] Inferência de sets novos (2026-11-24, versão 0.5.1;
    `docs/PRICES.md` §3.1): set do GA fora da tabela é mapeado no build
    para um grupo livre do TCGplayer (ou o do set base, na 1ª edição),
    com aviso e a linha pronta no log. Simulação com os dados reais: 0
    grupos errados. Pensado para .asphodel/cantabile (TCGplayer em
    2026-12-11).
-   [x] Polimento (2026-11-24, versão 0.5.2): preço do detalhe num
    cartão com blocos por acabamento e nota única de conversão; textos
    de todo o site sem detalhes técnicos (`docs/ARCHITECTURE.md` §5.7).
-   [x] Preço na wantlist (2026-11-24, versão 0.5.3, hotfix pedido pelo
    usuário; `docs/PRICES.md` §5): painel "Preço da wantlist" e preço
    unitário em cada carta; "qualquer versão" usa a versão mais barata.
    Fora das exportações. Verificado com testes do `core` (fixtures
    reais) e `e2e:prices`/`e2e:wantlist`.
-   Deploy com preços conferido (2026-12-05: `/api/prices/meta` de
    produção, esquema 2, 4.864 edições); celular real conferido pelo
    usuário (2026-12-05). Pendente: confirmar a inferência quando
    .asphodel/cantabile sair e copiar as linhas para a tabela. Em
    2026-12-05 os sets novos (CBL, PD-SKY, PD-HMO, ReC-SKY, ReC-MST)
    estão como `no-number-match`: grupo ligado, só produtos selados à
    venda; `CBLEVP` segue sem grupo (`PRICES.md` §3).

------------------------------------------------------------------------

## Fase 18 --- Agrupar e ordenar a lista do deck

**Objetivo:** organizar a lista do deck por tipo, custo, elemento,
classe, raridade ou coleção, e escolher a ordem das cartas, sem mudar o
deck. *(Pedido do usuário; especificação em
`docs/specs/05-AGRUPAR-ORDENAR.md`.)* Documentação:
`docs/ARCHITECTURE.md` §5.17.

-   [x] Domínio (`core/domain/deck-grouping.ts`): grupos pela
    combinação exata (decisão do usuário, 2026-11-24), ordem das listas
    oficiais, "Sem custo"/"Sem elemento" e "Sem informação" por último,
    ordenação determinística.
-   [x] Seletores "Agrupar por" e "Ordenar por" no editor e no deck
    compartilhado, nas exibições Imagens e Lista e nos modos Editar e
    Visualizar; no celular, botão "Organizar lista". Preferência única
    do navegador.
-   [x] Verificado (2026-11-24, versão 0.6.0): `bun run check`,
    `e2e:agrupar` (20 verificações, axe nos três temas) e as demais
    suítes e2e contra `bun run dev`.
-   [x] Topo do deck enxuto (2026-11-24, mesma versão, pedido do
    usuário; `docs/ARCHITECTURE.md` §5.18): faixa única de resumo
    (validade, estatísticas, preço) e barra numa linha, com ícones,
    "Organizar" suspenso e ajuda no (i).
-   Fora desta entrega: wantlist e exportação em texto agrupadas;
    exibição em "pilhas" por grupo no desktop.

------------------------------------------------------------------------

## Fase 19 --- Mão de exemplo e chances de compra

**Objetivo:** simular a mão inicial pelo Spirit nível 0 do deck, comprar
turno a turno e calcular a chance de ver cartas específicas ou um
grupo de cartas relevantes. *(Pedido do usuário; especificação em
`docs/specs/01-MAO-DE-EXEMPLO.md`.)* Documentação:
`docs/ARCHITECTURE.md` §5.19 e `docs/GAME-RULES.md` §5.

-   [x] Regras conferidas em rules.gatcg.com (2026-11-24): mão pelo On
    Enter do Champion nível 0, sem mulligan; quem começa pula a compra
    do turno 1 com 2 jogadores e compra no Pantheon.
-   [x] Reconhecedor da mão inicial validado nos 31 Spirits nível 0 do
    snapshot real (nenhum desconhecido), com fixture e tabela.
-   [x] Probabilidade hipergeométrica exata e compras por turno
    (Standard, Draft, Pantheon; decisão do usuário).
-   [x] Painel na faixa de resumo do editor e do deck compartilhado:
    nova mão, comprar, bloco de memória, tabela por carta e grupo de
    cartas relevantes.
-   [x] Mesa de teste (pedido do usuário; `docs/ARCHITECTURE.md`
    §5.20): tela cheia com field, memória, mão, deck, cemitério,
    banimento e Material Deck; movimento livre por arraste ou menu.
-   [x] Verificado (2026-11-24, versão 0.7.0): `bun run check`,
    `e2e:sample-hand` (45 verificações, axe nos três temas) e as
    demais suítes e2e contra `bun run dev`.
-   Fora: Glimpse e efeitos de compra e busca automáticos, regras na
    mesa (custos, alvos, fases), salvar a partida, a mão ou as cartas
    relevantes no deck.

------------------------------------------------------------------------

## Fase 20 --- Print & Play (proxies)

**Objetivo:** imprimir as cartas do deck em tamanho real para testar
antes de comprar e para usar as cartas do Proxia's Vault. *(Pedido do
usuário; especificação em `docs/specs/06-PRINT-AND-PLAY.md`.)*
Documentação: `docs/ARCHITECTURE.md` §5.21, `docs/IMPORT-EXPORT.md`
§4.1 e `docs/GAME-RULES.md` §6.

-   [x] Política conferida no TRG (2026-11-24): Vault com impressão em
    cores e carta de apoio na capa; dupla-face não aceita proxy de
    carta comum. Vault = set `PRXY` no catálogo.
-   [x] Tamanho Standard (63 × 88 mm), confirmado pelo usuário; A4 ou
    Carta, grade 3 × 3 com marcas de corte.
-   [x] Página `#/print` (deck salvo e compartilhado): zonas, cópias,
    só Vault, versos espelhados, escala de cinza (Vault em cores),
    imagens pré-carregadas, avisos e prévia.
-   [x] Verificado (2026-11-24, versão 0.8.0): `bun run check` e
    `e2e:print` (24 verificações, carta medida em mm e PDF real).
-   Pendente: impressão real medida com régua em A4 e Carta, em Chrome,
    Firefox e Safari (`docs/QUALITY.md` §5).
-   Fora: verso oficial das cartas e impressão de wantlists (decisão do
    usuário, 2026-11-24).

------------------------------------------------------------------------

## Fase 21 --- Tierlists

**Objetivo:** montar classificações de cartas de GA (Champions por
padrão, ou qualquer conjunto de cartas), exportar como imagem e texto e
compartilhar por link. *(Pedido do usuário; especificação em
`docs/specs/04-TIERLISTS.md`.)* Documentação: `docs/ARCHITECTURE.md`
§5.22, `docs/IMPORT-EXPORT.md` §6 e `docs/ACCOUNTS.md` §7.

-   [x] Modelo e operações puras (cada carta uma vez), cores livres com
    texto do rótulo pelo contraste, leitura segura dos registros.
-   [x] Persistência (banco do usuário v4) e sincronização (`kind`
    `tierlist`; app antigo ignora o tipo novo, com teste).
-   [x] Lista, criação por assunto e filtro, editor com menu, teclado e
    arrastar (mouse e toque), edição de tiers, desfazer/refazer, modos
    Editar/Visualizar.
-   [x] Imagem, texto, código `GATL1` e link com "Salvar uma cópia".
-   [x] Verificado (2026-11-24, versão 0.9.0): `bun run check` e
    `e2e:tierlists` (32 verificações) e as demais suítes e2e.
-   [x] Migração `supabase/migrations/20261124000000_user_records_tierlist.sql`
    aplicada em produção. Conferido em 2026-12-05: os casos de
    `20261129_server_side_validation_tests.sql`, rodados no banco real
    em 2026-11-29, aceitaram "tierlist real" (o `kind` só passa com ela).
-   Fora: votação, médias, comentários e itens que não são cartas
    (arquétipos, decks).

------------------------------------------------------------------------

## Fase 22 --- Links curtos com prévia

**Objetivo:** link curto `/s/<id>` com a prévia do deck (nome, resumo
e imagem) nos apps de mensagem, e código para embutir. *(Pedido do
usuário; especificação em `docs/specs/03-LINKS-COM-PREVIA.md`.)*
Documentação: `docs/ARCHITECTURE.md` §5.23, `docs/IMPORT-EXPORT.md`
§3.2, `docs/ACCOUNTS.md` §8 e `docs/DEPLOYMENT.md` §2.3.

-   [x] Migração: tabela `shared_links` (RLS, id no banco, limite de 200
    por conta, limite por minuto), função `get_shared_link`, bucket
    `share-previews` e regras do Storage.
-   [x] Imagem 1200×630 gerada no navegador; criar, atualizar e revogar
    (imagem apagada pela API do Storage); "Meus links"; código para
    embutir (HTML, Markdown, BBCode); privacidade atualizada.
-   [x] Página `/s/:id` (função da Vercel) com metatags, `noindex`,
    redirecionamento, 404 e 503.
-   [x] Verificado (2026-11-24, versão 0.10.0): `bun run check`,
    `e2e:sharelinks` (Supabase simulado) e as demais suítes e2e.
-   [x] Conferência real (2026-11-27, pelo usuário): links colados nas
    redes sociais mostram a prévia (migração e variáveis aplicadas em
    produção).
-   [x] `anon` no banco real (2026-12-05, `docs/ACCOUNTS.md` §13):
    tabela recusada; o link só abre pelo id (`get_shared_link`).
-   [x] Duas contas, primeira rodada no banco real (2026-12-05): nenhuma
    falha de segurança; o script foi revisado (`docs/ACCOUNTS.md` §13).
    Segunda rodada: 40 de 40 "ok" (2026-12-05).
-   Fora: `<iframe>` e links de tierlist (decisão do usuário).

------------------------------------------------------------------------

## Fase 23 --- Revisão de design e UX

**Objetivo:** aplicar as melhorias da avaliação de design e UX
(2026-11-24) que não dependem de designer, e padronizar títulos de
seção e botões. *(Pedido do usuário; exportação para o Figma fica para
depois.)* Documentação: `docs/ARCHITECTURE.md` §5.24.

-   [x] Campos digitáveis com um estilo só (inclusive `type="number"` e
    sem `type`); nome da carta no espaço reservado enquanto a imagem
    carrega.
-   [x] Editor: nome do deck como título; Exportar em destaque e as
    demais ações no "Mais"; recolher catálogo como ícone; tamanho das
    cartas ao lado da contagem; zonas vazias compactas; celular com
    "←", nome e "Salvo" na mesma linha.
-   [x] Detalhe da carta: tipo, atributos e texto primeiro; wantlist
    recolhida; no celular, imagem menor e blocos reordenados.
-   [x] Cabeçalho (status só com o ponto; "Wantlists"), página inicial compacta para quem já tem decks, ícones e
    "Pasta e tags" em Meus decks, Tierlists vazias sem botão repetido.
-   [x] Sistema visual: títulos em três níveis (página, seção, rótulo);
    escala de controles (`--control-h`, `--control-h-sm`,
    `--control-h-lg`); sombras e véus sobre a arte em variáveis (sobram
    só o brilho foil e a folha de impressão, de propósito).
-   [x] Verificado (2026-11-24, versão 0.11.0): `bun run check` e as
    suítes e2e (atualizadas onde o comportamento mudou de propósito).
-   [x] Versão 0.11.2: cabeçalho fixo no topo com a marca centralizada
    no desktop e sem o subtítulo (a versão flutuante e o subtítulo
    embaixo da marca foram testados e descartados pelo usuário); página inicial vira um hub (decks, wantlists e
    tierlists recentes) para quem já tem algo salvo; nova apresentação
    para quem chega pela primeira vez (Champions do catálogo e índice
    de todos os recursos em quatro grupos); Contador de volta
    só no celular. Próximo, a pedido do usuário: reformulação geral da
    página inicial.
-   [x] Versão 0.11.3 (2026-11-26, spec `07-CREDITOS.md`): crédito do
    lead dev (maintainer) no rodapé, nas páginas de privacidade e termos,
    nos metadados (`author`), no README, SECURITY e LICENSE. Imagem
    exportada e folha de proxies ficam sem crédito, como recomendado.
-   Fica para o designer: redesenho mais profundo da mão de exemplo e
    a biblioteca de componentes; próximo passo: exportar as telas e as
    variáveis para o Figma.

------------------------------------------------------------------------

## Fase 24 --- Polimento de produto

**Objetivo:** deixar o site mais fluido, leve e confiável no uso diário,
a partir da lista de sugestões aprovada pelo usuário em 2026-11-27.
Versões 0.11.6 e 0.12.0.

-   [x] Microinterações curtas (fade, pulo, pop, entrada de itens,
    barras que crescem, botões que afundam), desligadas com "reduzir
    movimento"; filtro de favoritos sempre à vista.
-   [x] CSS dividido por área em `apps/web/src/styles/` (cascata
    idêntica; CSS do build igual byte a byte).
-   [x] Telas e diálogos pouco usados carregados sob demanda (JS
    principal 730 → 615 KB).
-   [x] Excluir deck, wantlist ou tierlist com "Desfazer" em vez de
    confirmação (a exclusão só é gravada quando o aviso fecha).
-   [x] Janela de atalhos de teclado (tecla "?" e botão no desktop).
-   [x] Busca do catálogo tolerante a erros de digitação.
-   [x] Revisão dos estados vazios.
-   [x] e2e na CI: importar, editar, exportar e acessibilidade contra o
    build de produção.
-   [x] Relatórios de erro de produção nos logs da Vercel, sem dados
    pessoais; política de privacidade atualizada.
-   Adiado: miniaturas das cartas na grade (a API oficial só oferece
    500×700; decisão do usuário, 2026-11-27).

------------------------------------------------------------------------

## Fase 25 --- Log de torneios

**Objetivo:** diário pessoal e privado de torneios e rodadas, com
estatísticas e exportação (`docs/specs/09-LOG-DE-TORNEIOS.md`). Versão
0.13.0.

-   [x] Modelo, regras (bye, fase e dado conforme o TRG, placar),
    esquema com versão e estatísticas no `core`, com testes.
-   [x] Persistência local (banco do usuário v5, com as fotos à parte)
    e sincronização com a conta (novo tipo `tournament`).
-   [x] Lista (`#/tournaments`) com busca, filtros e estatísticas
    gerais; editor com salvamento automático, desfazer e
    Editar/Visualizar; formulário de rodada acessível e com alvos de
    toque de 44 px. No celular, Torneios ocupa o lugar de Tierlists na
    barra de abas.
-   [x] Lista usada: decklist salva (cópia congelada) ou foto
    (redimensionada, sem metadados), com bucket privado na conta.
-   [x] Exportação em CSV e texto, sem nomes de oponentes por padrão.
-   [x] e2e (`e2e/tournaments.e2e.mjs`, desktop e celular, axe).
-   [x] Redesign a partir de referências do usuário (0.13.1,
    2026-11-28): cartões com a arte do Champion, rodadas com selos,
    barra fixa, rodada nova em folha de duas etapas; resultado "no show"
    e torneio finalizado (esquema v2).
-   [x] Exportar o torneio como imagem (0.13.2, 2026-11-28), a partir de
    referência do usuário: rodadas com selos e comentários, decklist
    opcional, nomes dos oponentes desligados por padrão.
-   [x] Migrações `20261127000000_user_records_tournament.sql` e
    `20261127000100_tournament_photos.sql` aplicadas em produção.
    Conferido em 2026-12-05: "torneio real" aceito nos casos de
    2026-11-29 e `tournament_photo_upload_allowed` existe no banco
    (`anon` recebe "permission denied", não "função inexistente").
-   [x] `anon` sem acesso às fotos pela API pública (2026-12-05,
    `docs/ACCOUNTS.md` §13).
-   [x] Políticas com duas contas, primeira rodada (2026-12-05): nenhuma
    falha de segurança (`docs/ACCOUNTS.md` §13). Segunda rodada do script
    revisado: 40 de 40 "ok" (2026-12-05).

------------------------------------------------------------------------

## Fase 26 --- Painel de administração e uso do site

**Objetivo:** o mantenedor enxergar como o site está sendo usado e se
está saudável, sem coletar dados pessoais (`docs/ADMIN.md`). Versão
0.14.0.

-   [x] Contagens anônimas por dia e dimensão, de uma lista fechada de
    eventos (`core/usage`); coleta em `POST /api/usage` (limite por
    origem, respeita DNT/GPC, `USAGE_ENABLED`); visitantes únicos do dia
    com código que muda todo dia e é apagado em 2 dias.
-   [x] Migração `20261128000000_usage_and_admin.sql`: `usage_daily`,
    `usage_visitors`, `admins` e as funções `record_usage` e
    `admin_dashboard` (só números; recusa quem não está em `admins`).
-   [x] Página `#/admin` (somente leitura, sem link no app): tráfego,
    funções e telas, público, contas e dados, saúde (idade do catálogo e
    dos preços, erros do navegador) e feedback.
-   [x] Política de Privacidade atualizada (seção "Usage counts").
-   [x] Testes unitários passando: `core/usage`, `server/usage`,
    `web/usage` (teste da rota Elysia e do painel em si ainda não
    rodados).
-   [x] Migração aplicada e admin cadastrado (2026-12-04: casos de
    `am_i_admin` conferidos; em 2026-12-05 `admin_dashboard` responde
    "permission denied" ao `anon`, ou seja, existe no banco).
-   [x] e2e do painel (`e2e/admin.e2e.mjs`, 2026-12-05, versão 1.1.0):
    38 verificações, desktop e 390 px, axe nos três temas
    (`docs/ADMIN.md` §7).
-   [x] Conferido no navegador com os dados reais de produção (usuário,
    2026-12-05).

### Correção de segurança: validação no servidor (spec 10, 0.14.2)

Hotfix, não é fase nova (`docs/specs/10-VALIDACAO-NO-SERVIDOR.md`;
`docs/ACCOUNTS.md` §10). Decisões do usuário (2026-11-29): cota de
20 MB por conta; moderação dos links filtrada na saída de `/s/:id`;
tetos folgados (99 cópias, 500 cartas por zona, notas de 10.000
caracteres); o SQL é rodado pelo usuário em produção.

-   [x] `RECORD_LIMITS` (`core/domain/limits.ts`) como fonte única; os
    leitores de deck, wantlist, tierlist e torneio recusam o que passa
    dos tetos (ilegível, preservado) antes de percorrer listas; a
    interface e a importação respeitam os mesmos tetos.
-   [x] Migração `20261129000000_server_side_validation.sql`: validação
    por gatilho, cota de 20 MB, cotas sem corrida, `shared_links` (código
    GADB1 e caminho da imagem) e política do bucket `share-previews`.
    Teste de acordo SQL × `RECORD_LIMITS`.
-   [x] Sincronização: registro recusado fica no navegador, não é
    reenviado até mudar e aparece no menu da conta.
-   [x] `/s/:id` refiltra título e descrição e valida o caminho da
    imagem; `client-error` exige JSON e tem limite de envios; IP de
    proxy só atrás da Vercel; CSP com o host exato do Supabase.
-   [x] `bun run check` e `bun run e2e` passando (2026-11-29).
-   [x] Diagnóstico, migração e verificação rodados em produção pelo
    usuário (2026-11-29): nada existente fora das regras; 25 de 25
    casos ok (`ACCOUNTS.md` §10.5).
-   [x] Link curto com imagem criado no site (envio real pelo Storage
    com a política nova), conferido pelo usuário em 2026-12-05.

### Link do painel no menu da conta (spec 13 parte A, 0.15.1)

Hotfix, não é fase nova (`docs/specs/13-EXPORTAR-PARA-O-CLAUDE.md`;
`docs/ADMIN.md` §1). Implementado em 2026-12-04.

-   [x] Migração `20261204000000_am_i_admin.sql` (só responde sobre a
    própria conta; `anon` não executa) e casos em
    `supabase/checks/20261204_am_i_admin_tests.sql`.
-   [x] `account/admin-status.ts` (`useIsAdmin`: uma chamada por login,
    erro = esconde) e item "Painel de administração" no menu da conta.
-   [x] Teste unitário e e2e de conta (comum, admin, função ausente).
-   [x] Migração aplicada no Supabase pelo usuário e casos conferidos
    (2026-12-04).

------------------------------------------------------------------------

## Fase 27 --- Wantlist para lojas (TCGplayer e CoreTCG)

**Objetivo:** levar a wantlist para a compra: CSV com links, botão "Comprar
no TCGplayer" (Mass Entry) e links de coleção do CoreTCG. *(Pedido do
usuário em 2026-12-02; especificação em
`docs/specs/11-WANTLIST-PARA-LOJAS.md`.)* Versão prevista: a definir (a 0.15.0
foi o Binder, Fase 28, e a 0.16.0 ficou com a Fase 29). **Especificada, não iniciada.**

Estudo de viabilidade (2026-12-02, testes reais no navegador):

-   TCGplayer: o Mass Entry abre com `productline=Grand Archive` e as
    linhas preenchidas, mas a documentação oficial **não lista GA**;
    exige o nome exato do produto e recusa a lista inteira se uma linha
    não for reconhecida. O Archivist já tem o `productId` por edição
    (links de produto sem nova fonte de dados).
-   CoreTCG: sem importação de lista e sem carrinho por link (o carrinho
    é por sessão e usa o id do anúncio). Só links da página do set
    (`/Products/0/74/{groupId}/set`; o `groupId` é o mesmo do TCGplayer).
-   Não é "compra direta pelo site" (descartada em 2026-11-24): é link de
    saída, o Archivist não vende nem guarda carrinho. **O usuário precisa
    confirmar isso antes de implementar** (spec §8, dúvida 1).

-   [ ] Validar o Mass Entry com cartas reais e comuns: "Add to Cart"
    concluído, desempate por `[SET] número`, limite de tamanho da URL,
    nomes de Foil/Alter/1ª edição (spec §2.1 a–d). Registrar em
    `docs/IMPORT-EXPORT.md`.
-   [x] Snapshot de preços: `productName` e `groupId` por edição,
    entregues com o Binder (0.15.0, esquema 2 do snapshot, uma só
    subida junto com o Curio Foil). Medido com o TCGCSV de 2026-12-03:
    415 → 695 KB cru, 97 → 144 KB gzip (+38 KB gzip só destes dois
    campos, abaixo do limite de +60 KB da spec 11 §4.1). `setCode`
    não entrou (depende do item (b) do §2.1).
-   [ ] `core/store-export`: CSV (BOM, separador por idioma, proteção
    contra fórmula), linhas e URLs do Mass Entry (em partes), link do
    CoreTCG; testes com fixtures reais.
-   [ ] Diálogo da wantlist: CSV, TCGplayer e CoreTCG; e2e e axe.
-   [ ] Documentação, versão e `CHANGELOG.md`.
-   Fora: afiliados do TCGplayer (decisão pendente), preço no CSV, deck
    (só a wantlist), POST/servidor para o Mass Entry, qualquer carrinho
    no CoreTCG.

------------------------------------------------------------------------

## Fase 28 --- Binder (coleção pessoal)

**Objetivo:** registrar as cartas que a pessoa tem, com edição,
acabamento e condição, e mostrar um valor de referência. *(Pedido do
usuário em 2026-12-03; especificação em `docs/specs/12-BINDER.md`.)*
**Implementada em 2026-12-03, versão 0.15.0.**

-   [x] Núcleo: `domain/binder.ts` (entradas por carta + edição +
    acabamento + condição; somar, juntar ao trocar, limites),
    `binder-repository.ts` (leitura tolerante, registro ilegível
    preservado), `binder-view.ts` (filtro e ordenação); testes.
-   [x] Limite medido: 4.000 entradas por binder (5.000 no pior caso
    alcançável pela interface passava de 1 MB por registro; spec §5.5).
-   [x] IndexedDB v6 (`binders`) com teste de atualização v5 → v6
    preservando decks, wantlists, tierlists, torneios, fotos e bases de
    sincronização; repositório, eventos entre abas, salvamento
    automático.
-   [x] Sincronização (`kind 'binder'`), migração do Supabase
    `20261203000000_user_records_binder.sql` e casos em
    `supabase/checks/20261203_user_records_binder_tests.sql`.
    Aplicada no Supabase pelo usuário em 2026-12-03, antes do deploy;
    casos conferidos no banco real em 2026-12-05, 18 de 18 "ok"
    (`ACCOUNTS.md` §11).
-   [x] Rotas `#/binders` e `#/binders/:id`, ícone, link no desktop,
    página inicial (até 3 binders), i18n.
-   [x] Telas: lista, editor, "Adicionar ao Binder" no detalhe da carta.
-   [x] Valor de referência e preço do Curio Foil (snapshot esquema 2,
    `PRICES.md` §5.1).
-   [x] Exportação (texto, CSV), importação com prévia
    (`IMPORT-EXPORT.md` §8).
-   [x] e2e `e2e/binders.e2e.mjs` (axe nos três temas; 360, 390, 768 e
    760--979 px).
-   Fora desta entrega (spec §7.2): Deck × Binder, Wantlist → Binder,
    compartilhamento público, imagem, integração com lojas, navegação
    do celular. Futuro registrado: mostrar o preço do Curio Foil no
    detalhe da carta, no deck e na wantlist quando houver acabamento
    escolhido.

------------------------------------------------------------------------

## Fase 29 --- Metagame (pacote para o Claude)

**Objetivo:** levar os dados do mantenedor (decks escolhidos, wantlists,
log de torneios, binders) para um Projeto do app do Claude, sem API nem
custo, e trazer as listas sugeridas de volta pelo importador. *(Pedido do
usuário em 2026-12-04; especificação em
`docs/specs/13-EXPORTAR-PARA-O-CLAUDE.md`, parte B.)* **Implementada em
2026-12-04, versão 0.16.0.**

-   [x] `core/interchange/claude-pack.ts` (`buildClaudePack`,
    `markdownInline`, `markdownFence`) reaproveitando os exportadores e
    as estatísticas; testes com as fixtures reais (Silvie).
-   [x] Rota `#/metagame` (tela "Metagame", nome pedido pelo usuário),
    lazy, só admin (bloqueio de interface; `ADMIN.md` §1.1), i18n.
-   [x] Item "Metagame" no menu da conta para administradores.
-   [x] e2e `e2e/metagame.e2e.mjs` (download real, filtros, conta comum
    e sem conta, axe nos três temas, 360 px).
-   Decisões (2026-12-04): Maybeboard ligado e marcado; torneios e
    binders inteiros; tierlists e preços fora.
-   [x] Escolher wantlists, torneios e binders um a um (0.16.1).
-   [x] e2e: ruído `TargetClosedError` do Playwright filtrado em
    `e2e/lib.mjs` (outras rejeições não tratadas reprovam o script) e
    `bun run dev` reiniciado sozinho ao mudar a versão (0.16.1).

------------------------------------------------------------------------

## Lançamento 1.0 e atualização do índice de 2026-12-04

**Versão 1.0.0 (2026-12-05):** o site sai da beta com o domínio próprio
(pedido do usuário em 2026-12-05). Junto, a correção dos efeitos da
atualização geral do índice do Grand Archive (`CHANGELOG.md`):

-   [x] Catálogo: custo `aria` e `legality` nula por formato aceitos
    (8 cartas descartadas → 0; 2.791 cartas). Fixture e testes com as
    respostas reais (`API-INTEGRATION.md` §3, divergência 5).
-   [x] Validação: zona `song` (Song Deck) do ruleset novo não deixa mais
    todo deck de Standard e Draft "incompleto"; conferido no validador
    oficial (oráculo `validation-oracle-2026-12.json`, os 26 casos antigos
    mantêm o resultado com o ruleset novo).
-   [x] **Song Deck como zona do deck** (pedido do usuário em 2026-12-05,
    prioridade máxima): aparece com a Casella, Volant Songstress (Lv.1) no
    Material; `unlock` e `subtypes` interpretados e conferidos no oráculo
    (6 casos de Draft); esquema do deck 6; Omnidex `# Song Deck`, código
    do deck (`N`), imagem, estatísticas; migração
    `20261205000000_deck_song_zone.sql` (aplicada pelo usuário em
    2026-12-05, antes do deploy); e2e `e2e/song-deck.e2e.mjs`.
-   [x] Casos de `supabase/checks/20261205_deck_song_zone_tests.sql` no
    banco real: 5 de 5 "ok" (2026-12-05, `ACCOUNTS.md` §12).
-   [x] Preços: sets novos mapeados (`PRICES.md` §3).
-   [ ] Depois do lançamento de .asphodel/cantabile (2026-12-11):
    conferir no relatório de preços quantas edições dos sets novos casam.

## Backup completo e endereço antigo desativado (versão 1.1.0)

Decisão do usuário em 2026-12-05: o endereço antigo fica inutilizável, com
um aviso no meio da tela e o botão de exportar tudo, e o novo endereço
ganha a importação desse arquivo. Formato e regras em
`docs/IMPORT-EXPORT.md` §10.

-   [x] `core/interchange/full-backup.ts`: arquivo com decks, wantlists,
    tierlists, torneios, binders e fotos; leitura pelos mesmos leitores da
    sincronização; plano de restauração que nunca sobrescreve. 6 testes.
-   [x] Tela `#/backup` (baixar e restaurar com prévia), link em Importar
    decklist; textos em inglês e português.
-   [x] Bloqueio em `archivist-ga.vercel.app` (diálogo modal que não fecha,
    backup e link para `archivist.moe/#/backup`).
-   [x] `e2e/backup.e2e.mjs` (31 verificações) e `e2e/admin.e2e.mjs`
    (38 verificações).
-   [x] Conferido em produção depois do deploy (2026-12-05): no endereço
    real `archivist-ga.vercel.app` o bloqueio abre, Esc não fecha, o
    download gera um backup válido e o link leva a
    `archivist.moe/#/backup`; em `archivist.moe` não há bloqueio.

### Correções da 1.1.1 (2026-12-05)

-   [x] Cabeçalho em 760–979 px: o botão Entrar/avatar passava da tela
    (768 px → página de 844 px, medido em produção). Idioma e conta só com
    ícone nessa faixa; `e2e:account` confere 760, 768 e 979 px com folga
    mínima de 40 px (fontes do Linux da CI ~39 px mais largas).
-   [x] `/api/usage` com a coleta desativada responde 204, não 503 (o
    erro aparecia no console de quem visita e quebrava `e2e:decks` na CI).
-   [x] CI (`e2e`) verde de novo: falhava desde 2026-12-03 por esses dois
    motivos. Conferido em produção depois do deploy (2026-12-05).

### Correção da 1.1.2 (2026-12-05)

-   [x] O aviso do endereço antigo fechava com dois Esc seguidos (achado
    pelo usuário: o Chrome só deixa recusar um Esc por interação).
    `closedby="none"` e reabertura se fechar; `e2e:backup` aperta Esc
    várias vezes e testa a reabertura (sem a correção, as duas
    verificações falham).

### Correção da 1.1.3 (2026-12-10)

-   [x] Primeira sincronização do catálogo que falha não deixa mais o
    servidor em 503 por 24 h (achado na CI de 2026-12-07, run
    47592901212): sem snapshot, nova tentativa em 30 s, dobrando até
    15 min (`CatalogService`, 4 testes novos; sem a correção, 3 falham).
-   [x] `e2e:print` confere o tamanho das páginas do PDF (A4 e Carta).
-   [x] Print & Play impresso (2026-12-10): Carta conferida pelo usuário,
    medida correta. Em A4 um usuário relatou cartas menores; a causa foi
    imprimir com "ajustar à página" (confirmado pelo usuário), não o app:
    a medida enviada (62,97 × 88,11 mm) está a 0,11 mm do padrão e o PDF
    em A4 sai com página e carta corretas. A dica da tela já pede escala
    100%.

------------------------------------------------------------------------

## Backlog futuro --- ideias sem compromisso de implementação

Estas ideias não fazem parte do escopo obrigatório inicial. Só devem ser
priorizadas após a conclusão das funcionalidades fundamentais.

-   ~~Coleção pessoal com controle de quantidades.~~ *(Descartada pelo
    usuário em 2026-11-14.)*
-   ~~Identificação automática de cartas que faltam para montar um
    deck.~~ *(Depende da coleção pessoal.)*
-   Comparação entre decks diferentes. *(Entre versões do mesmo deck:
    feito na Fase 7.)*
-   ~~Histórico de alterações.~~ *(Feito na Fase 7: versões manuais.)*
-   ~~Pastas, tags e favoritos.~~ *(Feito na Fase 7.)*
-   ~~Compartilhamento público de decklists.~~ *(Por link, Fase 7,
    2026-11-19.)*
-   Estatísticas adicionais.
-   Suporte a novos formatos de torneio.
-   ~~Sincronização entre dispositivos.~~ *(Fase 13, 2026-11-18.)*
-   Integrações externas adicionais.
-   ~~Preço na wantlist (total por lista).~~ *(Feito em 2026-11-24,
    versão 0.5.3.)*

Especificadas em 2026-11-24, a pedido do usuário, sem data para
implementação (`docs/specs/`, com índice e ordem sugerida em
`docs/specs/README.md`):

-   ~~Mão de exemplo e probabilidades de compra (`01-MAO-DE-EXEMPLO.md`).~~
    *(Feito em 2026-11-24, versão 0.7.0: Fase 19.)*
-   ~~Contador de dano com Champion e vida restante, sem outros
    contadores (`02-CONTADOR-CHAMPION.md`).~~ *(Descartado pelo usuário
    em 2026-11-24: não é necessário. O contador atual continua como está.)*
-   ~~Link curto com prévia e código para embutir; sem banco de decks
    públicos (`03-LINKS-COM-PREVIA.md`).~~ *(Feito em 2026-11-24, versão
    0.10.0: Fase 22; links conferidos nas redes sociais em 2026-11-27.)*
-   ~~Tierlists de GA (`04-TIERLISTS.md`).~~ *(Feito em 2026-11-24,
    versão 0.9.0: Fase 21.)*
-   ~~Agrupar e ordenar a lista do deck (`05-AGRUPAR-ORDENAR.md`).~~
    *(Feito em 2026-11-24, versão 0.6.0: Fase 18.)*
-   ~~Print & Play de proxies (`06-PRINT-AND-PLAY.md`).~~ *(Feito em
    2026-11-24, versão 0.8.0: Fase 20.)*
-   Descartados nesta rodada (2026-11-24): meta e torneios, compra
    direta pelo site, montador de pool de Draft/Sealed, comparação
    entre decks diferentes e contadores além do dano.

Especificadas em 2026-11-27, a pedido do usuário, sem data para
implementação:

-   Testar o deck em simuladores online de GA por um botão
    (`08-SIMULADORES.md`). *(Mantido no backlog pelo usuário em
    2026-11-27.)*
-   ~~Log pessoal de resultados de torneios, com rodadas
    (`09-LOG-DE-TORNEIOS.md`). Diferente do "meta e torneios"
    descartado acima: é privado, sem estatísticas públicas.~~
    *(Feito na Fase 25, versão 0.13.0, 2026-11-27.)*

Especificada em 2026-12-02, a pedido do usuário:

-   Wantlist para lojas: CSV com links e Mass Entry do TCGplayer, links
    de coleção do CoreTCG (`11-WANTLIST-PARA-LOJAS.md`, Fase 27).
    Diferente da "compra direta pelo site" descartada em 2026-11-24: é
    só link de saída; a confirmação do usuário está pendente.

## Registro de decisões e bloqueios

Use esta seção para registrar decisões que afetem o roadmap.

  -----------------------------------------------------------------------
  Data              Decisão ou        Impacto           Status
                    bloqueio                            
  ----------------- ----------------- ----------------- -----------------
  2026-11-13        Formato Omnidex   Exportação pode   Formato
                    confirmado no     ser implementada  confirmado na
                    validador oficial                   importação do
                    e na importação                     Omnidex pelo
                    do Omnidex                          usuário; a saída
                    (nomes + seções                     do exportador
                    `#`)                                ainda será
                                                        testada (Fase 5)

  2026-11-13        Formatos          Escopo inicial da Decidido (fonte:
                    suportados:       validação         ruleset oficial)
                    STANDARD, DRAFT,                    
                    PANTHEON, via                       
                    ruleset oficial                     

  2026-11-13        Stack: Bun +      Base de toda a    Decidido
                    React + Vite +    implementação     
                    Bun Test;                           
                    monorepo com                        
                    workspaces                          

  2026-11-13        Persistência      Fase 3            Decidido
                    dos decks local                     
                    em IndexedDB;                       
                    sem banco remoto                    

  2026-11-13        Servidor Elysia   Primeira carga do Decidido pelo
                    mantém e serve o  catálogo cai de   usuário;
                    snapshot do       ~48 s para um     implementado
                    catálogo          download de       
                                      ~640 KB           

  2026-11-13        Material Deck     Validação do      Resolvido:
                    exige Champion    material deck     confirmado pelo
                    Spirit de nível 0                   usuário

  2026-11-13        Zona Pantheon só  Formato Pantheon  Decidido pelo
                    em decks criados  fixo na criação;  usuário;
                    como Pantheon     demais formatos   implementado
                                      intercambiáveis

  2026-11-13        Zona de destino   Champions/        Revisado pelo
                    ao adicionar vem  Regalias vão ao   usuário (antes:
                    do ruleset        Material, Boons à escolha manual);
                    oficial; Side/    zona Pantheon;    implementado
                    Maybeboard por    tokens só em
                    escolha explícita Side/Maybeboard

  2026-11-13        Editor com deck   Catálogo à        Pedido do
                    em imagens por    esquerda, deck à  usuário (com
                    zona              direita; lista    referência
                                      compacta opcional visual);
                                                        implementado

  2026-11-13        Categoria Tokens  Zona não oficial; Decidido pelo
                    (TOKEN, MASTERY,  destino           usuário;
                    STATUS)           automático;       implementado
                                      esquema v3

  2026-11-13        Sideboard aceita  Tokens/Masteries  Verificado no
                    só cartas de      não vão mais ao   validador
                    Main/Material     Sideboard         oficial
                                      (INCORRECT_DECK   (INCORRECT_DECK);
                                      no oficial)       implementado

  2026-11-13        Código do deck    Texto simples e   Decidido pelo
                    no lugar de       JSON de backup    usuário;
                    texto simples e   não serão         implementado
                    JSON              implementados     (GADB1)

  2026-11-14        Organização       Pastas e tags;    Decidido pelo
                    e versões         versões manuais;  usuário;
                                      sem coleção       implementado
                                      pessoal; link     (esquema v5)
                                      após publicar

  2026-11-13        Testes e2e no     playwright-core   Decidido;
                    repositório       (devDependency)   implementado
                    (`e2e/`)          com Edge/Chrome
                                      instalado;
                                      fake-indexeddb
                                      para testes do
                                      IndexedDB

  2026-11-18        Contas opcionais  Banco remoto      Decidido pelo
                    com login Google/ (Supabase) só     usuário;
                    Discord pelo      para quem entrar; implementado;
                    Supabase; local-  revê "sem banco   aguarda
                    first, dados      remoto" de        configuração
                    locais sobem no   2026-11-13        do projeto
                    primeiro login
  2026-11-23        Preços pelo       Build/servidor    Decidido pelo
                    TCGCSV (a API do  buscam 1×/dia;    usuário;
                    TCGplayer não dá  navegador lê      implementado
                    chaves novas) e   `/api/prices`;    (0.5.0)
                    câmbio pelo       moeda pela região
                    Frankfurter       do idioma, sem
                                      geolocalização

  2026-12-02        Wantlist para    Fase 27: CSV com   Especificada;
                    lojas: CSV e     links, Mass Entry  aguarda a
                    Mass Entry do    do TCGplayer e     confirmação do
                    TCGplayer; só    links de coleção   usuário de que
                    links no         do CoreTCG (sem    isso não é a
                    CoreTCG          carrinho)          "compra direta"
                                                        descartada em
                                                        2026-11-24
  -----------------------------------------------------------------------

## Status atual

Atualize esta seção conforme o desenvolvimento avançar.

-   **Fases 0 e 1 concluídas** (2026-11-13): `bun run check` passou
    na máquina do usuário e o app abriu com o catálogo servido pelo
    servidor Elysia.
-   **Fase 2 concluída** (2026-11-13): busca, filtros, ordenação,
    grade de imagens e detalhe da carta. `bun run check` passa na
    máquina do usuário (após formatar 4 arquivos com Prettier) e o
    comportamento foi verificado em navegador headless com o catálogo
    completo e as imagens reais. Limitação conhecida: ao ver o verso
    de uma carta dupla-face, só a imagem muda; o texto exibido é o da
    frente (o snapshot guarda apenas nome e imagem do verso).
-   **Última atualização:** 2026-12-10 (versão do site: 1.1.3).
-   **Versão 1.1.0** (2026-12-05): backup completo (`#/backup`) e endereço
    antigo desativado com o backup no aviso; e2e do backup e do painel.
-   **Versão 1.0.0** (2026-12-05): fim da beta com o domínio próprio e
    correção da atualização do índice de 2026-12-04 (custo de aria,
    Song Deck como zona do deck, preços dos sets novos). Casos do banco
    conferidos (5 de 5 "ok", 2026-12-05). Pendente: conferir os preços
    depois de 2026-12-11.
-   **Fase 29 implementada** (2026-12-04, versão 0.16.0): tela
    Metagame (pacote Markdown para um Projeto do app do Claude), só
    para administradores, e link do painel de administração no menu da
    conta (0.15.1, migração `am_i_admin` aplicada pelo usuário).
-   **Domínio próprio concluído** (2026-12-02, 0.14.3): https://archivist.moe
    é o endereço oficial (repositório atualizado). Pendências:
    configurar Supabase (Site URL e Redirect URLs) e Google (origens e
    domínios) com o novo endereço (`ACCOUNTS.md` §3), feito: login com
    todos os provedores conferido pelo usuário em archivist.moe
    (2026-12-05). **Endereço antigo decidido (2026-12-05, 1.1.0):** fica
    inutilizável, com o backup completo no aviso; sem redirecionamento
    automático (IndexedDB e service worker são por origem, e quem não tem
    conta perderia os dados locais). **Aviso feito (0.14.3):** no
    endereço antigo o app mostra uma faixa pedindo a quem não tem conta
    que exporte os decks (código do deck) e importe em archivist.moe
    e indica o novo botão "Exportar todos os decks" (backup em lote,
    importado de uma vez em Importar decklist)
    (`pwa/MovedNotice.tsx`, só aparece em `archivist-ga.vercel.app`).
    Desde a 1.1.0 a faixa virou o bloqueio com o backup completo.
-   **Fase 3 concluída** (2026-11-13): criar, renomear, duplicar,
    excluir e editar decks; adição a partir do catálogo; persistência
    em IndexedDB com salvamento automático, migração de esquema e
    tratamento de conflitos entre abas. Verificada por testes
    unitários e ponta a ponta.
-   **Fase 4 concluída** (2026-11-13): validação pelo ruleset
    oficial, conferida contra o validador oficial do Omnidex com 26
    decklists reais (mesmo resultado em todas); painel no editor e
    status na lista de decks.
-   **Fase 5 concluída** (2026-11-13): exportação Omnidex
    (conferida no validador oficial), código do deck com importação,
    importação substituindo um deck existente e imagem em 4 formatos.
    Imagem conferida em Firefox e Safari pelo usuário (2026-11-27).
-   **Fase 6 concluída** (2026-11-13): painel "Estatísticas" no
    editor (curva, elementos, tipos, raridade, cópias por carta,
    Floating Memory), por zona, atualizado a cada alteração.
-   **Fase 7 concluída** (2026-11-14), exceto o compartilhamento por
    URL (aguarda a publicação do site): favoritos, pastas e tags,
    versões manuais com comparação e restauração.
-   **Fase 8 quase concluída** (2026-11-14): acessibilidade,
    responsividade, carregamento, segurança e estratégia de
    publicação. **Publicado em 2026-11-18** em
    https://archivist-ga.vercel.app/ (Vercel). Firefox e Safari
    conferidos pelo usuário (2026-11-19); compartilhamento por link
    feito (2026-11-19).
-   **Fase 9 concluída** (2026-11-14): tema "Arquivo noturno", botão
    claro/escuro, lista de decks com arte do Champion, fonte Cinzel nos
    títulos e polimento geral da interface.
-   **Fase 10 concluída** (2026-11-14): interface em inglês por padrão,
    com seletor de idioma (inglês/português) no cabeçalho.
-   **Fase 11 concluída** (2026-11-14): desfazer/refazer, celular mais
    enxuto, atalhos e título da aba, primeiros passos.
-   **Fase 12 concluída** (2026-11-16): seção Wantlist (várias listas,
    versão e observação por carta, adicionar pelo catálogo e pelo
    editor de deck, imagem e texto).
-   **Fase 13 implementada** (2026-11-18): conta opcional (Google e
    Discord pelo Supabase) e sincronização de decks e wantlists.
    Supabase e provedores configurados; login real conferido pelo
    usuário com todas as contas (2026-12-05).
-   **Página inicial** (2026-11-18): `#/` apresenta o Archivist
    (recursos, atalhos, decks recentes); a marca do cabeçalho leva a
    ela.
-   **App instalável e offline, CI e licença** (2026-11-19): PWA com
    service worker (abre sem internet, imagens de cartas guardadas,
    aviso de versão nova); `bun run check` no GitHub Actions a cada
    push; licença MIT e `SECURITY.md`.
-   **Fase 14 em andamento** (2026-11-19): repositório privado sem
    referências no site; formulário de contato e filtro de nomes
    implementados. Formulário conferido em produção (2026-12-05):
    gravação no banco e e-mail recebido.
-   **Fase 28 implementada** (2026-12-03, versão 0.15.0): Binder
    (coleção pessoal) e preço do Curio Foil. Migração
    `20261203000000_user_records_binder.sql` aplicada no Supabase pelo
    usuário (2026-12-03). Casos de `supabase/checks/` conferidos no banco
    real (18 de 18 "ok", 2026-12-05). Sincronização em produção
    conferida pelo usuário (2026-12-05).
-   **Fase 27 especificada** (2026-12-02): wantlist para lojas
    (TCGplayer e CoreTCG), `docs/specs/11-WANTLIST-PARA-LOJAS.md`. Não
    iniciada; aguarda a confirmação do usuário (spec §8) e a validação do
    Mass Entry (spec §2.1).
-   **Fase 17 implementada** (2026-11-23, versão 0.5.0): preços do
    TCGplayer (via TCGCSV) no detalhe da carta e no deck, com moeda
    local. Deploy com preços conferido em 2026-12-05 (`/api/prices/meta`
    de produção: 4.864 edições com preço); celular real conferido pelo
    usuário (2026-12-05).
-   **Fase 18 concluída** (2026-11-24, versão 0.6.0): agrupar e
    ordenar a lista do deck, no editor e no deck compartilhado.
-   **Fase 19 concluída** (2026-11-24, versão 0.7.0): mão de exemplo
    e chances de compra.
-   **Fase 20 concluída** (2026-11-24, versão 0.8.0): Print & Play
    (impressão de proxies). Impressão real conferida pelo usuário
    (2026-12-10; em A4, só com escala 100%).
-   **Fase 21 concluída** (2026-11-24, versão 0.9.0): tierlists.
    Migração aplicada em produção (conferido em 2026-12-05: os
    casos de 2026-11-29 aceitaram "tierlist real" e "torneio real").
-   **Fase 22 implementada** (2026-11-24, versão 0.10.0): links curtos
    com prévia. Links conferidos nas redes sociais (2026-11-27).
-   **Fase 23 concluída** (2026-11-24, versão 0.11.0): revisão de design
    e UX (sem designer). Próximo: exportação para o Figma.
-   **Fase 24 concluída** (2026-11-27, versões 0.11.6 e 0.12.0):
    polimento de produto (microinterações, carregamento sob demanda,
    desfazer exclusões, atalhos, busca tolerante, estados vazios, e2e
    na CI e relatórios de erro).

-   **Fase 25 concluída** (2026-11-27, versão 0.13.0): log pessoal
    de torneios (spec 09). Migrações aplicadas em produção (conferido
    em 2026-12-05, ver Fase 25). Políticas com duas contas conferidas
    (2026-12-05: segunda rodada do script revisado, 40 de 40 "ok").