-- Archivist: log pessoal de torneios sincronizado por conta (spec 09; docs/ACCOUNTS.md).
--
-- Amplia o tipo aceito em `user_records` para incluir 'tournament'. O conteúdo
-- (`data`) é o mesmo JSON que o app guarda no navegador (com `schemaVersion`); a foto
-- da lista usada NÃO vai aqui (só os metadados): o arquivo fica no bucket privado
-- `tournament-photos` (20261127000100_tournament_photos.sql). Dono, tamanho, versão,
-- limite de gravações por minuto e o limite de registros por conta não mudam (os
-- torneios contam no mesmo limite de 2000 registros).
--
-- Compatibilidade: versões do app anteriores à 0.13.0 filtram os cabeçalhos da nuvem
-- pelo tipo (`runSync` em packages/core/src/sync/sync.ts): ignoram linhas
-- 'tournament', sem baixar nem apagar. Aplique esta migração ANTES do deploy da
-- 0.13.0: sem ela, o envio de um torneio é recusado e cada rodada de sincronização
-- termina com erro (nada se perde no navegador).

alter table public.user_records drop constraint user_records_kind_check;
alter table public.user_records
  add constraint user_records_kind_check
  check (kind in ('deck', 'wantlist', 'tierlist', 'tournament'));

comment on table public.user_records is
  'Decks, wantlists, tierlists e torneios de cada conta (Archivist). Ver docs/ACCOUNTS.md.';
