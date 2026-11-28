# 09 — Log de resultados de torneios

Status: **implementada** (2026-11-27, versão 0.13.0; Fase 25 do `ROADMAP.md`). As verificações
técnicas de §12 que dependem do banco real (políticas do bucket, cota e limite por minuto) ficam
para depois de aplicar as migrações. Diferenças de nome em relação ao texto abaixo: o tipo do
resultado chama `RoundResult` no código (`MatchResult` já existia no core), e rótulo de rodada
vazio significa o padrão "Rodada N" pela posição.

**Acréscimos de 2026-11-28 (versão 0.13.1, decisões do usuário no redesign):** resultado **no
show** (o oponente não apareceu: conta como vitória, mostrado à parte como o bye; guarda o
oponente se o jogador souber; sem dado, placar nem quem começou; fora das estatísticas por
Champion) e **torneio finalizado** (só leitura até reabrir, no lugar do seletor
Editar/Visualizar). Esquema do torneio na versão 2.

**Acréscimo de 2026-11-28 (versão 0.13.2):** exportar o torneio como **imagem** (referência do
usuário), com nomes dos oponentes desligados por padrão, como no §7. Detalhes em
`docs/IMPORT-EXPORT.md` §7.

## 1. Objetivo

Uma seção nova, **Torneios**, em que o jogador registra os torneios que jogou e, dentro de cada um,
as **rodadas**: contra qual Champion/deck jogou, nome do oponente, Bo1 ou Bo3 (com o placar),
se ganhou o dado, resultado (vitória, derrota ou empate) e um comentário curto. O app calcula o
retrospecto e estatísticas simples.

É um **diário pessoal**, privado: fica no navegador e sincroniza com a conta, como decks e
tierlists. **Não** é a ideia de "meta e torneios" descartada em 2026-11-24 (estatísticas públicas
de eventos); nada aqui é público ou agregado entre usuários.

## 2. Pedido do usuário (2026-11-27)

Por rodada: Champion e/ou nome do deck enfrentado; nome do oponente; comentário breve; indicador
de Bo1/Bo3 e de como foi (placar); se ganhou o dado; empate, vitória ou derrota.

Respostas às dúvidas (usuário, 2026-11-27):

- **Bye** é uma opção de resultado que o jogador escolhe.
- **Empate intencional** é registrado como empate comum, sem marcador próprio.
- **Dado:** seguir as regras de torneio (§2.1).
- **Bye conta como vitória** em tudo: no retrospecto e na % de vitórias.
- **Champion adversário:** quem decide qual carta foi enfrentada é o jogador que faz o registro. O
  app não junta níveis nem linhagens por conta própria.
- **Lista usada:** opcional. O jogador pode **enviar uma foto da lista** ou **escolher uma das
  decklists salvas**, ou não guardar nada (§4.1). **Uma foto por torneio basta.**
- **Limites da foto:** os valores desta spec são iniciais; o usuário vai testar com fotos reais
  depois da implementação e ajustar.

## 2.1 Regras de torneio verificadas (trg.gatcg.com, 2026-11-27)

| Fato | Fonte |
| --- | --- |
| No **primeiro jogo de uma rodada**, o primeiro jogador é sorteado (moeda, dado etc.), e **o sorteado começa jogando**: não há escolha. | Tournament Mechanics → Start of Game Procedures, passo 5 |
| No **primeiro jogo de uma rodada de playoff**, não há sorteio: **o jogador de melhor colocação escolhe** quem começa. | mesma página, passo 5 |
| Do **segundo jogo em diante**, **quem perdeu o jogo anterior escolhe** se começa ou não. Se não declarar, começa. | mesma página, depois do passo 7 |
| Jogo anterior empatado: quem começou o jogo empatado começa o próximo. | mesma página |
| **Bye** conta como **vitória na partida**, registrada como 2-0-0 (V-D-E, Bo3). | Format Conventions → Tournament Byes |
| Empates intencionais são permitidos se não envolverem suborno ou aposta, e só antes do primeiro jogo da partida. | Format Conventions → Match Results |
| Resultados não podem ser decididos por moeda, dado ou outros jogos. | mesma página |

Consequências para o modelo:

