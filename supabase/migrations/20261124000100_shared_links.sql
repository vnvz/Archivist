-- Archivist: links curtos com prévia (spec 03; docs/ACCOUNTS.md §8).
--
-- `https://<site>/s/<id>` mostra nos apps de mensagem o nome do deck, um resumo
-- e a imagem da decklist, e leva ao deck compartilhado (`#/share/<código>`).
-- Cada link guarda uma FOTO do deck no momento em que foi criado ou atualizado
-- (decisão do usuário, 2026-11-24): o código GADB1 e a imagem.
--
-- Links NÃO são listados: não há leitura pública da tabela. Visitantes (e a
-- página `/s/:id`) leem um link por vez, pelo id, só pela função
-- `get_shared_link`. Só quem está logado cria links, e só vê, altera e apaga
-- os próprios.

create table public.shared_links (
  id text primary key check (id ~ '^[0-9A-Za-z]{10}$'),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('deck')),
  record_id text not null check (char_length(record_id) between 1 and 100),
  code text not null check (char_length(code) <= 20000),
  title text not null check (char_length(title) between 1 and 120),
  description text not null check (char_length(description) <= 300),
  image_path text check (image_path is null or char_length(image_path) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index shared_links_user on public.shared_links (user_id, kind, record_id);

comment on table public.shared_links is
  'Links curtos com prévia (Archivist). Não listados: leitura pública só por id (get_shared_link).';

-- Id curto aleatório (10 caracteres base62), gerado no banco com nova tentativa em colisão.
create function public.shared_link_new_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  bytes bytea;
  candidate text;
begin
  loop
    -- 16 bytes aleatórios de gen_random_uuid() (nativo do PostgreSQL 13+, sem extensão).
    bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    candidate := '';
    for i in 0..9 loop
      candidate := candidate || substr(alphabet, (get_byte(bytes, i) % 62) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.shared_links where id = candidate);
  end loop;
  return candidate;
end;
$$;

alter table public.shared_links alter column id set default public.shared_link_new_id();

-- Dono, id e criação controlados pelo banco; `updated_at` a cada alteração.
create function public.shared_links_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.user_id := old.user_id;
    new.kind := old.kind;
    new.created_at := old.created_at;
  else
    new.created_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger shared_links_stamp
before insert or update on public.shared_links
for each row execute function public.shared_links_stamp();

-- Até 200 links por conta (barreira contra abuso; decisão do usuário, 2026-11-24).
create function public.shared_links_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shared_links where user_id = new.user_id) >= 200 then
    raise exception 'Shared link limit reached for this account'
      using errcode = 'P0001', hint = 'link_limit';
  end if;
  return new;
end;
$$;

create trigger shared_links_quota
before insert on public.shared_links
for each row execute function public.shared_links_quota();

-- Mesmo limite de gravações por minuto dos registros sincronizados
-- (`user_records_rate_limit`, 20261118000200_write_rate_limit.sql): a função
-- conta a linha nova pelo tamanho de `data`, que aqui é o código do deck.
create function public.shared_links_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_writes constant integer := 300;
  max_bytes constant bigint := 10 * 1024 * 1024;
  uid uuid := auth.uid();
  incoming bigint := coalesce(pg_column_size(new.code), 0);
  counter public.user_write_rate;
begin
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

create trigger shared_links_rate_limit
before insert or update on public.shared_links
for each row execute function public.shared_links_rate_limit();

-- Acesso: cada pessoa só enxerga e altera os próprios links. Nada para `anon`.
alter table public.shared_links enable row level security;
revoke all on public.shared_links from anon;

create policy "shared_links: read own" on public.shared_links
  for select to authenticated using (user_id = (select auth.uid()));
create policy "shared_links: create own" on public.shared_links
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "shared_links: update own" on public.shared_links
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "shared_links: delete own" on public.shared_links
  for delete to authenticated using (user_id = (select auth.uid()));

-- Leitura pública de UM link pelo id (página /s/:id e visitantes). Não lista nada.
create function public.get_shared_link(p_id text)
returns table (code text, title text, description text, image_path text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.code, l.title, l.description, l.image_path, l.updated_at
  from public.shared_links l
  where l.id = p_id and p_id ~ '^[0-9A-Za-z]{10}$';
$$;

revoke all on function public.get_shared_link(text) from public;
grant execute on function public.get_shared_link(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Imagens das prévias: bucket público (os apps de mensagem baixam sem login).
-- Caminho `<user_id>/<link_id>.jpg`, só JPEG, até 400 KB.
--
-- Arquivos do Storage devem ser apagados pela API do Storage, não por SQL
-- (docs do Supabase: apagar por SQL deixa o arquivo órfão no armazenamento).
-- O app apaga a imagem ao revogar um link e apaga as imagens da conta antes de
-- chamar `delete_my_account`. Se essa etapa falhar, a imagem fica no bucket
-- sem a linha da tabela (ninguém mais chega a ela pela página /s/:id).
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('share-previews', 'share-previews', true, 409600, array['image/jpeg']);

-- Leitura pela URL pública de um bucket público dispensa política. Estas
-- permitem a cada pessoa listar, enviar, substituir e apagar só a própria pasta.
create policy "share-previews: list own" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'share-previews'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
create policy "share-previews: upload own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'share-previews'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
create policy "share-previews: replace own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'share-previews'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
create policy "share-previews: delete own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'share-previews'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
