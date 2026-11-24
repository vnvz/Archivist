# 04 — Tierlists de Grand Archive

Status: **implementado** em 2026-11-24, versão 0.9.0 (Fase 21 do `ROADMAP.md`;
`docs/ARCHITECTURE.md` §5.22). Dúvidas do §10 respondidas pelo usuário em 2026-11-24: (1) cada
carta é um item (cada nível de Champion à parte); (2) até 10 tiers, com **cores livres** (o texto do
rótulo é preto ou branco pelo contraste); (3) só cartas como itens por ora. O filtro salvo
reaproveita a consulta do catálogo (`CardQuery`) e acrescenta `levels`. Falta rodar a migração do
Supabase antes do deploy (`docs/DEPLOYMENT.md` §2.2).

## 1. Objetivo

Uma seção nova, **Tierlists**, para montar classificações de cartas de GA (Champions por padrão,
ou qualquer conjunto de cartas), exportar como imagem e compartilhar por link. Pedido do usuário
(2026-11-24), no lugar de meta/torneios.

Como os decks, as tierlists são **pessoais**: salvas no navegador, sincronizadas com a conta e
compartilhadas por link. **Sem** página pública de tierlists nem agregação de votos.

## 2. Escopo

Dentro:

- Criar, renomear, duplicar e excluir tierlists.
- Assuntos iniciais: **Champions** (com filtro de nível, elemento e classe) e **Cartas** (qualquer
  filtro do catálogo). Itens adicionados um a um também.
- Tiers editáveis (nome, cor, ordem; padrão S, A, B, C, D), área "Sem tier".
- Mover itens por arrastar (mouse e toque) **e** por teclado/menu.
- Exportar imagem (presets do site) e texto; compartilhar por link com código.
- Sincronização com a conta.

Fora (por ora): votação, médias de várias pessoas, comentários, tierlist de arquétipos/decks
(itens que não são cartas; reavaliar).

## 3. Modelo (`packages/core/src/domain/tierlist.ts`)

```ts
export const TIERLIST_SCHEMA_VERSION = 1;

export interface Tier {
  readonly id: string;
  readonly label: string;        // até 12 caracteres
  readonly color: TierColor;     // chave de uma paleta fixa e testada para contraste
}

export interface TierItem {
  readonly cardId: CardId;
  readonly nameSnapshot: string; // como no DeckEntry
  readonly editionId: EditionId | null;
}

export interface Tierlist {
  readonly schemaVersion: typeof TIERLIST_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly subject: { readonly kind: 'champions' | 'cards'; readonly filter: SavedFilter | null };
  readonly tiers: readonly Tier[];                         // 1 a 10
  readonly placements: Readonly<Record<string, readonly TierItem[]>>; // tierId → itens em ordem
  readonly unranked: readonly TierItem[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: number;
}
```

- Invariante: cada `cardId` aparece **no máximo uma vez** na tierlist inteira.
- Operações puras (`tierlist-ops.ts`): mover item (para tier e posição), reordenar, adicionar
  conjunto pelo filtro (sem duplicar), remover, criar/renomear/recolorir/reordenar/excluir tier
  (itens do tier excluído vão para "Sem tier"), redefinir (tudo para "Sem tier").
- `SavedFilter`: reaproveite o formato de filtros do catálogo (`core/catalog/search.ts`); se não
  houver um formato serializável, crie um pequeno e versionado.
- Esquema e migrações no padrão de `deck-schema.ts` / `wantlist-repository.ts`; leitura nunca
  descarta registro ilegível (como decks).

## 4. Persistência e sincronização

- IndexedDB: novo object store `tierlists` (sobe a versão de `user-db.ts`, preservando decks,
  wantlists e `syncBases`; teste de atualização a partir da versão atual).
- Sincronização: `tierlistSyncCollection` em `core/sync/collections.ts`, no molde das existentes.
- Migração do Supabase: ampliar o `check (kind in ('deck','wantlist'))` de `user_records` para
  incluir `'tierlist'`. **Atenção:** aparelhos com versão antiga do app vão ignorar o novo `kind`?
  Confirme no motor de sincronização que registros de tipo desconhecido não são baixados nem
  apagados antes de publicar a migração (mesmo cuidado da F04 com a wantlist).

## 5. Interface (`apps/web/src/features/tierlists/`)

