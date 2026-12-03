# 12 — Binder (coleção pessoal)

Status: **implementado em 2026-12-03, versão 0.15.0** (Fase 28 do ROADMAP). O que mudou em relação a
este texto está na §15, no fim. Pedido do
usuário em 2026-12-03: uma coleção pessoal de cartas no Archivist, numa categoria chamada **Binder**,
com um ícone de pasta parecido com as _trade binders_ dos TCGs.

Versão prevista: o próximo `y` livre quando for entregue (a Fase 27 prevê 0.15.0; se ela ainda não
tiver saído, o Binder pode ser a 0.15.0 e a Fase 27 vira 0.16.0, ou o contrário; ver `CHANGELOG.md`).

## 1. Objetivo

O jogador registra **as cartas que possui** (qual carta, qual edição, qual acabamento, quantas cópias),
organizadas em um ou mais binders com nome, e usa esse registro para:

1. Ver e editar o que tem, com a arte oficial da edição, busca e filtros do catálogo já existentes.
2. Saber o **valor de referência** da coleção (preços do TCGplayer, Fase 17), separado por acabamento (Normal, Foil e os padrões Curio).
3. Sincronizar entre aparelhos com a conta, como decks, wantlists, tierlists e torneios.
4. Exportar e importar (texto e CSV) e fazer backup.

O Binder é **organização pessoal**: sem regras de jogo, sem validação de legalidade e sem estatísticas
de deckbuilding (mesma linha da wantlist, `ARCHITECTURE.md` §5.9). **Não** é inventário de venda, não
guarda preço pago, não é público e não está ligado a nenhuma loja.

## 2. Decisões

### 2.1 Do usuário (pedido de 2026-12-03)

| Decisão | Detalhe |
| --- | --- |
| Nome da categoria | **Binder** (em inglês nos dois idiomas, como "Wantlist" e "Tierlist" já são) |
| Ícone | Pasta/fichário no estilo das trade binders (capa com argolas na lateral e bolsos de cartas); novo, diferente do `FolderIcon` (pastas de decks) e do `WantlistIcon` (marcador). Desenho em §6.1 |
| Natureza | Coleção pessoal do usuário |
| **Vários binders** | O usuário pode criar mais de um binder, como as wantlists (confirmado em 2026-12-03) |
| **Condição da carta** | O usuário define a qualidade (condição) de cada carta que tem na coleção real; é campo próprio, não observação livre (confirmado em 2026-12-03) |
| **Escala de condição** | A proposta foi aceita: NM, LP, MP, HP, DMG (a do TCGplayer), padrão NM (2026-12-03) |
| **Curio Foil** | Existe no Grand Archive e é acabamento da coleção, além do Foil comum. Os padrões novos (Aurora, Interference) entram como **acabamentos separados** (2026-12-03; pesquisa em §3.1) |
| **Preço do Curio Foil** | **Entra nesta entrega** (extensão do snapshot de preços, §7.1), porque vai ajudar o site inteiro depois (2026-12-03) |
| **Navegação do celular** | Fora do escopo desta feature. O usuário prevê reformular a navegação do celular no futuro para acomodar mais funções; nesta entrega o Binder não mexe nela (2026-12-03) |

### 2.2 Propostas (as ainda abertas estão na §12)

| Decisão | Motivo |
| --- | --- |
| ~~Vários binders~~ → **confirmado** (§2.1). Cada binder tem nome, como as wantlists e os fichários físicos | Mesmo padrão de registro, repositório, sincronização e telas já existentes; resolve o limite de tamanho por registro (§5.5); permite "Binder de trocas", "Foils" etc. |
| Entrada = **carta + edição + acabamento** (`normal` ou `foil`) + **condição** + quantidade + observação | Quem coleciona precisa saber a edição exata, se é foil e o estado da carta; cópias com condições diferentes são entradas diferentes |
| **Condição** (`NM`, `LP`, `MP`, `HP`, `DMG`) com padrão **NM**, escolhida pelo usuário | Mesma escala do TCGplayer (Near Mint, Lightly Played, Moderately Played, Heavily Played, Damaged; verificada no Mass Entry, `11-WANTLIST-PARA-LOJAS.md` §2.1). Os rótulos exatos que o usuário quer usar estão na §12, dúvida 4 |
| **Edição obrigatória** na entrada (padrão: a edição aberta no detalhe, ou `getDefaultEdition`) | Uma carta física pertence a uma impressão. Evita a ambiguidade do "qualquer versão" da wantlist |
| Acabamento: `normal`, `foil`, `curio-foil`, `curio-foil-aurora` ou `interference-curio-foil`, **escolhido pelo usuário** | A API oficial não tem campo de acabamento e **não tem edição própria para o Curio Foil** (§3.1). O app não valida se a edição existe naquele acabamento: nenhuma fonte verificada diz isso (§12, dúvida 3) |
| Idioma fica na **observação livre** nesta entrega | A API não informa idioma da impressão; campo próprio é decisão futura |
| **Sem compartilhamento público** (link/código) nesta entrega | Evita mexer em `shared_links`, nas validações do servidor e na política de privacidade; coleção é dado pessoal |
| Nada novo é coletado: só `user_records`, como os outros registros | Privacidade e CSP ficam como estão |

