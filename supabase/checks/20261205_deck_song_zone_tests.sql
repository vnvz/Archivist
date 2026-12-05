-- Archivist: verificação manual da migração do Song Deck (esquema do deck 6).
--
-- Rode no SQL Editor DEPOIS de aplicar 20261205000000_deck_song_zone.sql. Mesmo modelo de
-- 20261203_user_records_binder_tests.sql: cada caso grava como uma conta real (a mais antiga de
-- auth.users, com a role `authenticated` e o RLS valendo) e é SEMPRE desfeito (subtransação com
-- erro forçado): nada fica gravado. O resultado é uma tabela com "ok" ou "FALHOU" por caso.
--
-- O deck foi gerado pelo próprio app (packages/core: createDeck, addCard) em 2026-12-05 e passa em
-- `parseStoredDeck`; ids reais da Casella, Volant Songstress e da Chromatic (catálogo
-- c284cdedc62c6945).

create temp table song_results (n serial, caso text, esperado text, obtido text, detalhe text);

create function pg_temp.song_try(p_caso text, p_esperado text, p_sql text)
returns void
language plpgsql
as $fn$
declare
  msg text;
  marker text;
  obtido text;
begin
  begin
    set local role authenticated;
    execute p_sql;
    raise exception 'song: aceito' using hint = 'song_accepted';
  exception when others then
    get stacked diagnostics msg = message_text, marker = pg_exception_hint;
    obtido := case when marker = 'song_accepted' then 'aceito' else 'recusado' end;
  end;
  insert into song_results (caso, esperado, obtido, detalhe)
  values (p_caso, p_esperado, obtido, case when obtido = 'recusado' then left(msg, 200) else '' end);
end;
$fn$;

do $run$
declare
  uid uuid;
begin
  select id into uid from auth.users order by created_at limit 1;
  if uid is null then
    raise exception 'Nenhuma conta em auth.users para testar';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform pg_temp.song_try('deck do esquema 6 com Casella e Song Deck', 'aceito', $q$insert into public.user_records (kind, id, data) values ('deck', 'song-check-deck', $j${"schemaVersion":6,"id":"song-check-deck","name":"Teste Song Deck","format":"DRAFT","zones":{"main":[],"material":[{"cardId":"PGEOxsS9ns","quantity":1,"nameSnapshot":"Casella, Volant Songstress","editionId":null}],"sideboard":[],"pantheon":[],"song":[{"cardId":"GyWSMnMM1Y","quantity":1,"nameSnapshot":"Chromatic","editionId":null}],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-12-05T12:00:00.000Z","updatedAt":"2026-12-05T12:00:00.000Z","revision":1}$j$::jsonb)$q$);
  perform pg_temp.song_try('deck do esquema 6 com a zona song vazia', 'aceito', $q$insert into public.user_records (kind, id, data) values ('deck', 'song-check-deck', jsonb_set($j${"schemaVersion":6,"id":"song-check-deck","name":"Teste Song Deck","format":"DRAFT","zones":{"main":[],"material":[{"cardId":"PGEOxsS9ns","quantity":1,"nameSnapshot":"Casella, Volant Songstress","editionId":null}],"sideboard":[],"pantheon":[],"song":[{"cardId":"GyWSMnMM1Y","quantity":1,"nameSnapshot":"Chromatic","editionId":null}],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-12-05T12:00:00.000Z","updatedAt":"2026-12-05T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,song}', '[]'))$q$);
  perform pg_temp.song_try('deck do esquema 5 sem a zona song (app anterior)', 'aceito', $q$insert into public.user_records (kind, id, data) values ('deck', 'song-check-deck', jsonb_set(($j${"schemaVersion":6,"id":"song-check-deck","name":"Teste Song Deck","format":"DRAFT","zones":{"main":[],"material":[{"cardId":"PGEOxsS9ns","quantity":1,"nameSnapshot":"Casella, Volant Songstress","editionId":null}],"sideboard":[],"pantheon":[],"song":[{"cardId":"GyWSMnMM1Y","quantity":1,"nameSnapshot":"Chromatic","editionId":null}],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-12-05T12:00:00.000Z","updatedAt":"2026-12-05T12:00:00.000Z","revision":1}$j$::jsonb - 'zones') || jsonb_build_object('zones', ($j${"schemaVersion":6,"id":"song-check-deck","name":"Teste Song Deck","format":"DRAFT","zones":{"main":[],"material":[{"cardId":"PGEOxsS9ns","quantity":1,"nameSnapshot":"Casella, Volant Songstress","editionId":null}],"sideboard":[],"pantheon":[],"song":[{"cardId":"GyWSMnMM1Y","quantity":1,"nameSnapshot":"Chromatic","editionId":null}],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-12-05T12:00:00.000Z","updatedAt":"2026-12-05T12:00:00.000Z","revision":1}$j$::jsonb -> 'zones') - 'song'), '{schemaVersion}', '5'))$q$);
  perform pg_temp.song_try('zona desconhecida continua recusada', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'song-check-deck', jsonb_set($j${"schemaVersion":6,"id":"song-check-deck","name":"Teste Song Deck","format":"DRAFT","zones":{"main":[],"material":[{"cardId":"PGEOxsS9ns","quantity":1,"nameSnapshot":"Casella, Volant Songstress","editionId":null}],"sideboard":[],"pantheon":[],"song":[{"cardId":"GyWSMnMM1Y","quantity":1,"nameSnapshot":"Chromatic","editionId":null}],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-12-05T12:00:00.000Z","updatedAt":"2026-12-05T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,songs}', '[]'))$q$);
  perform pg_temp.song_try('Song Deck com quantidade 100 recusado', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'song-check-deck', jsonb_set($j${"schemaVersion":6,"id":"song-check-deck","name":"Teste Song Deck","format":"DRAFT","zones":{"main":[],"material":[{"cardId":"PGEOxsS9ns","quantity":1,"nameSnapshot":"Casella, Volant Songstress","editionId":null}],"sideboard":[],"pantheon":[],"song":[{"cardId":"GyWSMnMM1Y","quantity":1,"nameSnapshot":"Chromatic","editionId":null}],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-12-05T12:00:00.000Z","updatedAt":"2026-12-05T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,song,0,quantity}', '100'))$q$);
end;
$run$;

select n, caso, esperado, obtido,
  case when esperado = obtido then 'ok' else 'FALHOU' end as resultado,
  detalhe
from song_results
order by n;