- "Ganhou o dado" só existe no **jogo 1 de rodadas que não são playoff**, e quer dizer **"comecei
  jogando o jogo 1"**. Nos jogos seguintes do Bo3 não há dado: decide quem perdeu o jogo anterior.
  Não registrar dado por jogo.
- No playoff, o campo equivalente é **quem começou o jogo 1**, decidido pela colocação.
- Por isso o dado é registrado como **quem começou o jogo 1** mais **como isso foi decidido**
  (sorteio ou colocação no playoff). A interface continua perguntando "Ganhou o dado?" nas rodadas
  normais.
- Bye vale como vitória no retrospecto, mas não tem oponente, dado nem placar jogado.

## 3. Escopo

Dentro: criar, editar, duplicar e excluir torneios; adicionar, editar, reordenar e excluir rodadas;
ligar o torneio a um deck salvo (opcional); estatísticas; exportar CSV e texto; sincronização.

Fora (por ora): importar resultados do Omnidex (não há API pública conhecida para o histórico do
jogador; reavaliar só com documentação oficial); compartilhar publicamente; registrar jogo a jogo
quem começou; placar de vida (o contador de dano já existe e é separado).

## 4. Modelo (`packages/core/src/domain/tournament.ts`)

```ts
export const TOURNAMENT_SCHEMA_VERSION = 1;

export type MatchResult = 'win' | 'loss' | 'draw' | 'bye'; // empate intencional = 'draw'
export type MatchType = 'bo1' | 'bo3';
export type RoundStage = 'swiss' | 'playoff';

/** Quem começou o jogo 1 e como foi decidido (TRG, §2.1). */
export interface FirstGameStart {
  readonly decidedBy: 'random' | 'standing'; // 'random' na rodada normal; 'standing' no playoff
  readonly iStarted: boolean;                // rodada normal: true = ganhou o dado
}

export interface OpponentChampion {
  readonly cardId: CardId | null;  // null quando digitado à mão (carta fora do catálogo)
  readonly name: string;           // snapshot do nome, sempre preenchido
}

export interface TournamentRound {
  readonly id: string;
  readonly label: string;                      // padrão "Rodada N"; editável ("Top 8")
  readonly stage: RoundStage;                  // padrão 'swiss'
  readonly opponentName: string;               // opcional ('' = não informado), até 60
  readonly opponentChampion: OpponentChampion | null;
  readonly opponentDeckName: string;           // opcional, até 60 ("Slimes", "Arthur aggro")
  readonly matchType: MatchType;
  readonly games: { readonly wins: number; readonly losses: number; readonly draws: number } | null; // placar em jogos; null = não informado
  readonly firstGameStart: FirstGameStart | null; // null = não registrado; só o jogo 1 (§2.1)
  readonly result: MatchResult;
  readonly comment: string;                    // até 500
}

export interface Tournament {
  readonly schemaVersion: typeof TOURNAMENT_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;                       // até 80
  readonly date: string;                       // YYYY-MM-DD (data local do evento)
  readonly location: string;                   // opcional, até 80 (loja, cidade)
  readonly format: FormatId;                   // mesmos formatos do deck
  readonly deck: { readonly deckId: string | null; readonly name: string; readonly champion: string | null } | null; // identificação do deck usado (opcional)
  readonly list: TournamentList | null;        // lista usada (opcional, §4.1)
  readonly placement: string;                  // opcional ("3º", "Top 8"), até 20
  readonly playerCount: number | null;
  readonly notes: string;                      // até 1000
  readonly rounds: readonly TournamentRound[]; // até 30
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: number;
}
```

Regras:

- `deck` identifica o deck usado (nome e Champion, digitados ou copiados de uma decklist salva).
  `deckId` serve só para abrir o deck atual, se ainda existir.
- `list` guarda **a lista usada naquele dia**, se o jogador quiser (§4.1). Nada é guardado por
  padrão.
- `games` precisa ser coerente com `matchType` (Bo1: no máximo 1 jogo no total; Bo3: no máximo
  3 jogos, e ninguém passa de 2 vitórias). O `result` é **escolhido pelo usuário**, e o placar é
  opcional. Se os dois não baterem (ex. 2–1 marcado como derrota), a interface **avisa e não
  corrige**: há casos reais, como fim de tempo, punições e concessões. Não implementar regra de
  tempo ou de desempate sem ler o TRG.