## 3. Fatos verificados no código (2026-12-03)

O Binder segue o caminho que a **wantlist** e o **log de torneios** já abriram. O que existe hoje:

| Item | Onde | Observação |
| --- | --- | --- |
| Modelo de wantlist (entrada = carta + `editionId` + quantidade + `nameSnapshot` + `note`; operações puras; erros tipados; `schemaVersion`; `revision`) | `packages/core/src/domain/wantlist.ts` | Base do `binder.ts` |
| Leitura segura e contrato do repositório (`parseStoredWantlist`, `prepareWantlistSave`, `toStoredWantlistRecord`) | `packages/core/src/domain/wantlist-repository.ts` | Registro ilegível é preservado, nunca apagado |
| IndexedDB: banco `ga-deckbuilder-user`, **versão 5** (`decks`, `wantlists`, `syncBases`, `tierlists`, `tournaments`, `tournamentPhotos`); store novo = nova versão + `upgradeUserDb` | `apps/web/src/persistence/user-db.ts` | O Binder será a **versão 6** (`binders`) |
| Repositório IndexedDB genérico (`IndexedDbRecordStore`) | `apps/web/src/persistence/indexeddb-wantlist-repository.ts` (42 linhas) | Binder é um clone fino |
| Sincronização por `SyncCollection` (`kind`, `list`, `save`, `delete`, `parse`, `changed`) | `packages/core/src/sync/collections.ts` | Um `binderSyncCollection` novo |
| Pontos de `account.ts` que citam `tournament` (importação, limpeza local, listagem local, `runSync`): linhas ~9, 23–40, 410–421, 482–483, 552–564 | `apps/web/src/account/account.ts` | Cada um precisa do equivalente de `binder` |
| Tabela `user_records` com `kind` restrito a `deck`, `wantlist`, `tierlist`, `tournament`; trigger de cota (2000 registros por conta) e validação de conteúdo no banco | `supabase/migrations/20261118000000_user_records.sql`, `20261127000000_user_records_tournament.sql`, `20261129000000_server_side_validation.sql` | Migração nova para `'binder'` |
| Validação no banco por tipo: `ur_wantlist_problem`, `ur_tournament_problem`, despacho em `user_records_problem` (`case p_kind`), limites em `user_records_limits()` | `20261129000000_server_side_validation.sql` (linhas ~386, ~562, ~641–686) | Criar `ur_binder_problem` |
| Limites únicos e chaves de primeiro nível por tipo (`RECORD_LIMITS`, `RECORD_KEYS`); teste de paridade com o SQL | `packages/core/src/domain/limits.ts`, `apps/web/test/record-limits.test.ts` | Acrescentar `binder` |
| Compatibilidade: apps anteriores ignoram `kind` desconhecido na nuvem; **a migração deve ser aplicada antes do deploy** | comentário da migração `…_user_records_tournament.sql` e `docs/ACCOUNTS.md` | Mesma ordem de publicação |
| Rotas por hash (`#/wants`, `#/tournaments`…) e união `Route` | `apps/web/src/routing.ts` | `#/binders`, `#/binders/:id` |
| Ícones de traço (`StrokeIcon`, `viewBox 24`, `strokeWidth 1.9`, `currentColor`) | `apps/web/src/ui/icons.tsx` | `BinderIcon` novo |
| Preço de referência da wantlist e do deck (Normal e Foil separados; `marketPrice`, senão `lowPrice`; edição exata via `productId`) | `packages/core/src/prices/` (`want-price.ts`, `deck-price.ts`, `match.ts`), `docs/PRICES.md` | Reaproveitar para `binder-price.ts` |
| Textos só em dicionários | `apps/web/src/i18n/en.ts` e `pt-BR.ts`, erros em `i18n/wantlist-errors.ts` | Seguir o padrão |

### 3.1 Curio Foil (pesquisado em 2026-12-03)

| Item | Verificado |
| --- | --- |
| O que é | Padrão de foil "fraturado" para cartas comuns e incomuns que **não são Champion**, população de apenas 100 por carta; apresentado pelo perfil oficial do jogo (X, @grandarchivetcg) para os boosters de **Phantom Monarchs** (lançamento 2025-12-05) |
| Aurora | O mesmo perfil anunciou em 2026-02-23, para **Radiant Origins** (lançamento 2026-04-03), o "Curio Foil Aurora" (comuns e incomuns que não são Champion). Só o título da publicação foi lido. Lojas listam as cartas de Radiant Origins como "(Curio Foil)", sem "Aurora" no nome do produto: **como o TCGplayer nomeia o Aurora não está verificado** (§7.1) |
| "Armaments" | **Não é acabamento no catálogo do Archivist: é um set.** `RDOA` ("Radiant Origins: Armaments", 21 edições) e `FTCA` ("Fractured Crown: Armaments", 26) existem como coleções do catálogo oficial, então já são **edições**. Por isso o "Armaments" **não entra na lista de acabamentos** (seria duplicar a coleção). Se a carta Armaments for foil, vale o acabamento Foil |
| "Interference Curio Foil" | Aparece em lojas e no TCGplayer em cartas do set `.asphodel/paradise` (PRD). Padrão e regras de aparição **não verificados** |
| No TCGplayer | Cada Curio Foil é um **produto separado** ("Nome (Curio Foil)", impressão Foil, mesmo número e raridade da versão comum), com preço próprio e muito acima da comum (ex.: uma comum a cerca de US$ 0,14 e a Curio Foil a cerca de US$ 13 no guia de preços de Phantom Monarchs) |
| No Archivist hoje | `docs/PRICES.md` §2: os sufixos `(Curio Foil)` e `(Interference Curio Foil)` somam **387 produtos que são variantes de acabamento sem edição no catálogo oficial** (o snapshot do catálogo tem 0 edições "curio"). O casamento (`PRICES.md` §5, regra 6) desempata **a favor do produto sem variante no nome**, então o Curio Foil **nunca recebe preço** hoje |

