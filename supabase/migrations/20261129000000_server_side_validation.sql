-- Archivist: validação no servidor e endurecimento (spec 10; docs/ACCOUNTS.md §9).
--
-- Até aqui o banco só garantia dono, tamanho e versão dos registros; o conteúdo era
-- validado só no app. Quem editasse o armazenamento do navegador, ou chamasse a API com o
-- próprio token, gravava qualquer coisa na nuvem. A partir desta migração o banco não
-- confia no cliente:
--
-- 1. `user_records`: cada gravação passa por `user_records_validate` (estrutura e tetos
--    de sanidade de deck, wantlist, tierlist e torneio; ids de carta no formato oficial).
--    Os tetos estão em `user_records_limits()`, cópia de `RECORD_LIMITS`
--    (packages/core/src/domain/limits.ts); um teste (apps/web/test/record-limits.test.ts)
--    falha se divergirem. Recusa: `hint = 'invalid_record'`.
-- 2. Cota de 20 MB por conta (soma dos registros, contador mantido por gatilho):
--    `hint = 'storage_quota'`. O limite de 2000 registros ganha `hint = 'record_limit'`.
-- 3. Cotas sem corrida: as contagens de registros e de links passam a serializar por conta
--    (`pg_advisory_xact_lock`).
-- 4. `shared_links`: código só GADB1; imagem só em `<conta>/<id do link>.jpg`.
-- 5. Bucket `share-previews`: só envia a imagem de um link da própria conta, com cota de
--    200 arquivos e o mesmo limite de gravações por minuto dos registros.
--
-- Nada existente é apagado nem reescrito: as regras novas valem para as próximas gravações
-- (as restrições de `shared_links` são `not valid`). Antes de aplicar, rode a consulta de
-- diagnóstico (supabase/checks/20261129_server_side_validation_diagnostic.sql), que mostra o
-- que já existe fora das regras sem alterar nada.
--
-- Ordem: aplique ANTES do deploy da 0.14.2. Compatibilidade: o app só grava o que os
-- próprios leitores aceitam, e os tetos daqui são iguais ou maiores que os do app. Versões
-- anteriores do app não conhecem os `hint`s novos: um registro recusado aparece para elas
-- como erro de servidor e a sincronização tenta de novo depois (nada se perde no navegador).
--
-- Fora de escopo (decisões do CLAUDE.md §7): legalidade do deck e existência da carta no
-- catálogo. Moderação de título/descrição dos links: feita na saída, em /s/:id.

-- [validação: início] (copiado pelo diagnóstico; ver apps/web/test/record-limits.test.ts)
-- ---------------------------------------------------------------------------
-- 1. Tetos (fonte única no app: RECORD_LIMITS; não edite um sem o outro)
-- ---------------------------------------------------------------------------

