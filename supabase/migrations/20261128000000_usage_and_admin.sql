-- Archivist: uso agregado do site e painel de administração (docs/ADMIN.md).
--
-- Duas partes independentes:
--
-- 1. USO AGREGADO. O navegador envia eventos fechados (uma tela aberta, uma exportação…) para
--    a função do servidor `/api/usage`, que valida e chama `record_usage` com a chave
--    secreta. O banco guarda só CONTAGENS por dia, evento e dimensão (`usage_daily`); nunca
--    um registro por pessoa. Para contar visitantes únicos do dia sem identificar ninguém,
--    o servidor manda um código derivado do IP e do navegador com um sal secreto e a data de
--    hoje (muda todo dia, não dá para ligar um dia ao outro). Os códigos (`usage_visitors`)
--    são apagados depois de 2 dias; só a contagem fica.
--
-- 2. ADMINISTRAÇÃO. A tabela `admins` lista as contas que podem abrir o painel. Ela só é
--    editável pelo SQL Editor do Supabase (nenhum papel do app tem acesso). A função
--    `admin_dashboard` devolve só números (contagens), nenhum e-mail, nome, deck ou texto
--    de relato, e recusa quem não está em `admins`, mesmo chamada direto pela API.
--
-- Tudo é somente leitura para o painel. Os limites de envio reaproveitam
-- `feedback_rate_hit` (migração 20261119000000_feedback.sql): aplique-a antes desta.

-- ---------------------------------------------------------------------------
-- Uso agregado
-- ---------------------------------------------------------------------------

create table public.usage_daily (
  day date not null,
  event text not null check (event ~ '^[a-z_]{1,32}$'),
  dim text not null default '' check (char_length(dim) <= 48),
  count bigint not null default 0,
  primary key (day, event, dim)
);

comment on table public.usage_daily is
  'Contagens diárias de uso do site (UTC), por evento e dimensão. Sem dados de pessoas. Ver docs/ADMIN.md.';

alter table public.usage_daily enable row level security;
revoke all on public.usage_daily from anon, authenticated;

create table public.usage_visitors (
  day date not null,
  visitor text not null check (visitor ~ '^[0-9a-f]{64}$'),
  primary key (day, visitor)
);

comment on table public.usage_visitors is
  'Códigos do dia para contar visitantes únicos; apagados após 2 dias. Ver docs/ADMIN.md.';

alter table public.usage_visitors enable row level security;
revoke all on public.usage_visitors from anon, authenticated;

