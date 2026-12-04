-- Archivist: "esta conta é admin?" para o menu da conta (spec 13, parte A; docs/ADMIN.md §1).
--
-- O menu da conta mostra o link do painel de administração (`#/admin`) só para quem está em
-- `admins`. Até aqui isso só se descobria chamando `admin_dashboard`, que é pesada. Esta função
-- responde só sobre a conta logada: não revela quem mais é admin nem abre `select` na tabela.
--
-- ORDEM DE PUBLICAÇÃO: pode ser aplicada antes ou depois do deploy da 0.15.1. Sem ela, o app
-- recebe 404 (`PGRST202`) e simplesmente não mostra o link (na dúvida, esconde). Quem decide o
-- acesso continua sendo `admin_dashboard` (recusa quem não é admin). Depende de
-- 20261128000000_usage_and_admin.sql (tabela `admins`). Depois de aplicar, rode
-- supabase/checks/20261204_am_i_admin_tests.sql.

create function public.am_i_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

comment on function public.am_i_admin() is
  'true se a conta logada está em admins. Só sobre a própria conta (spec 13).';

-- Só contas logadas; `anon` não executa.
revoke all on function public.am_i_admin() from public, anon, authenticated;
grant execute on function public.am_i_admin() to authenticated;
