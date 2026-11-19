-- Archivist: a própria pessoa exclui a conta pelo site (docs/ACCOUNTS.md).
--
-- O cliente do navegador não pode apagar usuários do Supabase Auth. Esta
-- função roda com os privilégios de quem a criou (security definer) e apaga
-- só a conta de quem a chama (`auth.uid()`). As linhas de `user_records`
-- saem junto (`on delete cascade`), assim como as identidades e sessões do
-- Supabase Auth. Não há como passar outro id: a função não tem parâmetros.

create function public.delete_my_account()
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
  delete from public.user_records where user_id = uid;
  delete from auth.users where id = uid;
end;
$$;

comment on function public.delete_my_account() is
  'Exclui a conta de quem chama e todos os decks e wantlists dela (Archivist).';

-- Só quem está logado pode chamar (e só afeta a própria conta).
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
