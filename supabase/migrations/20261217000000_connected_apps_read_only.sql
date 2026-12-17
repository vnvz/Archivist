-- Archivist: apps conectados à conta só leem (conector MCP; docs/MCP.md §3).
--
-- O servidor de login (OAuth 2.1 do Supabase Auth) emite para o app conectado (o Claude) um
-- token da própria pessoa, com a declaração extra `client_id`. Sem esta migração, esse token
-- teria os mesmos poderes da sessão do site: as políticas atuais só olham `auth.uid()`. Aqui
-- tokens com `client_id` ficam só com leitura: políticas RESTRITIVAS (somadas às existentes
-- com AND) barram gravação e exclusão em todas as tabelas e buckets que a conta altera, e
-- `delete_my_account` recusa o pedido. A sessão do site (sem `client_id`) não muda nada.
--
-- ORDEM DE PUBLICAÇÃO: aplicar ANTES de ligar o servidor OAuth no painel (docs/MCP.md §6).
-- Depois, rode supabase/checks/20261217_connected_apps_tests.sql.

create function public.is_connected_app()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'client_id'), '') <> '';
$$;

comment on function public.is_connected_app() is
  'true quando o pedido vem de um app conectado (token OAuth com client_id). docs/MCP.md.';

revoke all on function public.is_connected_app() from public;
grant execute on function public.is_connected_app() to anon, authenticated;

-- Registros sincronizados (decks, wantlists, tierlists, torneios, binders) ------------------

create policy "Connected apps: no insert" on public.user_records
  as restrictive for insert to authenticated
  with check (not public.is_connected_app());

create policy "Connected apps: no update" on public.user_records
  as restrictive for update to authenticated
  using (not public.is_connected_app())
  with check (not public.is_connected_app());

create policy "Connected apps: no delete" on public.user_records
  as restrictive for delete to authenticated
  using (not public.is_connected_app());

-- Perfil (foto) ------------------------------------------------------------------------------

create policy "Connected apps: no insert" on public.user_profiles
  as restrictive for insert to authenticated
  with check (not public.is_connected_app());

create policy "Connected apps: no update" on public.user_profiles
  as restrictive for update to authenticated
  using (not public.is_connected_app())
  with check (not public.is_connected_app());

create policy "Connected apps: no delete" on public.user_profiles
  as restrictive for delete to authenticated
  using (not public.is_connected_app());

-- Links curtos -------------------------------------------------------------------------------

create policy "Connected apps: no insert" on public.shared_links
  as restrictive for insert to authenticated
  with check (not public.is_connected_app());

create policy "Connected apps: no update" on public.shared_links
  as restrictive for update to authenticated
  using (not public.is_connected_app())
  with check (not public.is_connected_app());

create policy "Connected apps: no delete" on public.shared_links
  as restrictive for delete to authenticated
  using (not public.is_connected_app());

-- Arquivos (fotos de torneio e prévias dos links): vale para todos os buckets ----------------

create policy "Connected apps: no upload" on storage.objects
  as restrictive for insert to authenticated
  with check (not public.is_connected_app());

create policy "Connected apps: no replace" on storage.objects
  as restrictive for update to authenticated
  using (not public.is_connected_app())
  with check (not public.is_connected_app());

create policy "Connected apps: no delete" on storage.objects
  as restrictive for delete to authenticated
  using (not public.is_connected_app());

-- Excluir a conta: só pela sessão do site ----------------------------------------------------

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if public.is_connected_app() then
    raise exception 'Connected apps cannot delete the account' using errcode = '42501';
  end if;
  delete from public.user_records where user_id = uid;
  delete from auth.users where id = uid;
end;
$$;
