-- Archivist: verificação da migração 20261217000000_connected_apps_read_only.sql (docs/MCP.md).
--
-- Rode no SQL Editor com todas as migrações aplicadas. Mesmo modelo de
-- 20261205_rls_two_accounts_tests.sql: cada caso roda numa subtransação que é SEMPRE desfeita
-- (erro forçado), então nada fica gravado. A = a conta mais antiga de auth.users. Os dados de
-- teste são criados como A pela sessão do site (sem `client_id`); os casos rodam como:
--   site = A com a sessão do site (sem `client_id`);
--   app  = A pelo token de um app conectado (com `client_id`).
--
-- Resultado: "ok" ou "FALHOU" por caso. "obtido" é o número de linhas afetadas, "negado" (o
-- banco recusou por permissão, SQLSTATE 42501), "erro" (outro motivo; detalhe ao lado) ou o
-- valor devolvido.

create temp table app_results (n serial, caso text, esperado text, obtido text, detalhe text);

create function pg_temp.app_try(p_caso text, p_esperado text, p_setup text, p_who text, p_sql text)
returns void
language plpgsql
as $fn$
declare
  msg text;
  marker text;
  valor text;
  obtido text;
  state text;
  claims jsonb;
begin
  begin
    claims := jsonb_build_object('sub', current_setting('archivist.a'), 'role', 'authenticated');
    if p_setup is not null then
      perform set_config('request.jwt.claims', claims::text, true);
      set local role authenticated;
      execute p_setup;
      reset role;
    end if;
    if p_who = 'app' then
      claims := claims || jsonb_build_object('client_id', '00000000-0000-4000-8000-00000000c1a0');
    end if;
    perform set_config('request.jwt.claims', claims::text, true);
    set local role authenticated;
    execute p_sql into valor;
    raise exception 'app: %', coalesce(valor, 'null') using hint = 'app_value';
  exception when others then
    get stacked diagnostics msg = message_text, marker = pg_exception_hint, state = returned_sqlstate;
    obtido := case when marker = 'app_value' then substr(msg, length('app: ') + 1)
                   when state = '42501' then 'negado'
                   else 'erro' end;
  end;
  insert into app_results (caso, esperado, obtido, detalhe)
  values (p_caso, p_esperado, obtido, case when obtido in ('erro', 'negado') then left(msg, 200) else '' end);
end;
$fn$;

do $run$
declare
  a uuid;
  s_record constant text := $s$insert into public.user_records (kind, id, data) values ('deck', 'app-check-deck', $j${"schemaVersion":6,"id":"app-check-deck","name":"Teste app","format":"DRAFT","zones":{"main":[],"material":[{"cardId":"PGEOxsS9ns","quantity":1,"nameSnapshot":"Casella, Volant Songstress","editionId":null}],"sideboard":[],"pantheon":[],"song":[{"cardId":"GyWSMnMM1Y","quantity":1,"nameSnapshot":"Chromatic","editionId":null}],"tokens":[],"maybeboard":[]},"notes":"","favorite":false,"folder":null,"tags":[],"versions":[],"createdAt":"2026-12-17T12:00:00.000Z","updatedAt":"2026-12-17T12:00:00.000Z","revision":1}$j$::jsonb)$s$;
  s_profile constant text := $s$insert into public.user_profiles (avatar) values (null)
      on conflict (user_id) do nothing$s$;
begin
  select id into a from auth.users order by created_at limit 1;
  if a is null then
    raise exception 'Nenhuma conta em auth.users para testar';
  end if;
  perform set_config('archivist.a', a::text, true);

  perform pg_temp.app_try('função: site não é app conectado', 'false', null, 'site',
    $q$select public.is_connected_app()::text$q$);
  perform pg_temp.app_try('função: token com client_id é app conectado', 'true', null, 'app',
    $q$select public.is_connected_app()::text$q$);

  -- Registros: o app lê, mas não grava nem apaga
  perform pg_temp.app_try('registros: app lê o registro', '1', s_record, 'app',
    $q$select count(*)::text from public.user_records where id = 'app-check-deck'$q$);
  perform pg_temp.app_try('registros: app não cria', 'negado', null, 'app',
    replace(s_record, 'app-check-deck', 'app-check-new'));
  perform pg_temp.app_try('registros: app não altera', '0', s_record, 'app',
    $q$with x as (update public.user_records set deleted = true, data = null where id = 'app-check-deck' returning 1) select count(*)::text from x$q$);
  perform pg_temp.app_try('registros: app não apaga', '0', s_record, 'app',
    $q$with x as (delete from public.user_records where id = 'app-check-deck' returning 1) select count(*)::text from x$q$);
  perform pg_temp.app_try('registros: site continua alterando', '1', s_record, 'site',
    $q$with x as (update public.user_records set deleted = true, data = null where id = 'app-check-deck' returning 1) select count(*)::text from x$q$);
  perform pg_temp.app_try('registros: site continua apagando', '1', s_record, 'site',
    $q$with x as (delete from public.user_records where id = 'app-check-deck' returning 1) select count(*)::text from x$q$);

  -- Perfil, links e arquivos
  perform pg_temp.app_try('perfil: app não grava', 'negado', null, 'app', s_profile);
  perform pg_temp.app_try('perfil: app não altera', '0', s_profile, 'app',
    $q$with x as (update public.user_profiles set avatar = null where user_id = current_setting('archivist.a')::uuid returning 1) select count(*)::text from x$q$);
  perform pg_temp.app_try('links: app não cria', 'negado', null, 'app',
    $q$with x as (insert into public.shared_links (kind, record_id, code, title, description) values ('deck', 'x', 'GADB1;Teste;STANDARD;DGKEpAulogu1', 'x', '') returning 1) select count(*)::text from x$q$);
  perform pg_temp.app_try('arquivos: app não envia foto de torneio', 'negado', null, 'app',
    $q$with x as (insert into storage.objects (bucket_id, name) values ('tournament-photos', auth.uid()::text || '/app-check.webp') returning 1) select count(*)::text from x$q$);
  perform pg_temp.app_try('arquivos: site continua enviando', '1', null, 'site',
    $q$with x as (insert into storage.objects (bucket_id, name) values ('tournament-photos', auth.uid()::text || '/app-check.webp') returning 1) select count(*)::text from x$q$);

  -- Conta
  perform pg_temp.app_try('conta: app não exclui a conta', 'negado', null, 'app',
    $q$select public.delete_my_account()::text$q$);
  perform pg_temp.app_try('políticas restritivas criadas', '12', null, 'site',
    $q$select count(*)::text from pg_policies where policyname like 'Connected apps:%' and permissive = 'RESTRICTIVE'$q$);
end;
$run$;

select n, caso, esperado, obtido,
       case when obtido = esperado then 'ok' else 'FALHOU' end as resultado,
       detalhe
from app_results
order by n;
