-- Archivist: verificação manual de `am_i_admin()` (spec 13, parte A; docs/ADMIN.md §1).
--
-- Rode no SQL Editor DEPOIS de aplicar 20261204000000_am_i_admin.sql. Mesmo modelo de
-- 20261203_user_records_binder_tests.sql: cada caso roda com a role e a sessão (JWT) de uma
-- conta e é SEMPRE desfeito (subtransação com erro forçado): nada fica gravado, nem a linha de
-- teste em `admins`. O resultado é uma tabela com "ok" ou "FALHOU" por caso.
--
-- Usa a conta mais antiga de auth.users. Para o caso "admin", ela é inserida em `admins`
-- dentro da subtransação (desfeita ao fim); para o caso "comum", removida dela, também
-- desfeito. Assim o teste vale com ou sem administrador cadastrado.

create temp table spec13_results (n serial, caso text, esperado text, obtido text, detalhe text);

-- Executa `p_sql` (um `select` que devolve texto) como `p_role`, depois de `p_setup` (que roda
-- como dono). Tudo desfeito no fim; o valor devolvido (ou "erro") vai para a tabela.
create function pg_temp.spec13_try(
  p_caso text,
  p_esperado text,
  p_role text,
  p_uid uuid,
  p_setup text,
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
begin
  begin
    if p_setup is not null then
      execute p_setup;
    end if;
    perform set_config(
      'request.jwt.claims',
      case when p_uid is null then json_build_object('role', p_role)::text
           else json_build_object('sub', p_uid, 'role', p_role)::text end,
      true
    );
    execute format('set local role %I', p_role);
    execute p_sql into valor;
    raise exception 'spec13: %', coalesce(valor, 'null') using hint = 'spec13_value';
  exception when others then
    get stacked diagnostics msg = message_text, marker = pg_exception_hint;
    obtido := case when marker = 'spec13_value' then substr(msg, length('spec13: ') + 1)
                   else 'erro' end;
  end;
  insert into spec13_results (caso, esperado, obtido, detalhe)
  values (p_caso, p_esperado, obtido, case when obtido = 'erro' then left(msg, 200) else '' end);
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
  perform pg_temp.spec13_try(
    'anon não executa', 'erro', 'anon', null, null,
    'select public.am_i_admin()::text');
  perform pg_temp.spec13_try(
    'conta comum recebe false', 'false', 'authenticated', uid,
    format('delete from public.admins where user_id = %L', uid),
    'select public.am_i_admin()::text');
  perform pg_temp.spec13_try(
    'conta admin recebe true', 'true', 'authenticated', uid,
    format('insert into public.admins (user_id, note) values (%L, %L) on conflict do nothing',
           uid, 'spec13 teste'),
    'select public.am_i_admin()::text');
  perform pg_temp.spec13_try(
    'conta logada continua sem ler a tabela admins', 'erro', 'authenticated', uid, null,
    'select count(*)::text from public.admins');
end;
$run$;

select n, caso, esperado, obtido,
  case when esperado = obtido then 'ok' else 'FALHOU' end as resultado,
  detalhe
from spec13_results
order by n;
