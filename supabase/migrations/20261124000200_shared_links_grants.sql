-- Archivist: permissões da tabela de links curtos (correção da 0.10.0).
--
-- A migração 20261124000100_shared_links.sql ativou o RLS e criou as políticas,
-- mas não deu à role `authenticated` os privilégios da tabela (como fazem
-- user_records e user_profiles). Sem eles o banco recusa tudo com "permission
-- denied for table shared_links" antes mesmo de avaliar as políticas, e o app
-- mostrava "Não foi possível salvar o link".
--
-- As políticas continuam limitando cada conta às próprias linhas; `anon` segue
-- sem acesso (só pela função get_shared_link).

grant select, insert, update, delete on public.shared_links to authenticated;
