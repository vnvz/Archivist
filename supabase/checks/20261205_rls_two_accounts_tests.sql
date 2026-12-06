-- Archivist: verificação manual das políticas com duas contas e `anon` (pendência das Fases 22 e
-- 25; docs/ACCOUNTS.md §13).
--
-- Rode no SQL Editor com todas as migrações aplicadas. Mesmo modelo de
-- 20261204_am_i_admin_tests.sql: cada caso roda numa subtransação que é SEMPRE desfeita (erro
-- forçado), então nada fica gravado: nem os registros, nem o link, nem as linhas de
-- `storage.objects` (só metadados; nenhum arquivo é enviado ao armazenamento).
--
-- Contas:
--   A = a conta mais antiga de auth.users. Os dados de teste de A são criados COMO A (role
--       `authenticated`, RLS valendo), pelo mesmo caminho do app.
--   B = a segunda conta mais antiga (uma conta real: assim uma gravação em nome de A só pode
--       ser barrada pela RLS, e não pela chave estrangeira de uma conta inexistente). O primeiro
--       caso confere isso.
--   anon = visitante sem login.
--
-- Resultado: tabela com "ok" ou "FALHOU" por caso. "obtido" é o número de linhas que a conta
-- conseguiu ver/alterar/apagar, "negado" (o banco recusou por permissão: SQLSTATE 42501, que
-- inclui "permission denied" e "violates row-level security policy"), "erro" (recusado por
-- outro motivo; detalhe ao lado) ou o valor devolvido.
--
-- Exclusões em storage.objects: o Supabase proíbe qualquer DELETE direto por SQL ("Direct
-- deletion from storage tables is not allowed"), então a política de exclusão não roda por
-- aqui. Os casos de exclusão só confirmam que B não apaga, e os casos "mesmo filtro" provam que
-- a política de exclusão de cada bucket tem exatamente o filtro da de leitura (já testada).
--
-- Revisão de 2026-12-05 (segunda rodada): na primeira, B era um id inexistente e as gravações em
-- nome de A eram barradas pela chave estrangeira de user_write_rate (a RLS nem era avaliada); o
-- caso "A lista a própria imagem" contava as imagens reais da conta A.

create temp table pol_results (n serial, caso text, esperado text, obtido text, detalhe text);

create function pg_temp.pol_try(
  p_caso text,
  p_esperado text,
  p_setup text,
  p_who text,
  p_sql text
)
returns void
language plpgsql
as $fn$
declare
  msg text;
  marker text;
  valor text;
  obtido text;
  v_uid text;
  v_role text;
  state text;
begin
  begin
    if p_setup is not null then
      perform set_config('request.jwt.claims',
        json_build_object('sub', current_setting('archivist.a'), 'role', 'authenticated')::text, true);
      set local role authenticated;
      execute p_setup;
      reset role;
    end if;
    v_uid := case p_who when 'a' then current_setting('archivist.a')
                        when 'b' then current_setting('archivist.b') end;
    v_role := case when p_who = 'anon' then 'anon' else 'authenticated' end;
    perform set_config('request.jwt.claims',
      case when v_uid is null then json_build_object('role', v_role)::text
           else json_build_object('sub', v_uid, 'role', v_role)::text end,
      true);
    execute format('set local role %I', v_role);
    execute p_sql into valor;
    raise exception 'pol: %', coalesce(valor, 'null') using hint = 'pol_value';
  exception when others then
    get stacked diagnostics msg = message_text, marker = pg_exception_hint, state = returned_sqlstate;
    obtido := case when marker = 'pol_value' then substr(msg, length('pol: ') + 1)
                   when state = '42501' then 'negado'
                   else 'erro' end;
  end;
  insert into pol_results (caso, esperado, obtido, detalhe)
  values (p_caso, p_esperado, obtido, case when obtido in ('erro', 'negado') then left(msg, 200) else '' end);
end;
$fn$;

do $run$
declare
  a uuid;
  b uuid;
  -- Criados como A, dentro de cada caso (desfeitos com ele).
  s_record constant text := $s$insert into public.user_records (kind, id, data) values ('deck', 'policy-check-deck', $j${"schemaVersion":6,"id":"policy-check-deck","name":"Teste politicas","format":"DRAFT","zones":{"main":[],"material":[{"cardId":"PGEOxsS9ns","quantity":1,"nameSnapshot":"Casella, Volant Songstress","editionId":null}],"sideboard":[],"pantheon":[],"song":[{"cardId":"GyWSMnMM1Y","quantity":1,"nameSnapshot":"Chromatic","editionId":null}],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-12-05T12:00:00.000Z","updatedAt":"2026-12-05T12:00:00.000Z","revision":1}$j$::jsonb)$s$;
  s_link constant text := $s$do $x$ declare v text; begin
      insert into public.shared_links (kind, record_id, code, title, description)
      values ('deck', 'policy-check-deck', 'GADB1;Teste%20politicas;STANDARD;DGKEpAulogu1', 'Teste politicas', '')
      returning id into v;
      perform set_config('archivist.link', v, true);
      insert into storage.objects (bucket_id, name)
      values ('share-previews', auth.uid()::text || '/' || v || '.jpg');
    end $x$$s$;
  s_photo constant text := $s$insert into storage.objects (bucket_id, name)
      values ('tournament-photos', auth.uid()::text || '/policy-check.webp')$s$;
  s_profile constant text := $s$insert into public.user_profiles (avatar) values (null)
      on conflict (user_id) do nothing$s$;
begin
  select id into a from auth.users order by created_at limit 1;
  if a is null then
    raise exception 'Nenhuma conta em auth.users para testar';
  end if;
  perform set_config('archivist.a', a::text, true);
  select id into b from auth.users where id <> a order by created_at limit 1;
  insert into pol_results (caso, esperado, obtido, detalhe)
  values ('contas: B é uma conta real (segunda mais antiga)', 'sim',
          case when b is null then 'não' else 'sim' end,
          case when b is null then 'só há uma conta: as gravações em nome de A não testam a RLS' else '' end);
  perform set_config('archivist.b', coalesce(b, gen_random_uuid())::text, true);

  -- user_records (decks, wantlists, tierlists, torneios, binders)
  perform pg_temp.pol_try('registros: A vê o próprio registro', '1', s_record, 'a',
    $q$select count(*)::text from public.user_records where id = 'policy-check-deck'$q$);
  perform pg_temp.pol_try('registros: B não vê o registro de A', '0', s_record, 'b',
    $q$select count(*)::text from public.user_records where user_id = current_setting('archivist.a')::uuid$q$);
  perform pg_temp.pol_try('registros: B não altera o registro de A', '0', s_record, 'b',
    $q$with x as (update public.user_records set deleted = true, data = null where user_id = current_setting('archivist.a')::uuid returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('registros: B não apaga o registro de A', '0', s_record, 'b',
    $q$with x as (delete from public.user_records where user_id = current_setting('archivist.a')::uuid returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('registros: B não grava em nome de A', 'negado', null, 'b',
    $q$with x as (insert into public.user_records (user_id, kind, id, data, deleted) values (current_setting('archivist.a')::uuid, 'deck', 'policy-check-b', null, true) returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('registros: anon não lê', '0|negado', s_record, 'anon',
    $q$select count(*)::text from public.user_records$q$);

  -- shared_links (links curtos) e get_shared_link
  perform pg_temp.pol_try('links: A vê o próprio link', '1', s_link, 'a',
    $q$select count(*)::text from public.shared_links where id = current_setting('archivist.link')$q$);
  perform pg_temp.pol_try('links: B não vê o link de A na tabela', '0', s_link, 'b',
    $q$select count(*)::text from public.shared_links where user_id = current_setting('archivist.a')::uuid$q$);
  perform pg_temp.pol_try('links: B não altera o link de A', '0', s_link, 'b',
    $q$with x as (update public.shared_links set title = 'invadido' where id = current_setting('archivist.link') returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('links: B não apaga o link de A', '0', s_link, 'b',
    $q$with x as (delete from public.shared_links where id = current_setting('archivist.link') returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('links: B não cria link em nome de A', 'negado', null, 'b',
    $q$with x as (insert into public.shared_links (user_id, kind, record_id, code, title, description) values (current_setting('archivist.a')::uuid, 'deck', 'x', 'GADB1;Teste;STANDARD;DGKEpAulogu1', 'x', '') returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('links: anon não lê a tabela', '0|negado', s_link, 'anon',
    $q$select count(*)::text from public.shared_links$q$);
  perform pg_temp.pol_try('links: anon abre o link de A pelo id (get_shared_link)', '1', s_link, 'anon',
    $q$select count(*)::text from public.get_shared_link(current_setting('archivist.link'))$q$);
  perform pg_temp.pol_try('links: get_shared_link não devolve o dono nem o id', 'code,description,image_path,title,updated_at', s_link, 'anon',
    $q$select string_agg(k, ',' order by k) from public.get_shared_link(current_setting('archivist.link')) g, jsonb_object_keys(to_jsonb(g)) k$q$);
  perform pg_temp.pol_try('links: id inválido não devolve nada', '0', s_link, 'anon',
    $q$select count(*)::text from public.get_shared_link('%')$q$);

  -- Storage: share-previews (bucket público; listar/enviar/alterar só a própria pasta)
  perform pg_temp.pol_try('prévias: A lista a própria imagem', '1', s_link, 'a',
    $q$select count(*)::text from storage.objects where bucket_id = 'share-previews' and name = current_setting('archivist.a') || '/' || current_setting('archivist.link') || '.jpg'$q$);
  perform pg_temp.pol_try('prévias: B não lista a pasta de A', '0', s_link, 'b',
    $q$select count(*)::text from storage.objects where bucket_id = 'share-previews' and name like current_setting('archivist.a') || '/%'$q$);
  perform pg_temp.pol_try('prévias: B não envia para a pasta de A', 'negado', s_link, 'b',
    $q$with x as (insert into storage.objects (bucket_id, name) values ('share-previews', current_setting('archivist.a') || '/' || current_setting('archivist.link') || '.jpg') returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('prévias: B não substitui a imagem de A', '0', s_link, 'b',
    $q$with x as (update storage.objects set metadata = '{}'::jsonb where bucket_id = 'share-previews' and name like current_setting('archivist.a') || '/%' returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('prévias: B não apaga a imagem de A', '0|erro|negado', s_link, 'b',
    $q$with x as (delete from storage.objects where bucket_id = 'share-previews' and name like current_setting('archivist.a') || '/%' returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('prévias: anon não lista', '0|negado', s_link, 'anon',
    $q$select count(*)::text from storage.objects where bucket_id = 'share-previews'$q$);
  perform pg_temp.pol_try('prévias: anon não envia', 'negado', s_link, 'anon',
    $q$with x as (insert into storage.objects (bucket_id, name) values ('share-previews', current_setting('archivist.a') || '/anon.jpg') returning 1) select count(*)::text from x$q$);

  -- Storage: tournament-photos (bucket privado; tudo só na própria pasta)
  perform pg_temp.pol_try('fotos de torneio: A envia e vê a própria foto', '1', s_photo, 'a',
    $q$select count(*)::text from storage.objects where bucket_id = 'tournament-photos' and name = current_setting('archivist.a') || '/policy-check.webp'$q$);
  perform pg_temp.pol_try('fotos de torneio: B não vê a foto de A', '0', s_photo, 'b',
    $q$select count(*)::text from storage.objects where bucket_id = 'tournament-photos' and name like current_setting('archivist.a') || '/%'$q$);
  perform pg_temp.pol_try('fotos de torneio: B não envia para a pasta de A', 'negado', s_photo, 'b',
    $q$with x as (insert into storage.objects (bucket_id, name) values ('tournament-photos', current_setting('archivist.a') || '/intruso.webp') returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('fotos de torneio: B não substitui a foto de A', '0', s_photo, 'b',
    $q$with x as (update storage.objects set metadata = '{}'::jsonb where bucket_id = 'tournament-photos' and name like current_setting('archivist.a') || '/%' returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('fotos de torneio: B não apaga a foto de A', '0|erro|negado', s_photo, 'b',
    $q$with x as (delete from storage.objects where bucket_id = 'tournament-photos' and name like current_setting('archivist.a') || '/%' returning 1) select count(*)::text from x$q$);
  perform pg_temp.pol_try('fotos de torneio: anon não vê', '0|negado', s_photo, 'anon',
    $q$select count(*)::text from storage.objects where bucket_id = 'tournament-photos'$q$);
  perform pg_temp.pol_try('fotos de torneio: anon não envia', 'negado', null, 'anon',
    $q$with x as (insert into storage.objects (bucket_id, name) values ('tournament-photos', current_setting('archivist.a') || '/anon.webp') returning 1) select count(*)::text from x$q$);

  -- Exclusão no Storage: mesmo filtro da leitura (a leitura já foi testada acima).
  perform pg_temp.pol_try('prévias: exclusão com o mesmo filtro da leitura', 'igual', null, 'a',
    $q$select case when d.qual = r.qual then 'igual' else 'diferente: ' || coalesce(d.qual, 'sem política') end
       from pg_policies d, pg_policies r
       where d.schemaname = 'storage' and d.tablename = 'objects' and d.policyname = 'share-previews: delete own'
         and r.schemaname = 'storage' and r.tablename = 'objects' and r.policyname = 'share-previews: list own'$q$);
  perform pg_temp.pol_try('fotos de torneio: exclusão com o mesmo filtro da leitura', 'igual', null, 'a',
    $q$select case when d.qual = r.qual then 'igual' else 'diferente: ' || coalesce(d.qual, 'sem política') end
       from pg_policies d, pg_policies r
       where d.schemaname = 'storage' and d.tablename = 'objects' and d.policyname = 'tournament-photos: delete own'
         and r.schemaname = 'storage' and r.tablename = 'objects' and r.policyname = 'tournament-photos: read own'$q$);
  perform pg_temp.pol_try('prévias: exclusão só para authenticated', '{authenticated}', null, 'a',
    $q$select roles::text from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'share-previews: delete own'$q$);
  perform pg_temp.pol_try('fotos de torneio: exclusão só para authenticated', '{authenticated}', null, 'a',
    $q$select roles::text from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'tournament-photos: delete own'$q$);

  -- Perfil e tabelas internas
  perform pg_temp.pol_try('perfil: B não vê o perfil de A', '0', s_profile, 'b',
    $q$select count(*)::text from public.user_profiles where user_id = current_setting('archivist.a')::uuid$q$);
  perform pg_temp.pol_try('perfil: anon não lê', '0|negado', s_profile, 'anon',
    $q$select count(*)::text from public.user_profiles$q$);
  perform pg_temp.pol_try('painel: B (não admin) não abre admin_dashboard', 'negado', null, 'b',
    $q$select public.admin_dashboard(7)::text$q$);
  perform pg_temp.pol_try('internas: B não lê feedback', 'negado', null, 'b',
    $q$select count(*)::text from public.feedback$q$);
  perform pg_temp.pol_try('internas: B não lê usage_daily', '0|negado', null, 'b',
    $q$select count(*)::text from public.usage_daily$q$);
  perform pg_temp.pol_try('internas: B não lê user_storage de outros', '0|negado', s_record, 'b',
    $q$select count(*)::text from public.user_storage where user_id = current_setting('archivist.a')::uuid$q$);
end;
$run$;

select n, caso, replace(esperado, '|', ' ou ') as esperado, obtido,
       case when obtido = any (string_to_array(esperado, '|')) then 'ok' else 'FALHOU' end as resultado,
       detalhe
from pol_results
order by n;