- Rotas: `#/tierlists` (lista, no padrão de `DeckList`/`WantlistList`) e `#/tierlists/<id>`
  (editor). Item "Tierlists" na navegação; atalho na página inicial.
- **Criar**: nome + assunto. "Champions" abre já com o filtro (padrão: todos os níveis, com chips
  de nível) e coloca todos os resultados em "Sem tier". "Cartas" abre o painel de filtros do
  catálogo (reaproveite `FilterPanel`).
- **Editor**:
  - tiers como linhas: rótulo colorido à esquerda, itens como miniaturas da carta (edição padrão;
    o detalhe permite escolher outra edição, como no deck);
  - "Sem tier" embaixo (desktop) ou numa gaveta (celular);
  - arrastar com Pointer Events (funciona com toque), com indicador de posição;
  - **sem arrastar**: tocar/clicar num item abre um menu "Mover para…" com os tiers; no teclado,
    setas navegam entre itens e as teclas 1–9 movem para o tier correspondente; `aria-live`
    anuncia "Movido para A, posição 3";
  - editar tiers: diálogo com nome, cor (paleta fixa), ordem, adicionar/remover;
  - desfazer/refazer (reaproveite `lib/edit-history.ts`);
  - modos Editar/Visualizar como no deck (§5.13 do `ARCHITECTURE.md`).
- Nomes passam pela moderação existente (`core/moderation`).
- Desempenho: ~130+ Champions como miniaturas com `loading="lazy"` e tamanhos fixos; medir com o
  assunto "Cartas" sem filtro (milhares) e, se necessário, limitar a adição em massa com aviso.

## 6. Exportação e compartilhamento

- **Imagem**: reaproveite a infraestrutura de `features/export/deck-image.ts` (paletas, escala 2×,
  redução em etapas). Layout: título, linhas de tier com rótulo colorido e cartas, rodapé do site.
  Presets: Quadrado, Post 4:5, Stories 9:16, Wide 16:9. "Sem tier" fora por padrão (opção para
  incluir). Tier com muitos itens quebra em várias linhas; sem cortes.
- **Texto**: `S: Carta A, Carta B` por linha.
- **Código e link**: `GATL1;{nome};{tier}…` com tiers (rótulo, cor) e itens (uuid + edição
  opcional), no estilo do `GADB1` (`IMPORT-EXPORT.md` §3); link `#/tierlists/share/<código>`,
  visualização somente leitura com "Salvar uma cópia". Documentar o formato e testar ida e volta.
- Link curto com prévia: quando o 03 existir, acrescentar `'tierlist'` ao `kind` de
  `shared_links`.

## 7. Testes

- `tierlist-ops.test.ts`: invariante de unicidade, mover/reordenar, excluir tier, adicionar por
  filtro sem duplicar.
- Esquema: leitura, registro corrompido, versão desconhecida.
- Código `GATL1`: ida e volta, caracteres especiais no nome, código truncado/inválido.
- Sincronização com o novo `kind`; banco do navegador atualizado sem perda.
- e2e `e2e/tierlists.e2e.mjs`: criar tierlist de Champions, mover por arrastar e por teclado,
  editar tiers, exportar imagem, abrir link compartilhado; celular e desktop; axe nos três temas.

## 8. Documentação e versão

`ARCHITECTURE.md` (módulos e §5.x), `IMPORT-EXPORT.md` (código `GATL1`), `ACCOUNTS.md` (novo
`kind`), `DEPLOYMENT.md` (migração a rodar), `ROADMAP.md`, `CHANGELOG.md` e versão.

## 9. Ordem de implementação

1. Modelo, operações e esquema com testes.
2. Persistência (IndexedDB) e lista de tierlists.
3. Editor com movimentação por menu/teclado; depois arrastar.
4. Exportar imagem e texto; código e link.
5. Sincronização (migração do Supabase).
6. e2e, documentação, versão.

## 10. Dúvidas em aberto

1. Itens de Champion: cada carta (um item por nível, ex. "Lorraine" nível 1, 2, 3) ou agrupados por
   nome/linhagem? Proposta: cada carta, com o filtro de nível para escolher o recorte.
2. Paleta e quantidade máxima de tiers (proposta: 10, paleta de 8 cores do tema).
3. Assuntos além de cartas (arquétipos, decks) entram depois?
