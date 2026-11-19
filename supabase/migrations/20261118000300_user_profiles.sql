-- Archivist: foto de perfil escolhida pela própria pessoa (docs/ACCOUNTS.md §2.6).
--
-- Uma linha por conta. A foto é reduzida no navegador (256×256, sem metadados
-- como localização) e guardada como `data:` URL, com no máximo ~110 KB. É
-- privada como os decks: só a própria conta lê e altera. Sai junto com a conta
-- (`on delete cascade`, inclusive pela função `delete_my_account`).

create table public.user_profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  avatar text,
  updated_at timestamptz not null default now(),
  constraint user_profiles_avatar_format check (
    avatar is null
    or (
      avatar ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'
      and char_length(avatar) <= 150000
    )
  )
);

comment on table public.user_profiles is
  'Foto de perfil de cada conta (Archivist). Ver docs/ACCOUNTS.md.';

create function public.user_profiles_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger user_profiles_stamp
before insert or update on public.user_profiles
for each row execute function public.user_profiles_stamp();

alter table public.user_profiles enable row level security;

create policy "Own profile: read" on public.user_profiles
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Own profile: create" on public.user_profiles
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Own profile: update" on public.user_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Own profile: delete" on public.user_profiles
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.user_profiles from anon;
grant select, insert, update, delete on public.user_profiles to authenticated;