- `firstGameStart.decidedBy` acompanha `stage`: `'random'` em `'swiss'` e `'standing'` em
  `'playoff'`. Ao trocar o `stage`, a operação ajusta `decidedBy` e mantém `iStarted`.
- **Bye** (`result: 'bye'`): oponente, Champion, deck do oponente e `firstGameStart` ficam vazios
  (`''`/`null`), e `games` fica `null`. O placar oficial 2-0-0 é derivado onde precisar (exportação),
  não digitado. Ao mudar uma rodada para bye, a interface avisa antes de limpar os campos já
  preenchidos (com desfazer). O comentário continua permitido.
- Operações puras em `tournament-ops.ts`: criar, renomear, atualizar campos, adicionar/editar/
  mover/excluir rodada (renumera rótulos padrão "Rodada N" e preserva rótulos editados),
  duplicar torneio (sem rodadas, opcional).
- Esquema e migrações no padrão de `tierlist-repository.ts` (`parseStoredTournament`), sem
  descartar registro ilegível.

### 4.1 Lista usada: decklist salva ou foto

```ts
export type TournamentList =
  | { readonly kind: 'decklist'; readonly code: string; readonly sourceDeckId: string | null; readonly savedAt: string } // código GADB1
  | { readonly kind: 'photo'; readonly photoId: string; readonly mime: 'image/webp' | 'image/jpeg'; readonly width: number; readonly height: number; readonly bytes: number; readonly savedAt: string };
```

- **Decklist salva:** o jogador escolhe um dos decks salvos (e, se quiser, uma das versões salvas
  do deck, da Fase 7). O app guarda o **código GADB1 naquele momento**: é uma cópia. Editar ou
  excluir o deck depois não muda o registro. No torneio, a lista abre no visualizador de deck
  compartilhado (somente leitura), com "Salvar uma cópia" e as exportações de sempre. Ao escolher
  o deck, `deck.name` e `deck.champion` são preenchidos se estiverem vazios.
- **Foto:** o jogador tira ou escolhe **uma** foto da lista (no máximo uma por torneio, decisão do
  usuário) (`<input type="file" accept="image/*"
  capture="environment">`). O tratamento segue o de `account/avatar-image.ts`, mas com tamanho
  pensado para manter o texto legível:
  - orientação correta e **sem metadados do arquivo original** (como localização);
  - lado maior até 2000 px, WebP (JPEG onde não houver), alvo de até 800 KB, reduzindo a qualidade
    e depois as dimensões até caber. **Valores iniciais, a ajustar depois dos testes do usuário:**
    deixe-os como constantes nomeadas num só lugar (ex. `TOURNAMENT_PHOTO_LIMITS` no `core`) e use
    as mesmas no app e na migração do bucket;
  - imagem que não decodifica ou não cabe: mensagem clara, nada é salvo.
  A foto aparece em tamanho cheio ao tocar (com zoom do navegador), e pode ser trocada ou removida.
- Só uma das duas por torneio. Trocar uma pela outra pede confirmação e tem desfazer.
- O jogador pode não guardar lista nenhuma.

**Onde a foto fica:**

- **No navegador:** o arquivo vai num object store próprio, `tournamentPhotos` (blob por
  `photoId`), no mesmo `user-db.ts`. O registro do torneio guarda só os metadados acima. Assim o
  JSON sincronizado continua pequeno: o limite de 1 MB por registro de `user_records` não pode ser
  gasto com imagem.
