-- Archivist: diagnóstico da validação no servidor (spec 10 §5.4). SOMENTE LEITURA.
--
-- Rode no SQL Editor do Supabase ANTES de aplicar
-- supabase/migrations/20261129000000_server_side_validation.sql. Mostra quantos registros,
-- contas, links e imagens que JÁ EXISTEM ficariam fora das regras novas (as regras só
-- valem para gravações futuras; nada é recusado nem apagado retroativamente).
--
-- Não altera nada: as funções abaixo são cópias TEMPORÁRIAS (schema pg_temp, somem ao fim
-- da sessão) das funções de validação da migração; o resultado é uma única tabela.
-- As mensagens são genéricas (nunca o conteúdo gravado). Um teste
-- (apps/web/test/record-limits.test.ts) garante que este bloco é igual ao da migração.

-- [validação: início] (copiado pelo diagnóstico; ver apps/web/test/record-limits.test.ts)
-- ---------------------------------------------------------------------------
-- 1. Tetos (fonte única no app: RECORD_LIMITS; não edite um sem o outro)
-- ---------------------------------------------------------------------------

create function pg_temp.user_records_limits()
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
create function pg_temp.ur_text(v jsonb, max_len integer, min_len integer default 0)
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
create function pg_temp.ur_opt_text(v jsonb, max_len integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or pg_temp.ur_text(v, max_len);
$$;

-- Ausente, null ou texto.
create function pg_temp.ur_text_or_null(v jsonb, max_len integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or jsonb_typeof(v) = 'null' or pg_temp.ur_text(v, max_len);
$$;

-- Número inteiro entre lo e hi (1.5, 1e15 acima do teto, texto: false).
create function pg_temp.ur_int(v jsonb, lo numeric, hi numeric)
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

create function pg_temp.ur_bool(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(v) = 'boolean', false);
$$;

-- Texto dentro de uma lista fechada.
create function pg_temp.ur_one_of(v jsonb, allowed text[])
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
create function pg_temp.ur_array(v jsonb, max_len integer)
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
create function pg_temp.ur_card_id(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(v) = 'string' then
      (v #>> '{}') ~ (pg_temp.user_records_limits() ->> 'cardIdPattern')
    else false
  end;
$$;

-- Ausente, null ou id oficial.
create function pg_temp.ur_card_id_or_null(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or jsonb_typeof(v) = 'null' or pg_temp.ur_card_id(v);
$$;

-- Data ISO como o app grava (createdAt, updatedAt, savedAt).
create function pg_temp.ur_timestamp(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select pg_temp.ur_text(v, (pg_temp.user_records_limits() ->> 'timestamp')::integer);
$$;

-- Zonas de um deck (ou de uma versão salva). null = válidas; senão, o problema.
create function pg_temp.ur_zones_problem(z jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := pg_temp.user_records_limits();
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
    if not pg_temp.ur_array(entries, (lim #>> '{deck,zoneEntries}')::integer) then
      return 'zones: not a list or too many cards';
    end if;
    for e in select value from jsonb_array_elements(entries) loop
      if jsonb_typeof(e) <> 'object'
        or not pg_temp.ur_card_id(e -> 'cardId')
        or not pg_temp.ur_int(e -> 'quantity', 1, (lim #>> '{deck,quantity}')::numeric)
        or not pg_temp.ur_text(e -> 'nameSnapshot', (lim ->> 'nameSnapshot')::integer)
        or not pg_temp.ur_card_id_or_null(e -> 'editionId')
      then
        return 'zones: invalid card entry';
      end if;
    end loop;
  end loop;
  return null;
end;
$$;

create function pg_temp.ur_deck_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := pg_temp.user_records_limits();
  l constant jsonb := lim -> 'deck';
  version jsonb;
  problem text;
begin
  if not pg_temp.ur_opt_text(d -> 'name', (l ->> 'name')::integer) then return 'name'; end if;
  if not pg_temp.ur_opt_text(d -> 'format', (lim ->> 'format')::integer) then return 'format'; end if;
  if not pg_temp.ur_opt_text(d -> 'notes', (l ->> 'notes')::integer) then return 'notes'; end if;
  if not pg_temp.ur_text_or_null(d -> 'folder', (l ->> 'folder')::integer) then return 'folder'; end if;
  if d ? 'favorite' and not pg_temp.ur_bool(d -> 'favorite') then return 'favorite'; end if;
  if d ? 'tags' then
    if not pg_temp.ur_array(d -> 'tags', (l ->> 'tags')::integer) then return 'tags'; end if;
    if exists (
      select 1 from jsonb_array_elements(d -> 'tags') t
      where not pg_temp.ur_text(t, (l ->> 'tagLength')::integer)
    ) then
      return 'tags';
    end if;
  end if;
  if d ? 'zones' then
    problem := pg_temp.ur_zones_problem(d -> 'zones');
    if problem is not null then return problem; end if;
  end if;
  if d ? 'versions' then
    if not pg_temp.ur_array(d -> 'versions', (l ->> 'versions')::integer) then
      return 'versions: not a list or too many';
    end if;
    for version in select value from jsonb_array_elements(d -> 'versions') loop
      if jsonb_typeof(version) <> 'object'
        or not pg_temp.ur_text(version -> 'id', (lim ->> 'idLength')::integer)
        or not pg_temp.ur_text(version -> 'label', (l ->> 'versionLabel')::integer)
        or not pg_temp.ur_timestamp(version -> 'createdAt')
        or not pg_temp.ur_text(version -> 'format', (lim ->> 'format')::integer)
      then
        return 'versions: invalid version';
      end if;
      problem := pg_temp.ur_zones_problem(version -> 'zones');
      if problem is not null then return 'versions: ' || problem; end if;
    end loop;
  end if;
  return null;
end;
$$;

create function pg_temp.ur_wantlist_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := pg_temp.user_records_limits();
  l constant jsonb := lim -> 'wantlist';
  e jsonb;
begin
  if not pg_temp.ur_opt_text(d -> 'name', (l ->> 'name')::integer) then return 'name'; end if;
  if not pg_temp.ur_opt_text(d -> 'notes', (l ->> 'notes')::integer) then return 'notes'; end if;
  if d ? 'entries' then
    if not pg_temp.ur_array(d -> 'entries', (l ->> 'entries')::integer) then
      return 'entries: not a list or too many';
    end if;
    for e in select value from jsonb_array_elements(d -> 'entries') loop
      if jsonb_typeof(e) <> 'object'
        or not pg_temp.ur_card_id(e -> 'cardId')
        or not pg_temp.ur_card_id_or_null(e -> 'editionId')
        or not pg_temp.ur_int(e -> 'quantity', 1, (l ->> 'quantity')::numeric)
        or not pg_temp.ur_text(e -> 'nameSnapshot', (lim ->> 'nameSnapshot')::integer)
        or not pg_temp.ur_opt_text(e -> 'note', (l ->> 'note')::integer)
      then
        return 'entries: invalid entry';
      end if;
    end loop;
  end if;
  return null;
end;
$$;

create function pg_temp.ur_tier_item_ok(item jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(item) = 'object' then
      pg_temp.ur_card_id(item -> 'cardId')
      and pg_temp.ur_text(item -> 'nameSnapshot', (pg_temp.user_records_limits() ->> 'nameSnapshot')::integer)
      and pg_temp.ur_card_id_or_null(item -> 'editionId')
    else false
  end;
$$;

create function pg_temp.ur_tierlist_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := pg_temp.user_records_limits();
  l constant jsonb := lim -> 'tierlist';
  tier jsonb;
  lst jsonb;
  total integer := 0;
begin
  if not pg_temp.ur_opt_text(d -> 'name', (l ->> 'name')::integer) then return 'name'; end if;
  if not pg_temp.ur_opt_text(d -> 'description', (l ->> 'description')::integer) then
    return 'description';
  end if;
  if d ? 'subject' then
    if jsonb_typeof(d -> 'subject') <> 'object'
      or not pg_temp.ur_one_of(d #> '{subject,kind}', array['champions', 'cards'])
      or coalesce(jsonb_typeof(d #> '{subject,filter}'), 'null') not in ('null', 'object')
    then
      return 'subject';
    end if;
  end if;
  if d ? 'tiers' then
    if not pg_temp.ur_array(d -> 'tiers', (l ->> 'tiers')::integer) then
      return 'tiers: expected 1 to 10';
    end if;
    if jsonb_array_length(d -> 'tiers') < 1 then
      return 'tiers: expected 1 to 10';
    end if;
    for tier in select value from jsonb_array_elements(d -> 'tiers') loop
      if jsonb_typeof(tier) <> 'object'
        or not pg_temp.ur_text(tier -> 'id', (l ->> 'tierId')::integer, 1)
        or tier ->> 'id' = 'unranked'
        or not pg_temp.ur_text(tier -> 'label', (l ->> 'tierLabel')::integer)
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
    where not pg_temp.ur_tier_item_ok(item)
  ) then
    return 'invalid card';
  end if;
  return null;
end;
$$;

create function pg_temp.ur_round_ok(r jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  l constant jsonb := pg_temp.user_records_limits() -> 'tournament';
  champion jsonb := r -> 'opponentChampion';
  games jsonb := r -> 'games';
  start jsonb := r -> 'firstGameStart';
begin
  if jsonb_typeof(r) <> 'object'
    or not pg_temp.ur_text(r -> 'id', (l ->> 'refId')::integer, 1)
    or not pg_temp.ur_opt_text(r -> 'label', (l ->> 'roundLabel')::integer)
    or not pg_temp.ur_one_of(r -> 'stage', array['swiss', 'playoff'])
    or not pg_temp.ur_opt_text(r -> 'opponentName', (l ->> 'opponentName')::integer)
    or not pg_temp.ur_opt_text(r -> 'opponentDeckName', (l ->> 'opponentDeckName')::integer)
    or not pg_temp.ur_one_of(r -> 'matchType', array['bo1', 'bo3'])
    or not pg_temp.ur_one_of(r -> 'result', array['win', 'loss', 'draw', 'bye', 'noShow'])
    or not pg_temp.ur_opt_text(r -> 'comment', (l ->> 'comment')::integer)
  then
    return false;
  end if;
  if coalesce(jsonb_typeof(champion), 'null') <> 'null' then
    if jsonb_typeof(champion) <> 'object'
      or not pg_temp.ur_card_id_or_null(champion -> 'cardId')
      or not pg_temp.ur_text(champion -> 'name', (l ->> 'championName')::integer, 1)
    then
      return false;
    end if;
  end if;
  if coalesce(jsonb_typeof(games), 'null') <> 'null' then
    if jsonb_typeof(games) <> 'object'
      or not pg_temp.ur_int(games -> 'wins', 0, 3)
      or not pg_temp.ur_int(games -> 'losses', 0, 3)
      or not pg_temp.ur_int(games -> 'draws', 0, 3)
    then
      return false;
    end if;
  end if;
  if coalesce(jsonb_typeof(start), 'null') <> 'null' then
    if jsonb_typeof(start) <> 'object'
      or not pg_temp.ur_one_of(start -> 'decidedBy', array['random', 'standing'])
      or not pg_temp.ur_bool(start -> 'iStarted')
    then
      return false;
    end if;
  end if;
  return true;
end;
$$;

create function pg_temp.ur_tournament_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := pg_temp.user_records_limits();
  l constant jsonb := lim -> 'tournament';
  dk jsonb := d -> 'deck';
  lst jsonb := d -> 'list';
begin
  if not pg_temp.ur_opt_text(d -> 'name', (l ->> 'name')::integer) then return 'name'; end if;
  if d ? 'date' and not coalesce(
    jsonb_typeof(d -> 'date') = 'string' and (d ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$', false
  ) then
    return 'date';
  end if;
  if not pg_temp.ur_opt_text(d -> 'location', (l ->> 'location')::integer) then return 'location'; end if;
  if not pg_temp.ur_opt_text(d -> 'format', (lim ->> 'format')::integer) then return 'format'; end if;
  if not pg_temp.ur_opt_text(d -> 'placement', (l ->> 'placement')::integer) then return 'placement'; end if;
  if not pg_temp.ur_opt_text(d -> 'notes', (l ->> 'notes')::integer) then return 'notes'; end if;
  if coalesce(jsonb_typeof(d -> 'playerCount'), 'null') <> 'null'
    and not pg_temp.ur_int(d -> 'playerCount', 0, (l ->> 'playerCount')::numeric)
  then
    return 'playerCount';
  end if;
  if d ? 'finished' and not pg_temp.ur_bool(d -> 'finished') then return 'finished'; end if;
  if coalesce(jsonb_typeof(dk), 'null') <> 'null' then
    if jsonb_typeof(dk) <> 'object'
      or not pg_temp.ur_text_or_null(dk -> 'deckId', (l ->> 'refId')::integer)
      or not pg_temp.ur_opt_text(dk -> 'name', (l ->> 'deckName')::integer)
      or not pg_temp.ur_text_or_null(dk -> 'champion', (l ->> 'championName')::integer)
    then
      return 'deck';
    end if;
  end if;
  if coalesce(jsonb_typeof(lst), 'null') <> 'null' then
    if jsonb_typeof(lst) <> 'object' then return 'list'; end if;
    if lst ->> 'kind' = 'decklist' then
      if not pg_temp.ur_text(lst -> 'code', (l ->> 'code')::integer)
        or not pg_temp.ur_text_or_null(lst -> 'sourceDeckId', (l ->> 'refId')::integer)
        or not pg_temp.ur_timestamp(lst -> 'savedAt')
      then
        return 'list';
      end if;
    elsif lst ->> 'kind' = 'photo' then
      if not coalesce(
          jsonb_typeof(lst -> 'photoId') = 'string' and (lst ->> 'photoId') ~ '^[A-Za-z0-9_-]{1,64}$',
          false
        )
        or not pg_temp.ur_one_of(lst -> 'mime', array['image/webp', 'image/jpeg'])
        or not pg_temp.ur_int(lst -> 'width', 1, (l ->> 'photoSide')::numeric)
        or not pg_temp.ur_int(lst -> 'height', 1, (l ->> 'photoSide')::numeric)
        or not pg_temp.ur_int(lst -> 'bytes', 1, (l ->> 'photoBytes')::numeric)
        or not pg_temp.ur_timestamp(lst -> 'savedAt')
      then
        return 'list';
      end if;
    else
      return 'list';
    end if;
  end if;
  if d ? 'rounds' then
    if not pg_temp.ur_array(d -> 'rounds', (l ->> 'rounds')::integer) then
      return 'rounds: not a list or too many';
    end if;
    if exists (
      select 1 from jsonb_array_elements(d -> 'rounds') r where not pg_temp.ur_round_ok(r)
    ) then
      return 'rounds: invalid round';
    end if;
  end if;
  return null;
end;
$$;

-- O problema de um registro (null = válido). Usada pelo gatilho e pelo diagnóstico.
-- As mensagens nunca repetem o conteúdo gravado.
create function pg_temp.user_records_problem(p_kind text, p_id text, p_data jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := pg_temp.user_records_limits();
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
  if not pg_temp.ur_text(d -> 'id', (lim ->> 'idLength')::integer, 1) or d ->> 'id' <> p_id then
    return 'id: does not match the record';
  end if;
  if not pg_temp.ur_int(d -> 'schemaVersion', 1, 2147483647) then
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
  if d ? 'revision' and not pg_temp.ur_int(d -> 'revision', 0, 9007199254740991) then
    return 'revision';
  end if;
  if d ? 'createdAt' and not pg_temp.ur_timestamp(d -> 'createdAt') then return 'createdAt'; end if;
  if d ? 'updatedAt' and not pg_temp.ur_timestamp(d -> 'updatedAt') then return 'updatedAt'; end if;
  problem := case p_kind
    when 'deck' then pg_temp.ur_deck_problem(d)
    when 'wantlist' then pg_temp.ur_wantlist_problem(d)
    when 'tierlist' then pg_temp.ur_tierlist_problem(d)
    when 'tournament' then pg_temp.ur_tournament_problem(d)
  end;
  return case when problem is null then null else p_kind || '.' || problem end;
end;
$$;

-- [validação: fim]

-- ---------------------------------------------------------------------------
-- Resultado (uma tabela; só a última consulta aparece no SQL Editor)
-- ---------------------------------------------------------------------------

with recs as (
  select r.kind, r.user_id, pg_temp.user_records_problem(r.kind, r.id, r.data) as problem
  from public.user_records r
  where not r.deleted
),
accounts as (
  select user_id, sum(octet_length(data::text)) as bytes
  from public.user_records
  where data is not null
  group by user_id
),
previews as (
  select o.name, (storage.foldername(o.name))[1] as folder
  from storage.objects o
  where o.bucket_id = 'share-previews'
)
select 'registros avaliados (não excluídos)' as verificacao,
       count(*)::bigint as quantidade, count(distinct user_id)::bigint as contas
from recs
union all
select 'registro que seria recusado: ' || problem, count(*), count(distinct user_id)
from recs where problem is not null group by problem
union all
select 'marca de exclusão com conteúdo', count(*), count(distinct user_id)
from public.user_records where deleted and data is not null
union all
select 'conta acima da cota de 20 MB', count(*), count(*)
from accounts where bytes > (pg_temp.user_records_limits() ->> 'accountBytes')::bigint
union all
select 'maior conta, em bytes', coalesce(max(bytes), 0)::bigint, null::bigint from accounts
union all
select 'link com código que não é GADB1', count(*), count(distinct user_id)
from public.shared_links where code !~ '^GADB1;'
union all
select 'link com image_path fora de <conta>/<id>.jpg', count(*), count(distinct user_id)
from public.shared_links
where image_path is not null and image_path <> user_id::text || '/' || id || '.jpg'
union all
select 'imagem de prévia sem link que aponte para ela', count(*), count(distinct folder)
from previews p
where not exists (select 1 from public.shared_links l where l.image_path = p.name)
union all
select 'conta com mais de 200 imagens de prévia', count(*), count(*)
from (select folder from previews group by folder having count(*) > 200) x
order by 1;