Consequências para o Binder: (1) o Curio Foil **não pode ser uma edição**, tem que ser um acabamento
guardado na entrada; (2) o preço dos padrões Curio não existe no snapshot atual (§7.1); (3) adicionar um
valor à lista de acabamentos depois do lançamento é caro: o banco recusa valor desconhecido até a
migração e **versões antigas do app tratam o registro inteiro como ilegível** (preservado, mas não
aberto). Por isso a lista (`normal`, `foil`, `curio-foil`, `curio-foil-aurora`,
`interference-curio-foil`) deve ser fechada **antes** do primeiro release (§12, dúvida 2).

**Não verificado (resolver na implementação):** (a) quais edições existem em cada acabamento
(catálogo/TCGCSV); (b) quais pontos além dos listados em `account.ts` e no `Home.tsx` tratam cada tipo de registro
(exclusão de conta, "Exportar todos os decks", navegação do celular); (c) o tamanho real de um binder
grande (§5.5). Conferir o código atual antes de começar (`CLAUDE.md` §3): pode ter mudado desde esta data.

## 4. Modelo de dados

`packages/core/src/domain/binder.ts` (puro: sem React, rede nem armazenamento).

```ts
export const BINDER_SCHEMA_VERSION = 1;

export type BinderId = string;
export type BinderFinish =
  | 'normal'
  | 'foil'
  | 'curio-foil'
  | 'curio-foil-aurora'
  | 'interference-curio-foil';   // lista a fechar antes do 1º release (§3.1, §12 dúvida 2)
export type BinderCondition = 'NM' | 'LP' | 'MP' | 'HP' | 'DMG';   // padrão 'NM'

export const BINDER_NAME_MAX_LENGTH = 100;
export const BINDER_NOTES_MAX_LENGTH = 10_000;
export const BINDER_NOTE_MAX_LENGTH = 60;      // observação por carta (igual à wantlist)
export const BINDER_QUANTITY_MAX = 999;
export const BINDER_ENTRIES_MAX = 5_000;       // combinações carta/edição/acabamento/condição por binder (§5.5)

/** Invariantes: no máximo uma entrada por (cardId, editionId, finish, condition); quantity inteiro 1..999. */
export interface BinderEntry {
  readonly cardId: CardId;
  readonly editionId: EditionId;               // obrigatório (decisão proposta §2.2)
  readonly finish: BinderFinish;
  readonly condition: BinderCondition;
  readonly quantity: number;
  readonly nameSnapshot: string;               // exibição sem o catálogo carregado
  readonly note: string;                       // idioma, detalhes livres; vazia quando não há
}

export interface Binder {
  readonly schemaVersion: typeof BINDER_SCHEMA_VERSION;
  readonly id: BinderId;
  readonly name: string;
  readonly entries: readonly BinderEntry[];
  readonly notes: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: number;                   // controle de concorrência, como decks e wantlists
}

export interface BinderKey {
  cardId: CardId;
  editionId: EditionId;
  finish: BinderFinish;
  condition: BinderCondition;
}
```

Operações puras (espelham as da wantlist, com testes): `createBinder`, `normalizeBinderName`,
`normalizeBinderNote`, `addToBinder` (a condição entra como parâmetro, padrão `NM`; soma se a chave já existe; respeita `BINDER_ENTRIES_MAX` com erro
tipado `binder-full`), `setBinderQuantity` (0 remove), `changeBinderQuantity`, `removeFromBinder`,
`setBinderEdition` (junta com entrada existente na edição de destino, somando), `setBinderFinish`
e `setBinderCondition` (idem: juntam com a entrada existente no destino, somando), `setBinderNote`, `renameBinder`, `setBinderNotes`, `touchBinder`, `duplicateBinder`,
`countBinderCards` (soma de cópias), `countBinderUnique` (cartas diferentes por `cardId`),
`countBinderOf(binder, cardId)` (cópias de uma carta somando edições, acabamentos e condições),
`refreshBinderNameSnapshots`, `moveBinderEntries(origem, destino, chaves)` (mover entre binders).

Erros: `BinderOperationError` com `code` (`invalid-name`, `invalid-quantity`, `invalid-note`,
`binder-full`) e `reason`; a interface escolhe a mensagem traduzida (padrão de
`WantlistOperationError`).

`binder-repository.ts`: `BinderRepository` (mesmo contrato do de wantlists), `parseStoredBinder` (valida
tipos, limites de `RECORD_LIMITS.binder` e `CARD_ID_PATTERN`; versão desconhecida ou campo inválido =
registro **ilegível**, preservado), `prepareBinderSave`, `toStoredBinderRecord`.

