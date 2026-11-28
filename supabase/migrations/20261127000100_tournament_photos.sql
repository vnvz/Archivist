-- Archivist: fotos das listas usadas nos torneios (spec 09 §4.1; docs/ACCOUNTS.md).
--
-- Bucket PRIVADO `tournament-photos` (nunca o `share-previews`, que é público): só a
-- própria conta lê, envia, substitui e apaga, e só na pasta `<user_id>/`. Caminho:
-- `<user_id>/<photo_id>.webp` (ou `.jpg`). O app redimensiona a foto (até 2000 px e
-- ~800 KB) e tira os metadados antes de enviar; aqui ficam os limites duros.
--
-- Os valores abaixo (1 MB, WebP/JPEG, 200 fotos por conta) são os mesmos de
-- `TOURNAMENT_PHOTO_LIMITS` (packages/core/src/domain/tournament.ts). Um teste
-- (apps/web/test/tournament-photo-limits.test.ts) lê este arquivo e falha se divergirem.
--
-- Arquivos do Storage são apagados pela API do Storage, não por SQL (apagar a linha de
-- storage.objects deixa o arquivo órfão). O app apaga a foto ao trocá-la, removê-la ou
-- excluir o torneio, e apaga todas as fotos da conta antes de chamar
-- `delete_my_account` (melhor esforço, como as imagens dos links).
--
-- Aplique DEPOIS de 20261127000000_user_records_tournament.sql e ANTES do deploy da
-- 0.13.0 (sem o bucket, o envio de cada foto falha e fica pendente no aparelho).
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tournament-photos', 'tournament-photos', false, 1048576,
        array['image/webp', 'image/jpeg']);

-- Cota e limite por minuto num só lugar, chamados pela política de envio.
-- `security definer`: conta os arquivos da própria pasta e registra a gravação em
-- `user_write_rate` (a mesma janela de 1 minuto dos registros sincronizados,
-- 20261118000200_write_rate_limit.sql), que nenhum cliente lê diretamente.
create function public.tournament_photo_upload_allowed()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  max_photos constant integer := 200;
  max_writes constant integer := 300;
  uid uuid := auth.uid();
  existing integer;
  counter public.user_write_rate;
begin
  if uid is null then
    return false;
  end if;

  -- Na checagem de um INSERT a linha nova ainda não está na tabela.
  select count(*) into existing
  from storage.objects o
  where o.bucket_id = 'tournament-photos'
    and (storage.foldername(o.name))[1] = uid::text;
  if existing >= max_photos then
    return false;
  end if;

  insert into public.user_write_rate as w (user_id, window_start, writes, bytes)
  values (uid, now(), 1, 0)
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
      when w.window_start <= now() - interval '1 minute' then 0
      else w.bytes
    end
  returning * into counter;

  return counter.writes <= max_writes;
end;
$$;

revoke all on function public.tournament_photo_upload_allowed() from public, anon;
grant execute on function public.tournament_photo_upload_allowed() to authenticated;

-- Nada para `anon`; cada conta só na própria pasta.
create policy "tournament-photos: read own" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'tournament-photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
create policy "tournament-photos: upload own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'tournament-photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and public.tournament_photo_upload_allowed()
  );
create policy "tournament-photos: replace own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'tournament-photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'tournament-photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
create policy "tournament-photos: delete own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'tournament-photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