- **Na conta:** bucket **privado** `tournament-photos` no Storage do Supabase. Não usar o
  `share-previews`, que é público. Caminho `<user_id>/<photoId>.webp|jpg`, só WebP e JPEG, até
  1 MB, e cada conta lê, envia, substitui e apaga só a própria pasta (políticas como as do
  `share-previews`, mas **também** para leitura).
  - O envio é feito depois de salvar o torneio no navegador, com nova tentativa na próxima
    sincronização se falhar ou se estiver sem conexão (fila de pendências).
  - Em outro aparelho: o torneio chega pela sincronização e a foto é baixada sob demanda pela API
    autenticada do Storage, guardada no `tournamentPhotos` local e mostrada com `blob:` (a CSP já
    aceita `blob:` em `img-src` e `*.supabase.co` em `connect-src`; não precisa mudar).
  - Remover a foto, trocar a foto, excluir o torneio ou excluir a conta apaga o arquivo **pela
    API do Storage**, antes de apagar o registro. É a mesma regra já documentada para o
    `share-previews` em `ACCOUNTS.md` §8: por SQL, os arquivos ficariam órfãos. Se apagar o arquivo
    falhar, registrar a pendência e tentar de novo, sem impedir a exclusão do torneio.
  - Contar as fotos no limite de gravações por minuto já existente, e limitar a **200 fotos por
    conta** (política do bucket ou checagem no app; conferir o que o Supabase permite ao aplicar a
    migração).
- Sem conta: a foto fica só no navegador, e a interface diz isso.

### 4.2 Estatísticas (`packages/core/src/stats/tournament-stats.ts`)

Sobre um torneio ou sobre um conjunto filtrado (período, formato, deck usado):

- retrospecto em partidas `V-D-E`, com o bye contado como vitória (TRG) e o número de byes
  mostrado à parte ("4-1-0, com 1 bye");
- retrospecto em jogos, só das rodadas com placar (o bye entra como 2-0-0 no Bo3 e 1-0-0 no Bo1,
  como no TRG);
- % de vitórias em partidas, com o **bye contado como vitória** (decisão do usuário) e os empates
  no total; mostrar a fórmula na tela;
- **por Champion adversário**, exatamente como o jogador registrou: agrupado pela carta escolhida
  (`cardId`), ou pelo nome digitado quando `cardId` é `null`. **Sem juntar** níveis ou linhagens
  automaticamente. Byes fora (não há adversário). Partidas, `V-D-E` e %;
- **dado** (só rodadas normais com `firstGameStart.decidedBy === 'random'`): % de dados ganhos e
  % de vitória quando ganhou × quando perdeu o dado. Mostrar quantas rodadas ficaram de fora;
- **começar o jogo 1** (todas as rodadas com `firstGameStart`, inclusive playoff): % de vitória
  começando × não começando;
- Bo1 × Bo3.

