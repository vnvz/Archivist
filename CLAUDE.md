# CLAUDE.md --- Grand Archive TCG Deckbuilder

Este arquivo define as instruções operacionais para agentes de
desenvolvimento (incluindo Claude Code) que trabalham neste repositório.
Leia-o antes de analisar, planejar ou modificar o código.

## 1. Objetivo do produto

Desenvolver um deckbuilder web para **Grand Archive TCG** que permita
criar, editar, organizar, validar, importar, exportar e compartilhar
decklists.

O produto deve ser eficiente, visualmente consistente, responsivo e
leve. A experiência deve atender tanto jogadores casuais quanto
jogadores competitivos.

O deckbuilder deve oferecer suporte independente às seguintes
categorias:

-   **Main Deck**
-   **Material Deck**
-   **Sideboard**
-   **Maybeboard** --- categoria não oficial, útil para organizar cartas
    consideradas para inclusão futura.

O Maybeboard é uma ferramenta de organização pessoal: não deve ser
contabilizado na validação de legalidade nem incluído em exportações
competitivas, salvo quando o usuário escolher explicitamente um formato
de exportação que o inclua.

## 1.1. Stack, estrutura e comandos (estado atual)

-   **Stack:** Bun (runtime, workspaces, testes) · React 19 + TypeScript
    · Vite · ElysiaJS (servidor) · ESLint + Prettier.
-   **Estrutura:** `apps/web` (UI React), `apps/server` (Elysia: mantém
    e serve o snapshot do catálogo oficial), `packages/core` (domínio
    puro, sem UI/HTTP/persistência), `packages/gatcg-api` (cliente da
    API oficial, usado pelo servidor), `packages/prices-api` (TCGCSV e
    Frankfurter, preços e câmbio; só servidor/build). `core` não pode
    importar outros pacotes do projeto nem frameworks (regra do
    ESLint). O frontend não chama a API oficial para dados de catálogo
    nem o TCGCSV para preços; usa `/api/catalog` e `/api/prices`
    (`docs/PRICES.md`).
-   **Comandos:** `bun install`, `bun run dev`, `bun test`,
    `bun run typecheck`, `bun run lint`, `bun run format:check`,
    `bun run build`. `bun run check` executa todos e deve passar antes
    de concluir uma tarefa. `bun run e2e` executa os testes ponta a
    ponta em navegador headless (requer `bun run dev` em execução e
    Edge ou Chrome instalado); rode-o quando mexer na interface.
-   **Antes de mexer em API, regras ou formatos externos**, leia
    `docs/API-INTEGRATION.md`, `docs/GAME-RULES.md` e
    `docs/IMPORT-EXPORT.md`: contêm o que já foi verificado com
    respostas reais e as dúvidas em aberto.
-   **Versão do site:** em beta (`0.y.z`) até o domínio próprio, que
    será a 1.0.0. Na beta, `y` = atualização grande (fase nova do
    ROADMAP) e `z` = melhorias, correções gerais e hotfixes; a partir
    da 1.0, `maior.geral.hotfix`. Fonte única em
    `apps/web/package.json`, aparece no rodapé. Ao entregar uma
    mudança, suba o número certo e registre a entrada em
    `CHANGELOG.md` (regra completa lá).
-   Fixtures de teste só podem conter respostas reais da API, com origem
    e data registradas em `packages/gatcg-api/test/fixtures/README.md`.
-   **Idiomas:** a interface é em inglês por padrão, com português
    (pt-BR) no seletor do cabeçalho. Todo texto visível (inclusive
    `aria-label`, `title` e placeholders) vai nos dicionários
    `apps/web/src/i18n/en.ts` e `pt-BR.ts`, nunca direto no componente;
    mensagens geradas pelo `core` recebem o `locale`. Detalhes em
    `docs/ARCHITECTURE.md` §5.7.

## 2. Princípios de desenvolvimento

1.  Priorize simplicidade, desempenho, acessibilidade e facilidade de
    manutenção.
2.  Prefira soluções leves e bem mantidas. Não adicione dependências sem
    justificar o benefício.
3.  Preserve a arquitetura, os padrões e as tecnologias já adotados no
    repositório, salvo quando houver uma razão técnica clara para
    alterá-los.
4.  Desenvolva em etapas pequenas, testáveis e revisáveis.
5.  Não implemente regras de jogo, formatos de arquivo ou comportamentos
    da API com base em suposições.
6.  Não use dados fictícios como se fossem dados oficiais.
7.  Não remova funcionalidades existentes sem explicar o motivo e
    avaliar o impacto.
