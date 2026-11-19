-- Archivist: relatos do formulário de contato (docs/ARCHITECTURE.md §5.11).
--
-- Bugs, sugestões, pedidos e relatos de segurança enviados por qualquer
-- visitante, com ou sem conta. O navegador NÃO fala com estas tabelas: envia
-- para a função do servidor (`/api/feedback`), que valida o relato e chama
-- `submit_feedback` com a chave secreta. Visitantes e contas não têm nenhum
-- acesso (sem políticas de RLS, privilégios revogados).
--
-- Para ler: painel do Supabase → Table Editor → feedback.
--
-- Limite de envios: 5 por hora e 20 por dia para cada origem, e 200 por dia
-- no total. A origem é um HMAC do IP calculado no servidor (com um sal
-- secreto); o IP nunca chega ao banco, e os contadores ficam numa tabela à
-- parte, sem ligação com os relatos. Contadores antigos são apagados a cada
-- envio.

create table public.feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('bug', 'suggestion', 'other', 'security')),
  -- Mesmos limites de packages/core/src/feedback/feedback.ts (o servidor valida antes).
  message text not null check (char_length(message) between 10 and 3000),
  email text check (email is null or char_length(email) <= 254),
  context jsonb check (context is null or pg_column_size(context) <= 4096),
  deck_code text check (deck_code is null or char_length(deck_code) <= 8000),
  -- Marcação manual pelo painel, para organizar o que já foi lido/resolvido.
  status text not null default 'new' check (status in ('new', 'read', 'done'))
);

comment on table public.feedback is
  'Relatos do formulário de contato do Archivist. Ver docs/ARCHITECTURE.md §5.11.';

create index feedback_created_at on public.feedback (created_at desc);

alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

create table public.feedback_rate (
  key text primary key,
  window_start timestamptz not null,
  count integer not null
);

comment on table public.feedback_rate is
  'Contadores do limite de envios do formulário de contato (sem ligação com os relatos).';

alter table public.feedback_rate enable row level security;
revoke all on public.feedback_rate from anon, authenticated;

-- Conta um envio na janela `key`; devolve true se ainda estiver dentro do limite.
create function public.feedback_rate_hit(p_key text, p_window interval, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_count integer;
begin
  insert into public.feedback_rate as r (key, window_start, count)
  values (p_key, now(), 1)
  on conflict (key) do update set
    window_start = case when r.window_start <= now() - p_window then now() else r.window_start end,
    count = case when r.window_start <= now() - p_window then 1 else r.count + 1 end
  returning count into current_count;
  return current_count <= p_max;
end;
$$;

-- Grava um relato, se a origem e o total ainda estiverem dentro do limite.
-- Devolve 'ok' ou 'rate_limited'. Os limites contam também os envios recusados,
-- então insistir não abre espaço antes da janela virar.
create function public.submit_feedback(
  p_kind text,
  p_message text,
  p_email text,
  p_context jsonb,
  p_deck_code text,
  p_origin text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Duas atribuições separadas: as duas janelas contam sempre (um AND poderia pular a segunda).
  hour_ok boolean;
  day_ok boolean;
begin
  if p_origin is null or p_origin !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid origin' using errcode = '22023';
  end if;

  delete from public.feedback_rate where window_start < now() - interval '2 days';

  hour_ok := public.feedback_rate_hit('origin-hour:' || p_origin, interval '1 hour', 5);
  day_ok := public.feedback_rate_hit('origin-day:' || p_origin, interval '1 day', 20);
  if not (hour_ok and day_ok) then
    return 'rate_limited';
  end if;
  if not public.feedback_rate_hit('global-day', interval '1 day', 200) then
    return 'rate_limited';
  end if;

  insert into public.feedback (kind, message, email, context, deck_code)
  values (p_kind, p_message, p_email, p_context, p_deck_code);
  return 'ok';
end;
$$;

-- Funções nascem executáveis por todos (PUBLIC): só o servidor (chave secreta) pode chamá-las.
revoke all on function public.feedback_rate_hit(text, interval, integer) from public, anon, authenticated;
revoke all on function public.submit_feedback(text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.submit_feedback(text, text, text, jsonb, text, text) to service_role;