Com poucas partidas, mostrar o número de partidas junto de toda porcentagem (ex. "67% · 3
partidas"), sem destacar tendências.

## 5. Persistência e sincronização

- IndexedDB: novos object stores `tournaments` e `tournamentPhotos` (§4.1) em `user-db.ts` (sobe a versão preservando decks,
  wantlists, tierlists e `syncBases`; teste de atualização a partir da versão atual).
- `tournamentSyncCollection` em `core/sync/collections.ts`, no molde de `tierlistSyncCollection`.
- Migração do Supabase `…_user_records_tournament.sql`: ampliar `user_records_kind_check` para
  `('deck', 'wantlist', 'tierlist', 'tournament')`, no mesmo molde de
  `20261124000000_user_records_tierlist.sql`. **Aplicar antes do deploy** da versão que sincroniza
  torneios (as versões anteriores ignoram tipos desconhecidos, como já documentado para tierlists).
  Torneios contam no limite de 2000 registros por conta.
- Migração do Supabase `…_tournament_photos.sql`: bucket **privado** `tournament-photos` e suas
  políticas (§4.1), no molde do `share-previews` em `20261124000100_shared_links.sql`, mas sem
  leitura pública. Conferir no painel se `file_size_limit` e `allowed_mime_types` foram aplicados
  (pendência já anotada para o `share-previews` em `ACCOUNTS.md` §8).

## 6. Interface (`apps/web/src/features/tournaments/`)

- Rotas `#/tournaments` (lista) e `#/tournaments/<id>` (torneio). Item **Torneios** na navegação.
- **Lista**: cartões com nome, data, deck/Champion usado, retrospecto `V-D-E` e colocação;
  ordenada por data (mais recente primeiro); busca por nome; bloco de estatísticas gerais no topo
  (recolhível), com filtros de período, formato e deck.
- **Torneio**: cabeçalho com os dados do evento (editáveis), retrospecto e as rodadas em lista.
  Seção **"Lista usada"**: vazia, com dois botões ("Escolher decklist salva" e "Enviar foto da
  lista"); com decklist, mostra nome, Champion e "Ver lista"; com foto, uma miniatura que abre em
  tamanho cheio. Estado de envio da foto quando há conta: "Salva neste aparelho", "Enviando…",
  "Salva na conta" ou "Falha ao enviar, nova tentativa na próxima sincronização".
- **Adicionar rodada** pensado para o **celular, no meio do evento**:
  - formulário curto com o rótulo pré-preenchido ("Rodada 4");
  - **Resultado**: quatro botões grandes (Vitória / Derrota / Empate / Bye). Com Bye, o resto do
    formulário some, exceto o comentário. A ajuda do Empate diz que empate intencional entra
    aqui;
  - **Fase**: Normal / Playoff (padrão Normal; a próxima rodada herda a fase da anterior);
  - **Bo1 / Bo3**: alternância; no Bo3, placar com botões +/− para vitórias, derrotas e empates
    de jogos (validação da §4);
  - **Rodada normal: "Ganhou o dado?"** Sim / Não / Não lembro, com ajuda curta: "Quem ganha o
    sorteio começa o jogo 1. Nos jogos seguintes, quem perdeu escolhe";
  - **Playoff: "Quem começou o jogo 1?"** Eu / Oponente / Não lembro, com ajuda: "No playoff,
    quem está mais bem colocado escolhe";
  - **Champion do oponente**: o jogador escolhe a carta que enfrentou, numa busca nas cartas
    `CHAMPION` do catálogo (reaproveite `core/catalog/search`), com os Champions que ele já
    registrou aparecendo primeiro. Sem catálogo ou sem resultado, aceitar o nome digitado
    (`cardId: null`);
  - nome do oponente, nome do deck dele e comentário, opcionais;
  - salvar automático, como no resto do app (`deck-saver`), com desfazer para exclusão.
- Rodada na lista: linha compacta com resultado (cor + texto, nunca só cor), Champion, placar,
  marcador de quem começou o jogo 1 (com texto acessível: "ganhou o dado", "começou" ou "não
  começou") e o começo do comentário. Bye aparece como "Bye", sem os demais campos.
- Modos Editar/Visualizar como no deck (`ARCHITECTURE.md` §5.13).
- Textos (rótulos dos resultados, "Rodada N", fórmula da %) em `en`/`pt-BR`; datas com
  `Intl.DateTimeFormat`.
- Acessibilidade: grupos de botões como `radiogroup`; `aria-live` ao salvar e excluir rodada;
  axe nos três temas.

## 7. Privacidade

- O **nome do oponente** é dado de outra pessoa, digitado pelo usuário. Ele é opcional, fica só no
  navegador e na conta do próprio usuário (privada, RLS), e **não sai do app por padrão**: na
  exportação, a opção "Incluir nomes dos oponentes" vem desmarcada.
- A **foto da lista** pode mostrar mais do que a lista (mesa, nome do jogador na folha). O app tira
  os metadados do arquivo, mas não o conteúdo da imagem: a interface sugere enquadrar só a lista.
  A foto fica num bucket **privado**, nunca numa URL pública, e não entra em nenhum link ou
  exportação compartilhável.
- Atualizar `/privacy.html`: o log de torneios, a foto da lista e onde ela fica.
- Excluir a conta apaga os torneios (já coberto pelo `on delete cascade` de `user_records`) e as
  fotos (pela API do Storage, antes de `delete_my_account`, como no §4.1).

## 8. Exportação

- **CSV** (uma linha por rodada; UTF-8 com BOM para abrir no Excel; colunas: torneio, data,
  formato, deck usado, rodada, fase, resultado, tipo, placar, quem começou o jogo 1, como foi
  decidido, Champion do oponente, deck do oponente, nome do oponente [só se marcado],
  comentário). Bye sai com resultado "bye" e placar "2-0-0" no Bo3 ou "1-0-0" no Bo1. Escapar
  aspas e quebras de linha.
- **Texto** para colar em grupos: "Nome do torneio — 4-1-0 · 3º lugar", e uma linha por rodada.
- CSV e texto indicam se havia lista ("decklist" / "foto" / vazio). A foto não vai no CSV; o
  código da decklist pode ir numa coluna opcional.
- Torneios entram no backup que já existir para decks e tierlists, se houver um backup geral;
  caso contrário, CSV e sincronização bastam nesta entrega.
- Imagem de resumo: fora desta entrega (reavaliar com feedback).

## 9. Testes

- `tournament-ops.test.ts`: rodadas (adicionar, mover, renumerar preservando rótulos editados,
  excluir), limites, coerência de placar (avisa sem corrigir), trocar para bye limpa os campos,
  trocar a fase ajusta `decidedBy`.
- `tournament-repository.test.ts`: esquema, registro corrompido, versão desconhecida.
- `tournament-stats.test.ts`: bye como vitória no retrospecto, na % e no placar em jogos; byes
  fora do agrupamento por Champion; por Champion (com e sem `cardId`, sem juntar níveis), dado só em rodadas normais, começar o jogo 1 incluindo playoff, valores
  nulos, Bo1 × Bo3, conjunto vazio.
- CSV: escape, BOM, nomes de oponentes omitidos por padrão.
- Lista usada: decklist guarda o código do momento (editar o deck depois não muda); trocar entre
  foto e decklist; preparo da foto (orientação, sem metadados, limite de tamanho, arquivo
  inválido), com imagens de teste geradas no próprio teste.
- Foto na conta (Supabase simulado): envio após salvar, fila quando offline, download em outro
  aparelho, exclusão pela API do Storage ao remover, trocar, excluir o torneio e excluir a conta.
- **Conferir no banco real**, depois de aplicar a migração: as políticas do bucket privado com dois
  usuários e com `anon` (ninguém lê a foto de outro).
- Sincronização com o novo `kind`; banco do navegador atualizado sem perda.
- e2e `e2e/tournaments.e2e.mjs` (celular e desktop): criar torneio, escolher a decklist da
  fixture como lista usada, trocar por uma foto, adicionar rodadas Bo1, Bo3 e bye, aviso de placar incoerente, estatísticas, exportar CSV; axe.

## 10. Documentação e versão

`ARCHITECTURE.md` (módulos e §5.x), `ACCOUNTS.md` (novo `kind` e o bucket privado `tournament-photos`), `DEPLOYMENT.md` (migração a
rodar antes do deploy), `IMPORT-EXPORT.md` (CSV e texto), `ROADMAP.md` (fase nova e nota no
backlog distinguindo do "meta e torneios" descartado), `CHANGELOG.md` e versão (`y`).

## 11. Ordem de implementação

1. Modelo, operações, esquema e estatísticas com testes.
2. Persistência e lista de torneios.
3. Tela do torneio e formulário de rodada (celular primeiro).
4. Estatísticas na interface.
5. Lista usada: decklist salva; depois a foto no navegador.
6. CSV e texto.
7. Sincronização (migração do `kind` antes do deploy), depois a foto na conta (bucket privado).
8. e2e, privacidade, documentação, versão.

## 12. Dúvidas em aberto

Resolvidas em 2026-11-27:
- bye como resultado próprio, contado como vitória também na %;
- empate intencional como empate;
- dado só no jogo 1, conforme o TRG (§2.1);
- Champion adversário agrupado como o jogador registrou, sem juntar níveis;
- lista usada opcional, por foto ou decklist salva.

- uma foto da lista por torneio;
- limites da foto (800 KB comprimida, 2000 px, 1 MB no bucket, 200 por conta) como valores
  iniciais, testados pelo usuário depois.

Sem dúvidas de produto em aberto. Verificações técnicas que ficam para quem implementar
(registrar o resultado na documentação, sem bloquear o resto):

1. Se o `insert` que cria o bucket aplica `file_size_limit` e `allowed_mime_types` (mesma pendência
   do `share-previews`).
2. Qual a melhor forma de limitar 200 fotos por conta (política do Storage, gatilho ou checagem no
   app), conforme o que o Supabase permite.
3. As políticas do bucket privado com dois usuários reais e com `anon`, depois de aplicar a
   migração (§9).
