-- Archivist: limite de gravações por conta (docs/ACCOUNTS.md §2.1).
--
-- Cada conta pode gravar (criar, alterar ou excluir registros em
-- `user_records`) até 300 vezes e 10 MB por minuto. O uso normal fica muito
-- abaixo: cada edição gera uma gravação poucos segundos depois, e o caso mais
-- pesado é o primeiro login, que envia de uma vez o que estava no navegador.
-- Acima do limite o banco recusa a gravação (`hint = 'rate_limited'`); o app
-- espera e tenta de novo, sem perder nada (os dados continuam no navegador).
--
-- Janela fixa de 1 minuto, contada numa tabela à parte que os clientes não
-- enxergam. Uma gravação recusada desfaz também o próprio incremento, então
-- o contador para no limite até a janela virar.

create table public.user_write_rate (
  user_id uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  writes integer not null,
  bytes bigint not null
);

comment on table public.user_write_rate is
  'Contador de gravações por conta no minuto atual (limite de taxa do Archivist).';

-- Sem políticas: nenhum cliente lê ou altera; só o gatilho abaixo (security definer).
alter table public.user_write_rate enable row level security;
revoke all on public.user_write_rate from anon, authenticated;

create function public.user_records_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_writes constant integer := 300;
  max_bytes constant bigint := 10 * 1024 * 1024;
  uid uuid := auth.uid();
  incoming bigint := coalesce(pg_column_size(new.data), 0);
  counter public.user_write_rate;
begin
  -- Sem usuário (painel do Supabase, chave secreta): sem limite.
  if uid is null then
    return new;
  end if;

  insert into public.user_write_rate as w (user_id, window_start, writes, bytes)
  values (uid, now(), 1, incoming)
  on conflict (user_id) do update set
    window_start = case
      when w.window_start <= now() - interval '1 minute' then now()
      else w.window_start
    end,
    writes = case
      when w.window_start <= now() - interval '1 minute' then 1
      else w.writes + 1
    end,
    bytes = case
      when w.window_start <= now() - interval '1 minute' then excluded.bytes
      else w.bytes + excluded.bytes
    end
  returning * into counter;

  if counter.writes > max_writes or counter.bytes > max_bytes then
    raise exception 'Too many changes in a short time; try again in a minute'
      using errcode = 'P0001', hint = 'rate_limited';
  end if;
  return new;
end;
$$;

create trigger user_records_rate_limit
before insert or update on public.user_records
for each row execute function public.user_records_rate_limit();