## 5. Arquitetura por camada

### 5.1 Core

- Exportar `binder` e `binder-repository` em `domain/index.ts`.
- `limits.ts`: `RECORD_LIMITS.binder = { name: BINDER_NAME_MAX_LENGTH * 2, notes, entries: 5_000, note: BINDER_NOTE_MAX_LENGTH * 2, quantity: 999 }` e `RECORD_KEYS.binder = ['schemaVersion','id','name','entries','notes','createdAt','updatedAt','revision']`.
- `sync/collections.ts`: `binderSyncCollection(repo, changed)` com `kind: 'binder'` (cópia do da wantlist). Ampliar o tipo de `kind` em `sync/sync.ts`, se for uma união fechada.
- `prices/binder-price.ts`: ver §7.1.
- `interchange/binder-text.ts` e `binder-csv.ts`: ver §8.

### 5.2 Persistência local (web)

- `user-db.ts`: `USER_DB_VERSION = 6`; em `upgradeUserDb`, `if (oldVersion < 6) db.createObjectStore('binders', { keyPath: 'id' })`; acrescentar `'binders'` a `UserStore`; atualizar o comentário do histórico de versões. Os stores anteriores ficam intactos.
- `persistence/indexeddb-binder-repository.ts` (clone de `indexeddb-wantlist-repository.ts`), `persistence/binder-events.ts` (clone de `wantlist-events.ts`).
- `services.ts`: instanciar o repositório compartilhado.
- `i18n`: `binderStorage` (mensagens do `StoreMessages`) e `binder-errors.ts`.
- Salvamento automático, aviso entre abas e conflito de revisão: **reutilizar o mecanismo que o editor de wantlist usa** (conferir `persistence/deck-saver.ts` e `features/wantlists`); não escrever um novo.

### 5.3 Sincronização com a conta (web)

Em `account/account.ts`, replicar para `binder` cada ponto em que `tournament` aparece (§3): importar
`binderSyncCollection` e o evento; incluir o binder na limpeza local (sair/excluir dados locais), na
listagem local do primeiro login ("trazer os dados deste navegador") e na lista de coleções de
`runSync`. O binder **não** tem arquivos externos (sem equivalente de `tournamentPhotos`).

### 5.4 Banco (Supabase)

Migração nova, p.ex. `supabase/migrations/20261203000000_user_records_binder.sql`:

1. `alter table public.user_records drop constraint user_records_kind_check;` e recriar com `kind in ('deck','wantlist','tierlist','tournament','binder')`; atualizar o `comment on table`.
2. `create or replace function public.user_records_limits()` acrescentando o objeto `binder` com os mesmos números de `RECORD_LIMITS.binder` (cópia do corpo atual da migração `20261129…`, mais o novo item).
3. `create function public.ur_binder_problem(d jsonb)` no estilo de `ur_wantlist_problem` (usa os helpers `ur_text`, `ur_int`, `ur_array`, `ur_card_id`, `ur_one_of(finish, array['normal','foil','curio-foil','curio-foil-aurora','interference-curio-foil'])`, `ur_one_of(condition, array['NM','LP','MP','HP','DMG'])`, `ur_timestamp`; recusa chaves de primeiro nível desconhecidas, quantidade fora de 1..999, mais de 5.000 entradas, textos acima do teto).
4. `create or replace function public.user_records_problem(...)` com `when 'binder' then public.ur_binder_problem(d)` no `case`.
5. Comentário no cabeçalho com a ordem de publicação (como na migração dos torneios): **aplicar antes do deploy da versão do app**; sem ela o envio de um binder é recusado e cada sincronização termina com erro (nada se perde no navegador). Apps antigos ignoram as linhas `binder`.
6. Se as funções `user_records_storage` / cota de bytes (20 MB por conta) filtrarem por `kind`, conferir se o binder entra na soma (deve entrar).

Acrescentar casos ao `supabase/checks/20261129_server_side_validation_tests.sql` (ou arquivo novo): binder
real aceito; quantidade `1e15`, finish `'holo'`, condition `'mint'`, `cardId` malformado, chave extra, 5.001 entradas e
texto gigante **recusados**.

### 5.5 Limites e tamanho (risco principal)

O limite de um registro é **1.000.000 bytes** (`RECORD_LIMITS.recordBytes`). Uma entrada serializa em
~160 bytes (dois ids de 10 caracteres, acabamento, condição, quantidade, nome da carta, observação), então 5.000
entradas ficam em ~800 KB. Um catálogo completo de edições (~5.000) em Normal **e** Foil (e com condições diferentes) passaria de
10.000 entradas e estouraria o limite; por isso o teto de **5.000 entradas por binder** e a divisão em
vários binders (que também é como o jogador organiza a coleção física). A interface mostra o contador
"N / 5.000" perto do limite e uma mensagem clara ao atingi-lo (nunca descartar em silêncio).
**Primeiro passo de implementação:** gerar um binder sintético de 5.000 entradas realistas (nomes
longos incluídos) e medir `JSON.stringify(...).length`; se passar de ~900 KB, reduzir o teto (a condição aumentou a estimativa).

### 5.6 Navegação, rota e ícone

