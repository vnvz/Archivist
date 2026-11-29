-- Archivist: verificação manual da validação no servidor (spec 10 §9.5).
--
-- Rode no SQL Editor DEPOIS de aplicar 20261129000000_server_side_validation.sql. Cada caso
-- grava como uma conta real (a mais antiga de auth.users, com a role `authenticated` e o
-- RLS valendo) e é SEMPRE desfeito (subtransação com erro forçado): nada fica gravado. O
-- resultado é uma tabela com "ok" ou "FALHOU" por caso.
--
-- Os registros "reais" foram gerados pelo próprio app (packages/core: createDeck, addCard,
-- encodeDeckCode etc.) em 2026-11-29 e passam nos leitores do app.

create temp table spec10_results (n serial, caso text, esperado text, obtido text, detalhe text);

create function pg_temp.spec10_try(p_caso text, p_esperado text, p_sql text)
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
    raise exception 'spec10: aceito' using hint = 'spec10_accepted';
  exception when others then
    get stacked diagnostics msg = message_text, marker = pg_exception_hint;
    obtido := case when marker = 'spec10_accepted' then 'aceito' else 'recusado' end;
  end;
  insert into spec10_results (caso, esperado, obtido, detalhe)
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
  perform pg_temp.spec10_try('deck real', 'aceito', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', $j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb)$q$);
  perform pg_temp.spec10_try('wantlist real', 'aceito', $q$insert into public.user_records (kind, id, data) values ('wantlist', 'spec10-want', $j${"schemaVersion":1,"id":"spec10-want","name":"Teste spec 10","entries":[{"cardId":"GKEpAulogu","editionId":null,"quantity":2,"nameSnapshot":"Silvie, Loved by All","note":"Foil"}],"notes":"","createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb)$q$);
  perform pg_temp.spec10_try('tierlist real', 'aceito', $q$insert into public.user_records (kind, id, data) values ('tierlist', 'spec10-tier', $j${"schemaVersion":1,"id":"spec10-tier","name":"Teste spec 10","description":"","subject":{"kind":"champions","filter":null},"tiers":[{"id":"t1","label":"S","color":"#ff7f7f"},{"id":"t2","label":"A","color":"#ffbf7f"},{"id":"t3","label":"B","color":"#ffdf7f"},{"id":"t4","label":"C","color":"#bfff7f"},{"id":"t5","label":"D","color":"#7fbfff"}],"placements":{"t1":[{"cardId":"GKEpAulogu","nameSnapshot":"Silvie, Loved by All","editionId":null}],"t2":[],"t3":[],"t4":[],"t5":[]},"unranked":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb)$q$);
  perform pg_temp.spec10_try('torneio real', 'aceito', $q$insert into public.user_records (kind, id, data) values ('tournament', 'spec10-tour', $j${"schemaVersion":2,"id":"spec10-tour","name":"Teste spec 10","date":"2026-11-20","location":"","format":"STANDARD","deck":null,"list":null,"placement":"","playerCount":null,"notes":"","rounds":[{"id":"r1","label":"","stage":"swiss","opponentName":"","opponentChampion":{"cardId":"GKEpAulogu","name":"Silvie, Loved by All"},"opponentDeckName":"","matchType":"bo3","games":{"wins":2,"losses":0,"draws":0},"firstGameStart":null,"result":"win","comment":""}],"finished":false,"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb)$q$);
  perform pg_temp.spec10_try('deck de versão mais nova com campo novo (app mais novo que o banco)', 'aceito', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', $j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb || '{"schemaVersion": 99, "campoNovo": 1}'::jsonb)$q$);
  perform pg_temp.spec10_try('quantidade 1e15', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', jsonb_set($j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,main,0,quantity}', '1e15'))$q$);
  perform pg_temp.spec10_try('quantidade 100', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', jsonb_set($j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,main,0,quantity}', '100'))$q$);
  perform pg_temp.spec10_try('quantidade fracionária', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', jsonb_set($j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,main,0,quantity}', '1.5'))$q$);
  perform pg_temp.spec10_try('100 mil entradas numa zona', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', jsonb_set($j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,main}', (select jsonb_agg(jsonb_build_object('cardId', 'GKEpAulogu', 'quantity', 1, 'nameSnapshot', 'x', 'editionId', null)) from generate_series(1, 100000))))$q$);
  perform pg_temp.spec10_try('cardId ''x''', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', jsonb_set($j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,main,0,cardId}', '"x"'))$q$);
  perform pg_temp.spec10_try('zona ''foo''', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', jsonb_set($j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, '{zones,foo}', '[]'))$q$);
  perform pg_temp.spec10_try('data.id diferente do id da linha', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'outro-id', $j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb)$q$);
  perform pg_temp.spec10_try('~5 MB de texto repetitivo', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', jsonb_set($j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, '{notes}', to_jsonb(repeat('a', 5000000))))$q$);
  perform pg_temp.spec10_try('notas acima do teto', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', jsonb_set($j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, '{notes}', to_jsonb(repeat('a', 10001))))$q$);
  perform pg_temp.spec10_try('campo desconhecido', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', $j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb || '{"lixo": 1}'::jsonb)$q$);
  perform pg_temp.spec10_try('não é objeto', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', '[1, 2, 3]'::jsonb)$q$);
  perform pg_temp.spec10_try('marca de exclusão com conteúdo', 'recusado', $q$insert into public.user_records (kind, id, data, deleted) values ('deck', 'spec10-deck', $j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb, true)$q$);
  perform pg_temp.spec10_try('update válido seguido de update inválido (o banco valida também o update)', 'recusado', $q$insert into public.user_records (kind, id, data) values ('deck', 'spec10-deck', $j${"schemaVersion":5,"id":"spec10-deck","name":"Teste spec 10","format":"STANDARD","zones":{"main":[{"cardId":"GKEpAulogu","quantity":1,"nameSnapshot":"Silvie, Loved by All","editionId":null}],"material":[],"sideboard":[],"pantheon":[],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-11-29T12:00:00.000Z","updatedAt":"2026-11-29T12:00:00.000Z","revision":1}$j$::jsonb); update public.user_records set data = jsonb_set(data, '{zones,main,0,cardId}', '"x"') where kind = 'deck' and id = 'spec10-deck'$q$);
  perform pg_temp.spec10_try('link válido', 'aceito', $q$insert into public.shared_links (kind, record_id, code, title, description) values ('deck', 'spec10-deck', 'GADB1;Teste%20spec%2010;STANDARD;DGKEpAulogu1', 'Teste', '')$q$);
  perform pg_temp.spec10_try('link com código ''x''', 'recusado', $q$insert into public.shared_links (kind, record_id, code, title, description) values ('deck', 'spec10-deck', 'x', 'Teste', '')$q$);
  perform pg_temp.spec10_try('link com a própria imagem', 'aceito', $q$do $x$ declare v text; begin
      insert into public.shared_links (kind, record_id, code, title, description) values ('deck', 'spec10-deck', 'GADB1;Teste%20spec%2010;STANDARD;DGKEpAulogu1', 'Teste', '') returning id into v;
      update public.shared_links set image_path = auth.uid()::text || '/' || v || '.jpg' where id = v;
    end $x$$q$);
  perform pg_temp.spec10_try('link com image_path de outra conta', 'recusado', $q$do $x$ declare v text; begin
      insert into public.shared_links (kind, record_id, code, title, description) values ('deck', 'spec10-deck', 'GADB1;Teste%20spec%2010;STANDARD;DGKEpAulogu1', 'Teste', '') returning id into v;
      update public.shared_links set image_path = gen_random_uuid()::text || '/' || v || '.jpg' where id = v;
    end $x$$q$);
  perform pg_temp.spec10_try('link com image_path com ../', 'recusado', $q$do $x$ declare v text; begin
      insert into public.shared_links (kind, record_id, code, title, description) values ('deck', 'spec10-deck', 'GADB1;Teste%20spec%2010;STANDARD;DGKEpAulogu1', 'Teste', '') returning id into v;
      update public.shared_links set image_path = auth.uid()::text || '/../' || v || '.jpg' where id = v;
    end $x$$q$);
  perform pg_temp.spec10_try('envio de <conta>/qualquer.jpg sem link (política do bucket)', 'recusado', $q$do $x$ begin
      if not public.share_preview_upload_allowed(auth.uid()::text || '/qualquer.jpg', true) then
        raise exception 'a política recusou';
      end if;
    end $x$$q$);
  perform pg_temp.spec10_try('envio da imagem de um link da própria conta (política do bucket)', 'aceito', $q$do $x$ declare v text; begin
      insert into public.shared_links (kind, record_id, code, title, description) values ('deck', 'spec10-deck', 'GADB1;Teste%20spec%2010;STANDARD;DGKEpAulogu1', 'Teste', '') returning id into v;
      if not public.share_preview_upload_allowed(auth.uid()::text || '/' || v || '.jpg', true) then
        raise exception 'a política recusou';
      end if;
    end $x$$q$);
end;
$run$;

select caso, esperado, obtido,
       case when esperado = obtido then 'ok' else 'FALHOU' end as resultado,
       detalhe
from spec10_results
order by n;
