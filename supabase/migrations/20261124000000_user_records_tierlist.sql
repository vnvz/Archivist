-- Archivist: tierlists sincronizadas por conta (spec 04; docs/ACCOUNTS.md).
--
-- Amplia o tipo aceito em `user_records` para incluir 'tierlist'. O conteúdo
-- (`data`) é o mesmo JSON que o app guarda no navegador (com `schemaVersion`);
-- dono, tamanho, versão e o limite de registros por conta não mudam (as
-- tierlists contam no mesmo limite de 2000 registros).
--
-- Compatibilidade: versões do app anteriores à 0.9.0 só sincronizam 'deck' e
-- 'wantlist' e filtram os cabeçalhos da nuvem pelo tipo (`runSync` em
-- packages/core/src/sync/sync.ts): ignoram linhas 'tierlist', sem baixar nem
-- apagar. Aplique esta migração ANTES do deploy da 0.9.0: sem ela, o envio de
-- uma tierlist é recusado pelo banco e cada rodada de sincronização termina
-- com erro (decks e wantlists da mesma rodada já foram tratados antes, e nada
-- se perde no navegador, mas a conta mostra a falha até a migração existir).

-- O check original foi declarado na coluna: o Postgres o nomeou `user_records_kind_check`.
alter table public.user_records drop constraint user_records_kind_check;
alter table public.user_records
  add constraint user_records_kind_check check (kind in ('deck', 'wantlist', 'tierlist'));

comment on table public.user_records is
  'Decks, wantlists e tierlists de cada conta (Archivist). Ver docs/ACCOUNTS.md.';