- `routing.ts`: `{ name: 'binders' }` e `{ name: 'binder'; id: string }`, `parseRoute` (`#/binders`, `#/binders/:id`, com `decodeURIComponent` protegido como nas outras), `routeHref`, comentário do cabeçalho e casos em `apps/web/test/routing.test.ts`.
- Link "Binder" no cabeçalho/navegação do **desktop**. **Navegação do celular: fora do escopo** (decisão do usuário, 2026-12-03): ela será repensada à parte para acomodar mais funções. Nesta entrega o Binder fica acessível no celular pelo que for mais simples sem reformular a barra (a página inicial, `#/binders` direto ou o menu existente), sem criar solução própria; conferir `App.tsx` e `styles/mobile-nav.css` só para garantir que nada quebra.
- Página inicial (`Home.tsx`, hub com até 3 itens por lista): incluir até 3 binders.
- `ui/icons.tsx`: `BinderIcon` (§6.1).

## 6. Interface

Seção própria `apps/web/src/features/binders/` (lista, editor, exportação), no mesmo molde de
`features/wantlists/`:

- **Lista** (`#/binders`): cartões com nome, nº de cartas (cópias e diferentes), valor de referência (se
  houver preço), data; criar, renomear, duplicar, excluir (com o aviso/desfazer que a wantlist usa);
  estado vazio explicando o que é o Binder; ordenar/agrupar como a lista de wantlists, se ela tiver.
- **Editor** (`#/binders/:id`): cabeçalho com nome, contadores e valor; grade ou lista (`ViewModeToggle`)
  com a arte da **edição escolhida** (`CardImage`, brilho foil quando o acabamento for foil, como já
  existe em `ui/foil.ts`); em cada carta: ± quantidade, seletor de edição, seletor de
  acabamento (Normal, Foil, Curio Foil, Curio Foil Aurora, Interference Curio Foil), **condição** (seletor NM/LP/MP/HP/DMG), observação, remover; coluna de busca do catálogo (`CatalogPane`) para adicionar com "+"
  (1 cópia, edição padrão, Normal, NM; a arte é a da edição, igual para todos os acabamentos); modo Editar/Visualizar (`EditModeToggle`), desfazer/refazer
  (`lib/edit-history.ts`); filtros e ordenação do catálogo aplicados ao conteúdo do binder (por
  nome, coleção, raridade, custo, elemento) via `core/catalog/search.ts` sobre as cartas do binder.
- **Adicionar de outros lugares:** "Adicionar ao Binder" no detalhe da carta (`CardDetailDialog`, junto
  da wantlist) e no menu de adição do catálogo (`AddToMenu`), com escolha do binder (ou criar um; o
  último usado fica lembrado no navegador, como na wantlist), da edição, do acabamento, da condição e da
  quantidade. Se a carta já está num binder, o detalhe mostra "No Binder: N" (§5.1, `countBinderOf`).
- Estados de carregamento, vazio, erro e registro ilegível (preservado, com explicação) como nas demais
  telas. Teclado, foco visível, `aria-live` nas mudanças dinâmicas, axe nos três temas.
- Textos só em `i18n/en.ts` e `pt-BR.ts`; estilos em `styles/binders.css` (novo, importado em `index.css`).

### 6.1 Ícone do Binder

Fichário visto de frente: capa de cantos arredondados, três argolas atravessando a borda esquerda e
uma grade 2×2 de bolsos para cartas. Traço no padrão dos demais ícones (24×24, `currentColor`,
`strokeLinecap/Linejoin: round`).

```tsx
export function BinderIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M7 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"
        fill="none" stroke="currentColor" strokeWidth="1.9"
        strokeLinecap="round" strokeLinejoin="round"
      />
      <path
        d="M3 7.5h4M3 12h4M3 16.5h4"
        fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"
      />
      <path
        d="M9.5 6.5H13v5H9.5ZM14 6.5h3.5v5H14ZM9.5 12.5H13v5H9.5ZM14 12.5h3.5v5H14Z"
        fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"
      />
    </svg>
  );
}
```

Conferir a legibilidade a 20–24 px nos três temas e ao lado de `WantlistIcon`/`TournamentIcon`; se os
bolsos ficarem "sujos", reduzir para uma grade 1×2 ou trocar por duas linhas de bolso. O ícone faz
parte desta entrega (não depende de arquivo externo).

## 7. Integrações

### 7.1 Valor de referência (entra na primeira entrega)

`core/prices/binder-price.ts`: para cada entrada, o preço da **edição exata** (via `productId` do
snapshot, regra de `match.ts`) no acabamento da entrada (Normal, Foil ou a variante Curio, abaixo); `marketPrice`, senão
`lowPrice` rotulado, como no deck (`docs/PRICES.md`). **Padrões Curio: o preço entra nesta entrega** (decisão do usuário, 2026-12-03). O snapshot atual não os
tem (§3.1: o casamento descarta de propósito os produtos `(Curio Foil)`), então a entrega inclui a
extensão do snapshot:

- `core/prices/match.ts`: nova regra, **separada** da regra de edição (a regra 6 de `PRICES.md` §5
  continua escolhendo o produto sem variante para o preço Normal/Foil). Para cada edição casada, procura
  no mesmo grupo produtos com o **mesmo número e o mesmo nome normalizado** cujo sufixo entre
  parênteses mapeie para um acabamento: `(Curio Foil)` → `curio-foil`, `(Interference Curio Foil)` →
  `interference-curio-foil`. O mapa é uma tabela explícita e testada, nunca um "contém Curio".