create function public.user_records_limits()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select $limits$
{
  "recordBytes": 1000000,
  "accountBytes": 20971520,
  "idLength": 100,
  "timestamp": 40,
  "nameSnapshot": 200,
  "format": 50,
  "deck": {
    "name": 200,
    "notes": 10000,
    "folder": 80,
    "tags": 20,
    "tagLength": 60,
    "versions": 50,
    "versionLabel": 120,
    "zoneEntries": 500,
    "quantity": 99
  },
  "wantlist": {
    "name": 200,
    "notes": 10000,
    "entries": 10000,
    "note": 120,
    "quantity": 999
  },
  "tierlist": {
    "name": 200,
    "description": 1000,
    "tiers": 10,
    "tierLabel": 24,
    "tierId": 40,
    "items": 5000
  },
  "tournament": {
    "name": 80,
    "location": 80,
    "placement": 20,
    "notes": 1000,
    "deckName": 80,
    "roundLabel": 30,
    "opponentName": 60,
    "opponentDeckName": 60,
    "championName": 80,
    "comment": 500,
    "rounds": 30,
    "playerCount": 10000,
    "code": 20000,
    "refId": 100,
    "photoSide": 10000,
    "photoBytes": 1048576
  },
  "cardIdPattern": "^[0-9A-Za-z]{10}$",
  "zones": [
    "main",
    "material",
    "sideboard",
    "pantheon",
    "tokens",
    "maybeboard"
  ],
  "keys": {
    "deck": [
      "schemaVersion",
      "id",
      "name",
      "format",
      "zones",
      "notes",
      "favorite",
      "folder",
      "tags",
      "versions",
      "createdAt",
      "updatedAt",
      "revision"
    ],
    "wantlist": [
      "schemaVersion",
      "id",
      "name",
      "entries",
      "notes",
      "createdAt",
      "updatedAt",
      "revision"
    ],
    "tierlist": [
      "schemaVersion",
      "id",
      "name",
      "description",
      "subject",
      "tiers",
      "placements",
      "unranked",
      "createdAt",
      "updatedAt",
      "revision"
    ],
    "tournament": [
      "schemaVersion",
      "id",
      "name",
      "date",
      "location",
      "format",
      "deck",
      "list",
      "placement",
      "playerCount",
      "notes",
      "rounds",
      "finished",
      "createdAt",
      "updatedAt",
      "revision"
    ]
  },
  "schemaVersions": {
    "deck": 5,
    "wantlist": 1,
    "tierlist": 1,
    "tournament": 2
  }
}
$limits$::jsonb
$$;

-- ---------------------------------------------------------------------------
-- 2. Peças da validação (puras). Todas devolvem true/false, nunca null.
--    Comprimento de texto em caracteres (char_length conta pontos de código; o app conta
--    unidades UTF-16, que nunca são menos: o banco nunca é mais estrito que o app).
-- ---------------------------------------------------------------------------