-- Soma um lote de eventos nas contagens de hoje. Devolve 'ok' ou 'rate_limited'.
-- `p_visitor` (opcional) é o código do dia; só o primeiro de cada código conta como visitante.
create function public.record_usage(p_origin text, p_visitor text, p_events jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  ev jsonb;
  inserted integer;
  -- Atribuições separadas: as duas janelas contam sempre (um AND poderia pular a segunda).
  hour_ok boolean;
  day_ok boolean;
begin
  if p_origin is null or p_origin !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid origin' using errcode = '22023';
  end if;
  if p_visitor is not null and p_visitor !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid visitor' using errcode = '22023';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 30 then
    raise exception 'invalid events' using errcode = '22023';
  end if;

  -- Limpeza: códigos de visitantes só duram hoje e ontem; contadores de limite, 2 dias.
  delete from public.usage_visitors where day < today - 1;
  delete from public.feedback_rate where window_start < now() - interval '2 days';

  hour_ok := public.feedback_rate_hit('usage-origin-hour:' || p_origin, interval '1 hour', 120);
  day_ok := public.feedback_rate_hit('usage-origin-day:' || p_origin, interval '1 day', 600);
  if not (hour_ok and day_ok) then
    return 'rate_limited';
  end if;
  if not public.feedback_rate_hit('usage-global-day', interval '1 day', 50000) then
    return 'rate_limited';
  end if;

  if p_visitor is not null then
    insert into public.usage_visitors (day, visitor) values (today, p_visitor)
    on conflict do nothing;
    get diagnostics inserted = row_count;
    if inserted = 1 then
      insert into public.usage_daily as u (day, event, dim, count)
      values (today, 'visitor', '', 1)
      on conflict (day, event, dim) do update set count = u.count + 1;
    end if;
  end if;

  for ev in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(ev) <> 'object' then
      continue;
    end if;
    insert into public.usage_daily as u (day, event, dim, count)
    values (today, ev ->> 'event', coalesce(ev ->> 'dim', ''), 1)
    on conflict (day, event, dim) do update set count = u.count + 1;
  end loop;

  return 'ok';
end;
$$;

-- Só o servidor (chave secreta) grava uso.
revoke all on function public.record_usage(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_usage(text, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Administração
-- ---------------------------------------------------------------------------

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now()
);

comment on table public.admins is
  'Contas que podem abrir o painel de administração. Editável só pelo SQL Editor. Ver docs/ADMIN.md.';

alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- Painel: só números, e só para quem está em `admins`. `p_days`: 1 a 180 (padrão 30).
-- Dias em UTC. Contas e registros contam o que existe agora; o uso vem de `usage_daily`.
create function public.admin_dashboard(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  span integer := least(greatest(coalesce(p_days, 30), 1), 180);
  since date := (now() at time zone 'utc')::date - (least(greatest(coalesce(p_days, 30), 1), 180) - 1);
begin
  if (select auth.uid()) is null
     or not exists (select 1 from public.admins where user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'generatedAt', now(),
    'days', span,
    'usage', coalesce((
      select jsonb_agg(
        jsonb_build_object('day', u.day, 'event', u.event, 'dim', u.dim, 'count', u.count)
        order by u.day, u.event, u.dim)
      from public.usage_daily u
      where u.day >= since
    ), '[]'::jsonb),
    'accounts', jsonb_build_object(
      'total', (select count(*) from auth.users),
      'active7', (select count(*) from auth.users where last_sign_in_at >= now() - interval '7 days'),
      'active30', (select count(*) from auth.users where last_sign_in_at >= now() - interval '30 days'),
      'newPerDay', coalesce((
        select jsonb_agg(jsonb_build_object('day', s.d, 'count', s.c) order by s.d)
        from (
          select (created_at at time zone 'utc')::date as d, count(*) as c
          from auth.users
          where (created_at at time zone 'utc')::date >= since
          group by 1
        ) s
      ), '[]'::jsonb),
      'providers', coalesce((
        select jsonb_agg(jsonb_build_object('provider', p.provider, 'count', p.c) order by p.c desc)
        from (select provider, count(*) as c from auth.identities group by provider) p
      ), '[]'::jsonb)
    ),
    'records', jsonb_build_object(
      'byKind', coalesce((
        select jsonb_agg(jsonb_build_object('kind', k.kind, 'count', k.c) order by k.c desc)
        from (
          select kind, count(*) as c from public.user_records where not deleted group by kind
        ) k
      ), '[]'::jsonb),
      'accountsWithRecords',
        (select count(distinct user_id) from public.user_records where not deleted)
    ),
    'sharedLinks', jsonb_build_object('total', (select count(*) from public.shared_links)),
    'feedback', jsonb_build_object(
      'byKind', coalesce((
        select jsonb_agg(jsonb_build_object('kind', f.kind, 'count', f.c) order by f.c desc)
        from (
          select kind, count(*) as c from public.feedback
          where created_at >= now() - interval '30 days'
          group by kind
        ) f
      ), '[]'::jsonb),
      'open', (select count(*) from public.feedback where status = 'new'),
      'last7', (select count(*) from public.feedback where created_at >= now() - interval '7 days')
    )
  );
end;
$$;

-- Qualquer conta logada pode chamar; quem não está em `admins` recebe 'forbidden'. `anon` não.
revoke all on function public.admin_dashboard(integer) from public, anon, authenticated;
grant execute on function public.admin_dashboard(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Como virar admin (rode UMA vez no SQL Editor, trocando o e-mail pelo da sua conta):
--
--   insert into public.admins (user_id, note)
--   select id, 'owner' from auth.users where email = 'seu-email@exemplo.com';
--
-- Para remover o acesso: delete from public.admins where user_id = '<id>';
-- ---------------------------------------------------------------------------