- **`curio-foil-aurora`: mapa ainda não verificado.** Não sabemos como o TCGplayer nomeia o Aurora
  (§3.1). Enquanto o nome não for confirmado com os dados reais, o acabamento existe na coleção mas
  fica **sem preço**: o app nunca reaproveita o preço do Curio Foil comum para o Aurora.
- `EditionPrice` ganha `variants?: Partial<Record<BinderFinish, { productId; market; low }>>` (só os
  padrões Curio; Normal e Foil continuam em `normal`/`foil`); `schemaVersion` sobe; guardas
  `isPriceSnapshot` atualizados. Medir o tamanho (hoje 426 KB cru no snapshot de 2026-12-02): são cerca
  de 387 produtos a mais; se passar de ~+30 KB gzip, mover as variantes para um arquivo à parte, como
  prevê a Fase 27 para os nomes. **Fazer junto com a mudança de snapshot da Fase 27**
  (`productName`, `groupId`): uma só subida de `schemaVersion`.
- `PriceMatchReport` conta os casamentos por padrão e lista os Curio sem edição correspondente, para
  revisão; o build continua **nunca falhando por causa de preço**.
- O benefício vai além do Binder: o detalhe da carta e o preço de decks e wantlists podem passar a
  mostrar os padrões Curio quando o usuário escolher esse acabamento (fora desta entrega, só registrar
  no ROADMAP).
- Fixtures reais do TCGCSV (produtos Curio, Interference e, se existir, Aurora de Radiant Origins) com
  origem e data (`CLAUDE.md` §1.1). **Passo 1:** listar os sufixos reais dos 57 grupos de GA para fechar
  o mapa (a consulta manual de 2026-12-03 foi truncada e não achou Aurora nas partes lidas; rodar no
  build, onde há acesso ao TCGCSV).

**A condição não altera o preço:** o preço de referência do TCGplayer vem do produto (mercado geral); o app não desconta LP/MP/HP/DMG e a interface avisa isso junto do valor. Devolve `{ total, priced, unpriced }`: entradas sem
produto ou sem preço **não somam** e a interface diz quantas ficaram de fora (nunca zero silencioso).
Conversão de moeda e formatação pela mesma preferência de moeda já existente. O valor **não** entra em
exportações por padrão (mesma decisão da Fase 17). Conferir `prices/types.ts` para o formato real do
snapshot antes de codar.

### 7.2 Depois da primeira entrega (não implementar sem pedido)

- **Deck × Binder:** no editor de deck, mostrar quantas cópias de cada carta o jogador tem (somando
  edições e acabamentos de todos os binders, pois o deck aceita qualquer impressão) e **enviar as que
  faltam para a wantlist** (reutiliza `addDeckToWantlist`). Pergunta de produto: contar por `cardId` ou
  por edição escolhida no deck?
- **Wantlist → Binder:** botão "Já tenho" que move a entrada da wantlist para um binder.
- **Visão de páginas:** mostrar o binder em páginas 3×3 como um fichário físico (pura apresentação).
- Visão agregada "todas as cartas" somando os binders.
- Compartilhar um binder (somente leitura) por link, se o usuário quiser (exige tocar
  `shared_links` e a validação do servidor, spec 10).

## 8. Importação e exportação

Seguir `CLAUDE.md` §9: nunca descartar carta em silêncio, prévia antes de salvar, ambiguidade nunca
resolvida em silêncio; **não afirmar compatibilidade com ferramenta externa** sem validar.

- **Texto simples** (`interchange/binder-text.ts`): formato próprio, legível, uma carta por linha com
  quantidade, nome, coleção/número, acabamento e condição; documentar em `docs/IMPORT-EXPORT.md` (nova seção,
  ao lado da §5 da wantlist) com exemplos e a lista do que o formato não representa.
- **CSV** (`interchange/binder-csv.ts`): colunas `quantity`, `name`, `set`, `set_code`, `number`,
  `rarity`, `finish`, `condition`, `note`. Mesmas regras de segurança do CSV da Fase 27: UTF-8 **com BOM**,
  separador escolhido (padrão pelo idioma: pt-BR → `;`), aspas RFC 4180, `\r\n`, proteção contra
  injeção de fórmula (célula de texto que começa com `=`, `+`, `-`, `@`, tab ou `\r` ganha apóstrofo).
  Se a Fase 27 já tiver entregue o gerador (`core/store-export/csv.ts`), **reaproveitá-lo** em vez de
  duplicar.
- **Importação (texto/CSV)** com prévia: reconhece o formato, resolve cartas pelo nome + coleção +
  número usando o catálogo, lista as ambíguas e as não reconhecidas e deixa o usuário escolher o que
  fazer; escolhe o binder de destino (novo ou existente); soma quantidades em vez de duplicar entradas.
  Pode ficar para uma segunda etapa da entrega se o prazo apertar (o backup por JSON cobre a
  portabilidade).