-- Texto com tamanho entre min_len e max_len (ausente ou de outro tipo: false).
create function public.ur_text(v jsonb, max_len integer, min_len integer default 0)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(v) = 'string' then char_length(v #>> '{}') between min_len and max_len
    else false
  end;
$$;

-- Ausente ou texto (campos que registros antigos podem não ter).
create function public.ur_opt_text(v jsonb, max_len integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or public.ur_text(v, max_len);
$$;

-- Ausente, null ou texto.
create function public.ur_text_or_null(v jsonb, max_len integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or jsonb_typeof(v) = 'null' or public.ur_text(v, max_len);
$$;

-- Número inteiro entre lo e hi (1.5, 1e15 acima do teto, texto: false).
create function public.ur_int(v jsonb, lo numeric, hi numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(v) = 'number' then
      (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric)
      and (v #>> '{}')::numeric between lo and hi
    else false
  end;
$$;

create function public.ur_bool(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(v) = 'boolean', false);
$$;

-- Texto dentro de uma lista fechada.
create function public.ur_one_of(v jsonb, allowed text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(v) = 'string' then (v #>> '{}') = any (allowed)
    else false
  end;
$$;

-- Lista com no máximo max_len itens.
create function public.ur_array(v jsonb, max_len integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(v) = 'array' then jsonb_array_length(v) <= max_len
    else false
  end;
$$;

-- Id oficial de carta ou de edição (10 caracteres base62, como na API).
create function public.ur_card_id(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(v) = 'string' then
      (v #>> '{}') ~ (public.user_records_limits() ->> 'cardIdPattern')
    else false
  end;
$$;

-- Ausente, null ou id oficial.
create function public.ur_card_id_or_null(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or jsonb_typeof(v) = 'null' or public.ur_card_id(v);
$$;

-- Data ISO como o app grava (createdAt, updatedAt, savedAt).
create function public.ur_timestamp(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.ur_text(v, (public.user_records_limits() ->> 'timestamp')::integer);
$$;

-- Zonas de um deck (ou de uma versão salva). null = válidas; senão, o problema.
create function public.ur_zones_problem(z jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := public.user_records_limits();
  zone text;
  entries jsonb;
  e jsonb;
begin
  if coalesce(jsonb_typeof(z), '') <> 'object' then
    return 'zones: expected an object';
  end if;
  for zone, entries in select key, value from jsonb_each(z) loop
    if not (lim -> 'zones') ? zone then
      return 'zones: unknown zone';
    end if;
    if not public.ur_array(entries, (lim #>> '{deck,zoneEntries}')::integer) then
      return 'zones: not a list or too many cards';
    end if;
    for e in select value from jsonb_array_elements(entries) loop
      if jsonb_typeof(e) <> 'object'
        or not public.ur_card_id(e -> 'cardId')
        or not public.ur_int(e -> 'quantity', 1, (lim #>> '{deck,quantity}')::numeric)
        or not public.ur_text(e -> 'nameSnapshot', (lim ->> 'nameSnapshot')::integer)
        or not public.ur_card_id_or_null(e -> 'editionId')
      then
        return 'zones: invalid card entry';
      end if;
    end loop;
  end loop;
  return null;
end;
$$;

create function public.ur_deck_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := public.user_records_limits();
  l constant jsonb := lim -> 'deck';
  version jsonb;
  problem text;
begin
  if not public.ur_opt_text(d -> 'name', (l ->> 'name')::integer) then return 'name'; end if;
  if not public.ur_opt_text(d -> 'format', (lim ->> 'format')::integer) then return 'format'; end if;
  if not public.ur_opt_text(d -> 'notes', (l ->> 'notes')::integer) then return 'notes'; end if;
  if not public.ur_text_or_null(d -> 'folder', (l ->> 'folder')::integer) then return 'folder'; end if;
  if d ? 'favorite' and not public.ur_bool(d -> 'favorite') then return 'favorite'; end if;
  if d ? 'tags' then
    if not public.ur_array(d -> 'tags', (l ->> 'tags')::integer) then return 'tags'; end if;
    if exists (
      select 1 from jsonb_array_elements(d -> 'tags') t
      where not public.ur_text(t, (l ->> 'tagLength')::integer)
    ) then
      return 'tags';
    end if;
  end if;
  if d ? 'zones' then
    problem := public.ur_zones_problem(d -> 'zones');
    if problem is not null then return problem; end if;
  end if;
  if d ? 'versions' then
    if not public.ur_array(d -> 'versions', (l ->> 'versions')::integer) then
      return 'versions: not a list or too many';
    end if;
    for version in select value from jsonb_array_elements(d -> 'versions') loop
      if jsonb_typeof(version) <> 'object'
        or not public.ur_text(version -> 'id', (lim ->> 'idLength')::integer)
        or not public.ur_text(version -> 'label', (l ->> 'versionLabel')::integer)
        or not public.ur_timestamp(version -> 'createdAt')
        or not public.ur_text(version -> 'format', (lim ->> 'format')::integer)
      then
        return 'versions: invalid version';
      end if;
      problem := public.ur_zones_problem(version -> 'zones');
      if problem is not null then return 'versions: ' || problem; end if;
    end loop;
  end if;
  return null;
end;
$$;

create function public.ur_wantlist_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := public.user_records_limits();
  l constant jsonb := lim -> 'wantlist';
  e jsonb;
begin
  if not public.ur_opt_text(d -> 'name', (l ->> 'name')::integer) then return 'name'; end if;
  if not public.ur_opt_text(d -> 'notes', (l ->> 'notes')::integer) then return 'notes'; end if;
  if d ? 'entries' then
    if not public.ur_array(d -> 'entries', (l ->> 'entries')::integer) then
      return 'entries: not a list or too many';
    end if;
    for e in select value from jsonb_array_elements(d -> 'entries') loop
      if jsonb_typeof(e) <> 'object'
        or not public.ur_card_id(e -> 'cardId')
        or not public.ur_card_id_or_null(e -> 'editionId')
        or not public.ur_int(e -> 'quantity', 1, (l ->> 'quantity')::numeric)
        or not public.ur_text(e -> 'nameSnapshot', (lim ->> 'nameSnapshot')::integer)
        or not public.ur_opt_text(e -> 'note', (l ->> 'note')::integer)
      then
        return 'entries: invalid entry';
      end if;
    end loop;
  end if;
  return null;
end;
$$;

create function public.ur_tier_item_ok(item jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(item) = 'object' then
      public.ur_card_id(item -> 'cardId')
      and public.ur_text(item -> 'nameSnapshot', (public.user_records_limits() ->> 'nameSnapshot')::integer)
      and public.ur_card_id_or_null(item -> 'editionId')
    else false
  end;
$$;

create function public.ur_tierlist_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := public.user_records_limits();
  l constant jsonb := lim -> 'tierlist';
  tier jsonb;
  lst jsonb;
  total integer := 0;
begin
  if not public.ur_opt_text(d -> 'name', (l ->> 'name')::integer) then return 'name'; end if;
  if not public.ur_opt_text(d -> 'description', (l ->> 'description')::integer) then
    return 'description';
  end if;
  if d ? 'subject' then
    if jsonb_typeof(d -> 'subject') <> 'object'
      or not public.ur_one_of(d #> '{subject,kind}', array['champions', 'cards'])
      or coalesce(jsonb_typeof(d #> '{subject,filter}'), 'null') not in ('null', 'object')
    then
      return 'subject';
    end if;
  end if;
  if d ? 'tiers' then
    if not public.ur_array(d -> 'tiers', (l ->> 'tiers')::integer) then
      return 'tiers: expected 1 to 10';
    end if;
    if jsonb_array_length(d -> 'tiers') < 1 then
      return 'tiers: expected 1 to 10';
    end if;
    for tier in select value from jsonb_array_elements(d -> 'tiers') loop
      if jsonb_typeof(tier) <> 'object'
        or not public.ur_text(tier -> 'id', (l ->> 'tierId')::integer, 1)
        or tier ->> 'id' = 'unranked'
        or not public.ur_text(tier -> 'label', (l ->> 'tierLabel')::integer)
        or not coalesce((tier ->> 'color') ~ '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$', false)
        or jsonb_typeof(tier -> 'color') <> 'string'
      then
        return 'tiers: invalid tier';
      end if;
    end loop;
  end if;
  if d ? 'placements' then
    if jsonb_typeof(d -> 'placements') <> 'object' then return 'placements'; end if;
    if (select count(*) from jsonb_object_keys(d -> 'placements')) > (l ->> 'tiers')::integer * 2 then
      return 'placements: too many lists';
    end if;
    for lst in select value from jsonb_each(d -> 'placements') loop
      if jsonb_typeof(lst) <> 'array' then return 'placements: not a list'; end if;
      total := total + jsonb_array_length(lst);
    end loop;
  end if;
  if d ? 'unranked' then
    if jsonb_typeof(d -> 'unranked') <> 'array' then return 'unranked: not a list'; end if;
    total := total + jsonb_array_length(d -> 'unranked');
  end if;
  if total > (l ->> 'items')::integer then return 'too many cards'; end if;
  if exists (
    select 1
    from (
      select value as items from jsonb_each(coalesce(d -> 'placements', '{}'::jsonb))
      union all
      select coalesce(d -> 'unranked', '[]'::jsonb)
    ) lists,
    jsonb_array_elements(lists.items) item
    where not public.ur_tier_item_ok(item)
  ) then
    return 'invalid card';
  end if;
  return null;
end;
$$;

create function public.ur_round_ok(r jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  l constant jsonb := public.user_records_limits() -> 'tournament';
  champion jsonb := r -> 'opponentChampion';
  games jsonb := r -> 'games';
  start jsonb := r -> 'firstGameStart';
begin
  if jsonb_typeof(r) <> 'object'
    or not public.ur_text(r -> 'id', (l ->> 'refId')::integer, 1)
    or not public.ur_opt_text(r -> 'label', (l ->> 'roundLabel')::integer)
    or not public.ur_one_of(r -> 'stage', array['swiss', 'playoff'])
    or not public.ur_opt_text(r -> 'opponentName', (l ->> 'opponentName')::integer)
    or not public.ur_opt_text(r -> 'opponentDeckName', (l ->> 'opponentDeckName')::integer)
    or not public.ur_one_of(r -> 'matchType', array['bo1', 'bo3'])
    or not public.ur_one_of(r -> 'result', array['win', 'loss', 'draw', 'bye', 'noShow'])
    or not public.ur_opt_text(r -> 'comment', (l ->> 'comment')::integer)
  then
    return false;
  end if;
  if coalesce(jsonb_typeof(champion), 'null') <> 'null' then
    if jsonb_typeof(champion) <> 'object'
      or not public.ur_card_id_or_null(champion -> 'cardId')
      or not public.ur_text(champion -> 'name', (l ->> 'championName')::integer, 1)
    then
      return false;
    end if;
  end if;
  if coalesce(jsonb_typeof(games), 'null') <> 'null' then
    if jsonb_typeof(games) <> 'object'
      or not public.ur_int(games -> 'wins', 0, 3)
      or not public.ur_int(games -> 'losses', 0, 3)
      or not public.ur_int(games -> 'draws', 0, 3)
    then
      return false;
    end if;
  end if;
  if coalesce(jsonb_typeof(start), 'null') <> 'null' then
    if jsonb_typeof(start) <> 'object'
      or not public.ur_one_of(start -> 'decidedBy', array['random', 'standing'])
      or not public.ur_bool(start -> 'iStarted')
    then
      return false;
    end if;
  end if;
  return true;
end;
$$;

create function public.ur_tournament_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := public.user_records_limits();
  l constant jsonb := lim -> 'tournament';
  dk jsonb := d -> 'deck';
  lst jsonb := d -> 'list';
begin
  if not public.ur_opt_text(d -> 'name', (l ->> 'name')::integer) then return 'name'; end if;
  if d ? 'date' and not coalesce(
    jsonb_typeof(d -> 'date') = 'string' and (d ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$', false
  ) then
    return 'date';
  end if;
  if not public.ur_opt_text(d -> 'location', (l ->> 'location')::integer) then return 'location'; end if;
  if not public.ur_opt_text(d -> 'format', (lim ->> 'format')::integer) then return 'format'; end if;
  if not public.ur_opt_text(d -> 'placement', (l ->> 'placement')::integer) then return 'placement'; end if;
  if not public.ur_opt_text(d -> 'notes', (l ->> 'notes')::integer) then return 'notes'; end if;
  if coalesce(jsonb_typeof(d -> 'playerCount'), 'null') <> 'null'
    and not public.ur_int(d -> 'playerCount', 0, (l ->> 'playerCount')::numeric)
  then
    return 'playerCount';
  end if;
  if d ? 'finished' and not public.ur_bool(d -> 'finished') then return 'finished'; end if;
  if coalesce(jsonb_typeof(dk), 'null') <> 'null' then
    if jsonb_typeof(dk) <> 'object'
      or not public.ur_text_or_null(dk -> 'deckId', (l ->> 'refId')::integer)
      or not public.ur_opt_text(dk -> 'name', (l ->> 'deckName')::integer)
      or not public.ur_text_or_null(dk -> 'champion', (l ->> 'championName')::integer)
    then
      return 'deck';
    end if;
  end if;
  if coalesce(jsonb_typeof(lst), 'null') <> 'null' then
    if jsonb_typeof(lst) <> 'object' then return 'list'; end if;
    if lst ->> 'kind' = 'decklist' then
      if not public.ur_text(lst -> 'code', (l ->> 'code')::integer)
        or not public.ur_text_or_null(lst -> 'sourceDeckId', (l ->> 'refId')::integer)
        or not public.ur_timestamp(lst -> 'savedAt')
      then
        return 'list';
      end if;
    elsif lst ->> 'kind' = 'photo' then
      if not coalesce(
          jsonb_typeof(lst -> 'photoId') = 'string' and (lst ->> 'photoId') ~ '^[A-Za-z0-9_-]{1,64}$',
          false
        )
        or not public.ur_one_of(lst -> 'mime', array['image/webp', 'image/jpeg'])
        or not public.ur_int(lst -> 'width', 1, (l ->> 'photoSide')::numeric)
        or not public.ur_int(lst -> 'height', 1, (l ->> 'photoSide')::numeric)
        or not public.ur_int(lst -> 'bytes', 1, (l ->> 'photoBytes')::numeric)
        or not public.ur_timestamp(lst -> 'savedAt')
      then
        return 'list';
      end if;
    else
      return 'list';
    end if;
  end if;
  if d ? 'rounds' then
    if not public.ur_array(d -> 'rounds', (l ->> 'rounds')::integer) then
      return 'rounds: not a list or too many';
    end if;
    if exists (
      select 1 from jsonb_array_elements(d -> 'rounds') r where not public.ur_round_ok(r)
    ) then
      return 'rounds: invalid round';
    end if;
  end if;
  return null;
end;
$$;

-- O problema de um registro (null = válido). Usada pelo gatilho e pelo diagnóstico.
-- As mensagens nunca repetem o conteúdo gravado.
create function public.user_records_problem(p_kind text, p_id text, p_data jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := public.user_records_limits();
  d jsonb := p_data;
  version numeric;
  problem text;
begin
  if d is null or jsonb_typeof(d) <> 'object' then
    return 'content: expected an object';
  end if;
  if octet_length(d::text) > (lim ->> 'recordBytes')::bigint then
    return 'content: too large';
  end if;
  if not public.ur_text(d -> 'id', (lim ->> 'idLength')::integer, 1) or d ->> 'id' <> p_id then
    return 'id: does not match the record';
  end if;
  if not public.ur_int(d -> 'schemaVersion', 1, 2147483647) then
    return 'schemaVersion: missing or invalid';
  end if;
  if not (lim -> 'schemaVersions') ? p_kind then
    return 'kind: unknown';
  end if;
  version := (d ->> 'schemaVersion')::numeric;
  -- Campo desconhecido só passa num registro de versão mais nova que a que o banco conhece
  -- (um app mais novo que esta migração não fica bloqueado; os campos conhecidos seguem
  -- validados).
  if version <= (lim #>> array['schemaVersions', p_kind])::numeric and exists (
    select 1 from jsonb_object_keys(d) key where not (lim #> array['keys', p_kind]) ? key
  ) then
    return 'unknown field';
  end if;
  if d ? 'revision' and not public.ur_int(d -> 'revision', 0, 9007199254740991) then
    return 'revision';
  end if;
  if d ? 'createdAt' and not public.ur_timestamp(d -> 'createdAt') then return 'createdAt'; end if;
  if d ? 'updatedAt' and not public.ur_timestamp(d -> 'updatedAt') then return 'updatedAt'; end if;
  problem := case p_kind
    when 'deck' then public.ur_deck_problem(d)
    when 'wantlist' then public.ur_wantlist_problem(d)
    when 'tierlist' then public.ur_tierlist_problem(d)
    when 'tournament' then public.ur_tournament_problem(d)
  end;
  return case when problem is null then null else p_kind || '.' || problem end;
end;
$$;

-- [validação: fim]

-- ---------------------------------------------------------------------------
-- 3. Gatilho de validação de user_records
--    Gatilhos BEFORE rodam em ordem alfabética: quota → rate_limit → stamp → storage →
--    validate. Depois de `stamp`, `id` e `kind` já são os da linha (num UPDATE, o
--    cliente não troca os dois).
-- ---------------------------------------------------------------------------

create function public.user_records_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  problem text;
begin
  if new.deleted then
    -- Marca de exclusão: sem conteúdo (é assim que o app grava).
    if new.data is not null then
      raise exception 'Invalid record: a deleted record has no content'
        using errcode = 'P0001', hint = 'invalid_record';
    end if;
    return new;
  end if;
  problem := public.user_records_problem(new.kind, new.id, new.data);
  if problem is not null then
    raise exception 'Invalid record: %', problem
      using errcode = 'P0001', hint = 'invalid_record';
  end if;
  return new;
end;
$$;

create trigger user_records_validate
before insert or update on public.user_records
for each row execute function public.user_records_validate();

-- ---------------------------------------------------------------------------
-- 4. Cota de bytes por conta (contador, sem somar tudo a cada gravação)
-- ---------------------------------------------------------------------------

create table public.user_storage (
  user_id uuid primary key references auth.users (id) on delete cascade,
  bytes bigint not null default 0
);

comment on table public.user_storage is
  'Bytes de user_records por conta (cota de 20 MB do Archivist). Mantido por gatilho.';

-- Sem políticas: nenhum cliente lê ou altera; só os gatilhos (security definer).
alter table public.user_storage enable row level security;
revoke all on public.user_storage from anon, authenticated;

-- Ponto de partida: o que já existe (pode passar da cota; só as gravações que crescem
-- uma conta acima da cota são recusadas).
insert into public.user_storage (user_id, bytes)
select user_id, sum(octet_length(data::text))
from public.user_records
where data is not null
group by user_id;

create function public.user_records_storage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_bytes constant bigint := (public.user_records_limits() ->> 'accountBytes')::bigint;
  before_bytes bigint := 0;
  after_bytes bigint := 0;
  total bigint;
begin
  if tg_op = 'DELETE' then
    if old.data is not null then
      update public.user_storage
      set bytes = greatest(0, bytes - octet_length(old.data::text))
      where user_id = old.user_id;
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.data is not null then
    before_bytes := octet_length(old.data::text);
  end if;
  if new.data is not null then
    after_bytes := octet_length(new.data::text);
  end if;
  if after_bytes = before_bytes then
    return new;
  end if;
  -- A linha do contador trava a conta até o fim da transação: sem corrida.
  insert into public.user_storage as s (user_id, bytes)
  values (new.user_id, greatest(0, after_bytes - before_bytes))
  on conflict (user_id) do update set bytes = greatest(0, s.bytes + (after_bytes - before_bytes))
  returning s.bytes into total;
  if after_bytes > before_bytes and total > max_bytes then
    raise exception 'Storage limit reached for this account'
      using errcode = 'P0001', hint = 'storage_quota';
  end if;
  return new;
end;
$$;

create trigger user_records_storage
before insert or update on public.user_records
for each row execute function public.user_records_storage();

create trigger user_records_storage_delete
after delete on public.user_records
for each row execute function public.user_records_storage();

-- ---------------------------------------------------------------------------
-- 5. Cotas de contagem sem corrida (F9) e com motivo próprio
-- ---------------------------------------------------------------------------

create or replace function public.user_records_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serializa as criações da mesma conta: duas ao mesmo tempo não passam juntas do limite.
  perform pg_advisory_xact_lock(hashtextextended('user_records:' || new.user_id::text, 0));
  if (select count(*) from public.user_records where user_id = new.user_id) >= 2000 then
    raise exception 'Record limit reached for this account'
      using errcode = 'P0001', hint = 'record_limit';
  end if;
  return new;
end;
$$;

create or replace function public.shared_links_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('shared_links:' || new.user_id::text, 0));
  if (select count(*) from public.shared_links where user_id = new.user_id) >= 200 then
    raise exception 'Shared link limit reached for this account'
      using errcode = 'P0001', hint = 'link_limit';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. shared_links: código e caminho da imagem (F6, F7). `not valid`: não confere as
--    linhas que já existem (ver o diagnóstico), só as gravações daqui em diante.
-- ---------------------------------------------------------------------------

alter table public.shared_links
  add constraint shared_links_code_format check (code ~ '^GADB1;') not valid;

-- O app cria a linha sem imagem e grava o caminho depois do envio (shared-links.ts).
alter table public.shared_links
  add constraint shared_links_image_path_own
  check (image_path is null or image_path = user_id::text || '/' || id || '.jpg') not valid;

-- ---------------------------------------------------------------------------
-- 7. Bucket share-previews: só a imagem de um link da própria conta (F8)
-- ---------------------------------------------------------------------------

-- `p_new`: envio de arquivo novo (conta na cota); `false` = substituição.
create function public.share_preview_upload_allowed(p_name text, p_new boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  max_files constant integer := 200;
  max_writes constant integer := 300;
  uid uuid := auth.uid();
  link_id text;
  existing integer;
  counter public.user_write_rate;
begin
  if uid is null then
    return false;
  end if;
  -- `<conta>/<id do link>.jpg`, e o link precisa existir e ser da conta.
  link_id := substring(p_name from ('^' || uid::text || '/([0-9A-Za-z]{10})\.jpg$'));
  if link_id is null or not exists (
    select 1 from public.shared_links l where l.user_id = uid and l.id = link_id
  ) then
    return false;
  end if;

  if p_new then
    perform pg_advisory_xact_lock(hashtextextended('share-previews:' || uid::text, 0));
    select count(*) into existing
    from storage.objects o
    where o.bucket_id = 'share-previews'
      and (storage.foldername(o.name))[1] = uid::text;
    if existing >= max_files then
      return false;
    end if;
  end if;

  -- Mesma janela de 1 minuto dos registros (20261118000200_write_rate_limit.sql).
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

revoke all on function public.share_preview_upload_allowed(text, boolean) from public, anon;
grant execute on function public.share_preview_upload_allowed(text, boolean) to authenticated;

drop policy "share-previews: upload own" on storage.objects;
create policy "share-previews: upload own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'share-previews'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and public.share_preview_upload_allowed(name, true)
  );

drop policy "share-previews: replace own" on storage.objects;
create policy "share-previews: replace own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'share-previews'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'share-previews'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and public.share_preview_upload_allowed(name, false)
  );

-- ---------------------------------------------------------------------------
-- 8. Nenhuma das funções internas é chamável pela API
-- ---------------------------------------------------------------------------

revoke all on function public.user_records_limits() from public, anon, authenticated;
revoke all on function public.ur_text(jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.ur_opt_text(jsonb, integer) from public, anon, authenticated;
revoke all on function public.ur_text_or_null(jsonb, integer) from public, anon, authenticated;
revoke all on function public.ur_int(jsonb, numeric, numeric) from public, anon, authenticated;
revoke all on function public.ur_bool(jsonb) from public, anon, authenticated;
revoke all on function public.ur_one_of(jsonb, text[]) from public, anon, authenticated;
revoke all on function public.ur_array(jsonb, integer) from public, anon, authenticated;
revoke all on function public.ur_card_id(jsonb) from public, anon, authenticated;
revoke all on function public.ur_card_id_or_null(jsonb) from public, anon, authenticated;
revoke all on function public.ur_timestamp(jsonb) from public, anon, authenticated;
revoke all on function public.ur_zones_problem(jsonb) from public, anon, authenticated;
revoke all on function public.ur_deck_problem(jsonb) from public, anon, authenticated;
revoke all on function public.ur_wantlist_problem(jsonb) from public, anon, authenticated;
revoke all on function public.ur_tier_item_ok(jsonb) from public, anon, authenticated;
revoke all on function public.ur_tierlist_problem(jsonb) from public, anon, authenticated;
revoke all on function public.ur_round_ok(jsonb) from public, anon, authenticated;
revoke all on function public.ur_tournament_problem(jsonb) from public, anon, authenticated;
revoke all on function public.user_records_problem(text, text, jsonb) from public, anon, authenticated;