8.  Evite acoplamento entre interface, regras de negócio, integração
    externa e persistência.
9.  Mantenha a interface rápida mesmo com coleções grandes de cartas e
    decks extensos.
10. Quando houver dúvida relevante sobre uma regra oficial ou requisito
    de produto, registre a dúvida e solicite esclarecimento antes de
    tomar uma decisão que possa comprometer a compatibilidade.

## 3. Fluxo de trabalho obrigatório

Antes de iniciar uma tarefa:

1.  Leia este arquivo e os documentos relevantes em `docs/`.
2.  Inspecione a estrutura atual do projeto e os padrões já utilizados.
3.  Identifique os componentes, serviços, tipos e testes afetados.
4.  Apresente um plano breve quando a tarefa envolver várias áreas ou
    mudanças arquiteturais.
5.  Implemente a menor alteração coerente que resolva o problema.

Após implementar:

1.  Execute os testes pertinentes.
2.  Execute lint, type-check e build, caso esses comandos existam no
    projeto.
3.  Corrija regressões introduzidas pela alteração.
4.  Atualize a documentação e o `ROADMAP.md` quando houver mudança de
    arquitetura, comportamento, escopo ou status de entrega.
5.  Informe o que foi alterado, quais verificações foram executadas e o
    que ficou pendente.

Nunca afirme que testes, builds ou verificações foram executados se não
tiver executado esses comandos.

## 4. Fonte de dados: API oficial de Grand Archive

A fonte primária para os dados das cartas deve ser a API oficial:

-   Documentação: https://api-docs.gatcg.com/

Consulte a documentação antes de implementar ou modificar a integração.
Verifique endpoints, parâmetros, paginação, modelos de resposta,
identificadores, disponibilidade de imagens, limites e eventuais
mecanismos de autenticação.

### Regras de integração

-   Utilize os identificadores oficiais das cartas como referência
    estável sempre que disponíveis.
-   Consuma os campos efetivamente documentados e retornados pela API.
-   Não presuma nomes, tipos ou formatos de campos sem verificar a
    documentação e as respostas reais.
-   Não mantenha uma base manual redundante quando os mesmos dados
    puderem ser obtidos da API.
-   Centralize chamadas HTTP em uma camada de serviço.
-   Trate indisponibilidade, timeout, respostas inválidas, erros HTTP e
    mudanças inesperadas no formato dos dados.
-   Implemente cache apropriado para reduzir chamadas repetidas e
    acelerar a navegação.
-   Defina uma estratégia explícita de atualização e expiração do cache.
-   Evite fazer uma requisição por carta ou por componente quando uma
    consulta agrupada ou uma carga local puder resolver o caso.
-   Não exponha chaves ou segredos no código do cliente. Se a API exigir
    credenciais, mantenha-as em ambiente seguro no servidor.
-   Mantenha a aplicação utilizável com dados previamente carregados
    quando a API estiver temporariamente indisponível, quando isso for
    tecnicamente possível.

A API pode evoluir. Isole sua implementação para que alterações nos
endpoints não exijam mudanças generalizadas na interface.

## 5. Modelo de dados e gerenciamento de decks

Cada deck deve possuir, no mínimo, uma identificação própria e os
metadados necessários à organização, como nome e datas de
criação/atualização, conforme a arquitetura adotada.

Cada categoria deve manter sua própria lista de cartas e quantidades.
Evite representar categorias distintas por convenções frágeis ou texto
livre.

O gerenciamento deve permitir:

-   Criar, renomear, duplicar e excluir decks.
-   Adicionar e remover cartas.
-   Aumentar e diminuir quantidades.
-   Mover cartas entre Main Deck, Material Deck, Sideboard e Maybeboard.
-   Pesquisar cartas durante a edição e adicioná-las sem navegação
    desnecessária.
-   Salvar alterações de maneira confiável.
-   Recuperar os decks após fechar e reabrir a aplicação.
-   Exibir claramente a quantidade de cartas em cada categoria.
-   Avisar sobre alterações não salvas, caso o mecanismo de persistência
    não seja automático.

Não misture a identidade da carta com sua quantidade em uma lista. Uma
entrada de deck deve referenciar a carta por um identificador estável e
manter a quantidade e a categoria separadamente.

## 6. Pesquisa e visualização de cartas

A pesquisa deve ser rápida e permitir, conforme os campos disponíveis na
API:

-   Pesquisa por nome.
-   Filtros por tipo, elemento, custo, raridade e coleção/set.
-   Filtros por outros atributos documentados que sejam úteis.
-   Ordenação por nome, custo, coleção e atributos relevantes.
-   Combinação de múltiplos filtros.
-   Limpeza rápida dos filtros.