- **Backup estruturado:** incluir os binders no backup em lote já existente ("Exportar todos os
  decks"), se o formato permitir; senão, JSON próprio documentado do binder. Conferir como o backup em
  lote é montado hoje antes de decidir.
- **Imagem:** fora desta entrega (não foi pedida).

## 9. Testes

- **core** (`bun test`): operações (adicionar soma, remover, trocar edição/acabamento juntando entradas,
  limite de 5.000, quantidade 0/negativa/`1e15`/não inteira, observação longa, nome vazio/longo,
  mover entre binders); `parseStoredBinder` com registro válido, versão desconhecida, campos inválidos,
  `cardId` malformado e chaves extras (vira ilegível, nunca é apagado); `prepareBinderSave` com
  revisão errada; `binder-price` (edição exata, Normal vs Foil, sem preço, sem produto); texto e CSV
  (BOM, separador, aspas, injeção de fórmula, acentos); `binderSyncCollection` com repositório falso
  (modelo: `sync.test.ts`).
- **web:** repositório IndexedDB (`indexeddb-binder-repository.test.ts`, modelo: o da wantlist);
  **atualização v5 → v6 preservando decks, wantlists, tierlists, torneios e bases de sincronização**
  (modelo: o teste v3 → v4 citado em `ARCHITECTURE.md`, na seção da persistência); `routing.test.ts`; paridade
  `record-limits.test.ts` com o SQL; i18n (mesmas chaves nos dois dicionários).
- **banco:** casos do §5.4 em `supabase/checks/`.
- **e2e** `e2e/binders.e2e.mjs` (modelo: `wantlist.e2e.mjs`): criar, adicionar do catálogo e da busca do
  editor, mudar quantidade/edição/acabamento, persistir após recarregar, excluir com desfazer,
  exportar texto/CSV, importar com prévia, valor de referência, três temas, axe, 360/390/768 px.
- Fixtures só com respostas reais da API, com origem e data registradas nos READMEs (`CLAUDE.md` §1.1).

## 10. Documentação a atualizar ao concluir

`ARCHITECTURE.md` (nova subseção do Binder e a tabela de módulos), `ACCOUNTS.md` (lista de `kind`, §
de migrações e a ordem de publicação), `IMPORT-EXPORT.md` (formatos), `PRICES.md` (valor do binder),
`ROADMAP.md` (Fase 28), `docs/specs/README.md` (linha 12 do índice), `CHANGELOG.md` e a versão em
`apps/web/package.json`, além de `apps/web/public/privacy.html` e `terms.html` (passam a citar os
binders entre os dados guardados na conta). Não registrar como concluído o que não foi testado.

## 11. Ordem de implementação (cada passo termina com `bun run check`)

1. **Medir o limite** (§5.5) com um binder sintético; **listar os sufixos reais dos produtos do TCGCSV** e
   fechar o mapa dos padrões Curio (§7.1); fechar as dúvidas abertas (§12) com o usuário.
2. `core`: `binder.ts`, `binder-repository.ts`, limites e chaves, testes.
3. Persistência: `user-db.ts` v6 (+ teste de upgrade), repositório, eventos, `services.ts`.
4. Sincronização: `binderSyncCollection`, pontos de `account.ts`; testes de sync.
5. **Migração do Supabase** + casos de verificação; aplicar e checar em produção **antes** do deploy
   do app (`ACCOUNTS.md`).
6. Rota, ícone, navegação, i18n.
7. Telas: lista, editor, "Adicionar ao Binder" no catálogo e no detalhe da carta.
8. Valor de referência, incluindo a extensão do snapshot para os padrões Curio (§7.1); fechar o mapa
   de sufixos com os dados reais do TCGCSV **antes** (passo 1) e subir o `schemaVersion` do preço junto
   com a Fase 27.
9. Exportação (texto, CSV), importação com prévia, backup.
10. e2e e axe nos três temas; documentação, `ROADMAP.md`, versão e `CHANGELOG.md`.

## 12. Dúvidas em aberto (resolver com o usuário antes de codar a parte afetada)

1. ~~Um binder só ou vários?~~ **Resolvida (2026-12-03): vários**, como as wantlists.
2. ~~Lista de acabamentos~~ **Resolvida (2026-12-03): padrões separados.** Lista: Normal, Foil, Curio Foil,
   Curio Foil Aurora, Interference Curio Foil. **Armaments não entra** (já é um set/edição no catálogo,
   §3.1): o usuário confirma. Falta confirmar se o Aurora é mesmo um padrão à parte do Curio Foil e como o
   TCGplayer o nomeia (decide o preço, §7.1).
3. ~~Preço do Curio Foil~~ **Resolvida (2026-12-03): entra nesta entrega.** Segue aberto: algum jeito
   confiável de saber **quais edições existem em cada acabamento**? Sem isso, o app aceita qualquer
   combinação e o preço pode vir vazio (mostrado como "sem preço").
4. ~~Condição~~ **Resolvida (2026-12-03):** campo próprio, escala do TCGplayer (NM, LP, MP, HP, DMG),
   padrão NM. O idioma segue na observação livre.
5. ~~Navegação do celular~~ **Fora do escopo (2026-12-03):** será reformulada à parte.
6. O valor da coleção deve aparecer na lista e no cabeçalho do editor, ou só quando o usuário abrir
   um painel de preço (como o deck)?
7. Importação (texto/CSV) entra na primeira entrega ou numa segunda etapa?
8. Em "Deck × Binder" (§7.2), contar por carta (qualquer edição) ou pela edição escolhida no deck?

## 13. Limitações a declarar no fim

- O acabamento (Normal, Foil, Curio Foil) é informado pelo usuário; o app não confere se a edição existe naquele
  acabamento.
- O preço de `curio-foil-aurora` pode ficar vazio até o nome do produto no TCGplayer ser confirmado (§7.1).
- O app não confere se uma edição existe no acabamento escolhido (ex.: Curio Foil de uma carta que não tem esse padrão).
- Valor de referência = preço de mercado do TCGplayer (TCGCSV), não é valor de venda nem preço pago; edições
  sem produto no TCGplayer ficam sem valor (~9% das edições, `PRICES.md` §4).
- Cada binder guarda até 5.000 combinações de carta, edição e acabamento; coleções maiores precisam de
  mais de um binder.
- Sem compartilhamento público, sem imagem exportada e sem integração com lojas nesta entrega.
- A condição é informada pelo usuário e **não altera o valor de referência**.
- A sincronização exige a migração aplicada no Supabase antes do deploy; aparelhos com versões antigas
  do app ignoram os binders (sem apagar nada).

## 14. Fontes da pesquisa sobre Curio Foil (2026-12-03)

- Anúncio do Curio Foil (Phantom Monarchs): https://x.com/grandarchivetcg/status/1984125968634802299
- Novos padrões de Radiant Origins (Curio Foil Aurora e Armaments): https://x.com/grandarchivetcg/status/2025766957618757699
- Guia de preços de Phantom Monarchs no TCGplayer (produtos "(Curio Foil)" separados): https://www.tcgplayer.com/categories/trading-and-collectible-card-games/grand-archive-tcg/price-guides/phantom-monarchs
- Artigo do TCGplayer sobre os foils do jogo: https://www.tcgplayer.com/content/article/Grand-Archive-TCG-Has-the-Best-Foiling-On-the-Market/896586bd-35f3-4cdb-8a58-566a6165a6e7/
- Exemplos de "Interference Curio Foil" (PRD): https://www.coretcg.com/Products/217204/74/24713/Sift---165---Common---Interference-Curio-Foil
- Radiant Origins: Armaments como set de lojas (e Curio Foil de Radiant Origins sem "Aurora" no nome): https://mightymeeple.com/products/prismatic-edge-14-radiant-origins-armaments e https://mightymeeple.com/products/ashfletched-bowman-curio-foil-170-radiant-origins
- Dentro do repositório: `docs/PRICES.md` §2 e §5 (variantes de acabamento sem edição; regra de desempate).

## 15. Como foi implementado (2026-12-03, versão 0.15.0)

Diferenças em relação ao texto acima, todas decididas com o usuário ou medidas:

- **Acabamentos:** só `normal`, `foil` e `curio-foil` (decisão do usuário). Todo padrão Curio (Aurora,
  Interference…) é `curio-foil`; Armaments é set, não acabamento. Nos dados reais do TCGCSV (57 grupos,
  2026-12-03) só existem os sufixos `(Curio Foil)` (250 produtos: PTM, RDO, SP4) e
  `(Interference Curio Foil)` (137: PRD); **não há "Aurora"** em nenhum nome (o Aurora de RDO é listado
  como `(Curio Foil)`). Os 387 ligam a exatamente uma edição; 315 têm preço.
- **Limite:** 4.000 entradas por binder, não 5.000 (§5.5). Medido com o catálogo `26f4beab4145496c`:
  5.000 entradas realistas = 715 KB, mas o pior caso alcançável pela interface (observações de 60
  caracteres em todas, quantidade 999, notas de 10.000) = 1,05 MB; com 4.000, 851 KB.
- **Preço:** `EditionPrice.curio { productId, productName, row? }` em vez de `variants` (um só padrão).
  Linha `Foil` do produto Curio; sem ela, a única linha do produto (um caso real rotulado `Normal`).
  Tamanho: +9 KB gzip pelo Curio, +38 KB gzip por `productName`/`groupId` (Fase 27); tudo no mesmo
  arquivo (abaixo dos limites das specs 11 e 12).
- **Valor:** sempre à vista no cabeçalho do editor e no cartão da lista; o detalhe fica num balão
  (decisão do usuário, §12 dúvida 6). Sem nenhuma cópia com preço, mostra "sem preço ainda" (nunca
  US$ 0).
- **Importação:** entrou nesta entrega (decisão do usuário, §12 dúvida 7), depois da exportação.
- **Backup:** o backup em lote dos decks é um arquivo de códigos de deck e não comporta binders; o CSV
  do binder leva `card_id` e `edition_id` (colunas além das da §8) e a reimportação os usa, então ele é o
  backup do conteúdo (nome e notas do binder ficam de fora).
- **Filtros:** nome, coleção, acabamento e condição; ordenação por nome, coleção/número, raridade, custo e
  quantidade (`domain/binder-view.ts`), em vez de reaproveitar `core/catalog/search.ts` (que filtra o
  catálogo inteiro, não entradas com acabamento e condição).
- **Adicionar:** no detalhe da carta (seção "Adicionar ao Binder"), não no `AddToMenu` (que é o menu de
  zonas do deck).
