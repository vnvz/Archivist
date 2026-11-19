-- Archivist: decks e wantlists sincronizados por conta (docs/ACCOUNTS.md).
--
-- Uma linha por registro do usuário. O conteúdo (`data`) é o mesmo JSON que o
-- app guarda no navegador (deck ou wantlist, com `schemaVersion`). O banco só
-- garante dono, tamanho e versão; a validação do conteúdo fica no app, que
-- nunca substitui um registro que não consegue ler.
--
-- Concorrência: `version` é incrementada pelo próprio banco a cada gravação.
-- O app grava com `... where version = <versão que ele viu>`; zero linhas
-- afetadas = alguém gravou antes (conflito, resolvido no app sem perder dados).
-- Exclusões viram marcas (`deleted = true`, `data = null`) para chegarem aos
-- outros dispositivos.

create table public.user_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('deck', 'wantlist')),
  id text not null check (char_length(id) between 1 and 100),
  data jsonb,
  deleted boolean not null default false,
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id),
  constraint user_records_data_present check (deleted or data is not null),
  -- Um deck grande tem poucas dezenas de KB; o limite só barra abuso.
  constraint user_records_data_size check (data is null or pg_column_size(data) <= 1000000)
);

comment on table public.user_records is
  'Decks e wantlists de cada conta (Archivist). Ver docs/ACCOUNTS.md.';

-- Versão e data controladas pelo banco (o cliente não escolhe).
create function public.user_records_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
  else
    new.version := old.version + 1;
    new.user_id := old.user_id;
    new.kind := old.kind;
    new.id := old.id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger user_records_stamp
before insert or update on public.user_records
for each row execute function public.user_records_stamp();

-- Limite de registros por conta (evita uso abusivo do banco gratuito).
create function public.user_records_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.user_records where user_id = new.user_id) >= 2000 then
    raise exception 'Record limit reached for this account' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger user_records_quota
before insert on public.user_records
for each row execute function public.user_records_quota();

-- Cada conta só enxerga e altera as próprias linhas.
alter table public.user_records enable row level security;

create policy "Own records: read" on public.user_records
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Own records: create" on public.user_records
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Own records: update" on public.user_records
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Own records: delete" on public.user_records
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Visitantes sem login não têm acesso nenhum.
revoke all on public.user_records from anon;
grant select, insert, update, delete on public.user_records to authenticated;