Utilize as imagens oficiais fornecidas pela API quando disponíveis.
Ofereça visualização ampliada e acesso aos dados completos da carta.

Considere estratégias de paginação, carregamento sob demanda, debounce
na pesquisa e virtualização de listas quando o volume de dados
justificar. Não introduza essas técnicas sem necessidade mensurável.

A interface deve comunicar estados de carregamento, ausência de
resultados e erros.

## 7. Regras e validação de decks

A validação deve ser baseada nas regras oficiais e no formato
selecionado pelo usuário.

Considere, conforme aplicável e confirmado pelas regras vigentes:

-   Quantidade mínima e máxima de cartas em cada categoria.
-   Limites de cópias.
-   Requisitos relacionados ao Champion.
-   Requisitos e restrições do Material Deck.
-   Regras de Sideboard.
-   Cartas banidas, restritas ou não permitidas.
-   Regras específicas de formatos e eventos.

### Requisitos de implementação

-   Separe as regras da interface.
-   Modele regras por formato, evitando uma única validação rígida para
    todos os ambientes.
-   Identifique a fonte e a versão/data das regras utilizadas sempre que
    possível.
-   Apresente erros e avisos de forma específica, indicando a regra
    violada e as cartas envolvidas.
-   Diferencie erro impeditivo, aviso e informação.
-   Não declare um deck legal se a validação estiver incompleta ou se
    não houver informação suficiente.
-   O Maybeboard não participa da validação de legalidade.
-   Não invente regras. Se uma regra não puder ser confirmada, documente
    a lacuna.

## 8. Estatísticas e análise

As estatísticas devem ser calculadas a partir da composição atual do
deck e atualizadas após alterações.

Considere:

-   Total de cartas por categoria.
-   Curva/distribuição de custos.
-   Distribuição por elemento.
-   Distribuição por tipo.
-   Distribuição por raridade.
-   Quantidade de cópias por carta.

Só exiba métricas que possam ser calculadas corretamente com os dados
disponíveis. Deixe claro quais categorias estão incluídas em cada
cálculo.

## 9. Importação, exportação e compartilhamento

Importação e exportação são funcionalidades centrais do produto, não
recursos secundários.

### Importação

Planeje suporte à importação de decklists em formatos documentados e
verificáveis. O importador deve:

-   Reconhecer o formato de entrada.
-   Validar e apresentar erros por linha ou entrada.
-   Resolver cartas usando identificadores oficiais sempre que possível.
-   Tratar nomes ambíguos sem selecionar silenciosamente uma carta
    incorreta.
-   Mostrar uma prévia antes de salvar ou substituir um deck.
-   Permitir ao usuário escolher como tratar cartas não reconhecidas.
-   Preservar as categorias quando o formato de origem as representar.

### Exportação em múltiplos formatos

O usuário deve poder exportar a decklist em diferentes formatos, com
seleção explícita do destino e pré-visualização quando aplicável.

Priorize:

1.  **Formato oficial do Omnidex:** oferecer exportação compatível com o
    formato oficial de decklist aceito pelo Omnidex. Antes de
    implementar, pesquisar e confirmar a especificação vigente, exemplos
    reais e regras de importação/exportação do Omnidex. Não inventar
    delimitadores, nomes de campos, identificadores ou estrutura. Criar
    testes com exemplos válidos e, se possível, validar a saída com o
    próprio Omnidex.
2.  **Texto simples:** lista legível e fácil de copiar e colar.
3.  **Imagem:** gerar uma representação visual da decklist, adequada
    para compartilhar em redes sociais, comunidades e aplicativos de
    mensagens.
4.  **Formato estruturado:** considerar JSON ou outro formato interno
    documentado para backup, intercâmbio e futuras integrações.

A arquitetura deve permitir adicionar outros formatos sem duplicar a
lógica de composição do deck.

### Exportação para imagem

A exportação para imagem deve:

-   Gerar um arquivo de imagem real, não apenas abrir uma tela que
    dependa de captura manual.
-   Oferecer layout legível e visualmente organizado.
-   Incluir nome do deck e categorias selecionadas.
-   Exibir nomes e quantidades das cartas.
-   Utilizar imagens oficiais das cartas quando apropriado e viável.
-   Permitir escolher se Main Deck, Material Deck, Sideboard e
    Maybeboard serão incluídos.
-   Evitar cortes de conteúdo, textos ilegíveis e imagens distorcidas.
-   Considerar dimensões adequadas para compartilhamento digital.
-   Informar ao usuário quando uma imagem for omitida por
    indisponibilidade de dados.

A exportação de imagem deve funcionar de forma consistente nos
navegadores suportados. Avalie bibliotecas leves ou recursos nativos do
navegador antes de adicionar dependências.

### Regras gerais de exportação

-   Nunca incluir Maybeboard em exportações competitivas por padrão.
-   Permitir incluir Maybeboard quando o usuário selecionar
    explicitamente essa opção.
-   Preservar quantidades e categorias sempre que o formato de destino
    suportar.
-   Informar limitações de formatos que não representem todas as
    categorias.
-   Não descartar cartas silenciosamente.
-   Não afirmar compatibilidade com Omnidex ou outra ferramenta antes de
    validar o formato na prática.

## 10. Persistência, privacidade e portabilidade

Os decks devem permanecer disponíveis entre sessões.

A solução deve:

-   Preservar a composição e os metadados dos decks.
-   Evitar perda de dados em atualizações.
-   Permitir backup e restauração por exportação/importação.
-   Manter os dados do usuário separados dos dados públicos das cartas.
-   Evitar coletar ou transmitir dados pessoais sem necessidade.
-   Preparar a arquitetura para eventual sincronização em nuvem, sem
    implementar infraestrutura desnecessária antecipadamente.

Escolha a persistência de acordo com o escopo e a arquitetura real do
projeto. Não adicione backend ou banco remoto sem requisito concreto.

## 11. Interface, acessibilidade e desempenho

-   Priorize uma interface clara, consistente e de baixa fricção.
-   Dê destaque às imagens das cartas sem prejudicar a leitura de nomes
    e informações.
-   Utilize o espaço da tela de maneira eficiente.
-   Garanta responsividade em desktop, tablet e dispositivos móveis.
-   Ofereça navegação por teclado e estados de foco visíveis.
-   Utilize contraste adequado e textos legíveis.
-   Evite animações excessivas e efeitos que prejudiquem a performance.
-   Evite renderizações e requisições desnecessárias.
-   Otimize imagens e carregamento de listas.
-   Não adicione bibliotecas grandes apenas por conveniência visual.

Tema claro/escuro pode ser implementado se não comprometer as
prioridades de simplicidade e desempenho.

## 12. Arquitetura e qualidade

Mantenha separação clara entre:

-   Interface e componentes visuais.
-   Regras de negócio e validação.
-   Serviços de integração com a API.
-   Persistência.
-   Importadores e exportadores.
-   Tipos e modelos de dados.
-   Testes.

Use tipagem consistente quando suportada pela stack. Prefira componentes
reutilizáveis e funções com responsabilidades bem definidas.

Escreva testes especialmente para:

-   Regras de validação.
-   Contagem e movimentação de cartas entre categorias.
-   Importação e exportação.
-   Compatibilidade do formato Omnidex.
-   Geração de imagens.
-   Persistência e recuperação de decks.
-   Tratamento de erros da API.

## 13. Documentação do repositório

Mantenha a documentação em `docs/` e atualize-a quando necessário.

Documentos recomendados:

-   `docs/ARCHITECTURE.md` --- arquitetura e principais módulos.
-   `docs/API-INTEGRATION.md` --- endpoints, modelos, cache e tratamento
    de erros.
-   `docs/GAME-RULES.md` --- fontes e regras de construção
    implementadas.
-   `docs/DECK-VALIDATION.md` --- regras de validação por formato.
-   `docs/IMPORT-EXPORT.md` --- formatos, especificações e exemplos.
-   `ROADMAP.md` --- etapas, prioridades e status do desenvolvimento.

Não documente como concluído algo que ainda não foi implementado ou
testado.

## 14. Critérios de conclusão de uma tarefa

Uma tarefa só deve ser considerada concluída quando:

-   O comportamento solicitado estiver implementado.
-   Os casos relevantes estiverem cobertos por testes ou verificações
    apropriadas.
-   Não houver erros novos conhecidos.
-   A interface apresentar estados de sucesso, erro e carregamento
    quando aplicável.
-   A documentação afetada estiver atualizada.
-   As limitações restantes forem informadas claramente.

Ao final de cada tarefa, apresente um resumo objetivo com: 1. O que foi
implementado. 2. Arquivos ou áreas alteradas. 3. Testes e verificações
executados. 4. Limitações ou próximos passos.

## 15. Regra de prioridade

Quando houver conflito entre rapidez de implementação e confiabilidade,
priorize a confiabilidade. Quando houver conflito entre adicionar
funcionalidades e manter o produto leve e fácil de usar, priorize a
solução mais simples que atenda corretamente ao requisito.
