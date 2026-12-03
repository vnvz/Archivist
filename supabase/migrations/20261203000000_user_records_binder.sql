-- Archivist: binders (coleção pessoal) sincronizados por conta (spec 12; docs/ACCOUNTS.md §11).
--
-- ORDEM DE PUBLICAÇÃO: aplique esta migração ANTES do deploy da versão do app que traz os
-- binders (0.15.0). Sem ela, o banco recusa o envio de um binder (`kind` desconhecido) e cada
-- rodada de sincronização termina com erro para quem tiver um binder (nada se perde no
-- navegador). Versões anteriores do app filtram os cabeçalhos da nuvem pelo tipo (`syncAll`
-- em packages/core/src/sync/sync.ts) e ignoram as linhas 'binder', sem baixar nem apagar.
--
-- 1. `user_records.kind` passa a aceitar 'binder'.
-- 2. `user_records_limits()` (create or replace) ganha o objeto `binder`, as chaves de
--    primeiro nível e a versão do esquema: cópia de `RECORD_LIMITS`/`RECORD_KEYS`
--    (packages/core/src/domain/limits.ts). Um teste (apps/web/test/record-limits.test.ts)
--    compara este JSON com o app; não edite um sem o outro.
-- 3. `ur_binder_problem(d)`: entradas com `cardId` e `editionId` no formato oficial,
--    acabamento em ('normal', 'foil', 'curio-foil'), condição em ('NM', 'LP', 'MP', 'HP',
--    'DMG'), quantidade de 1 a 999, até 4.000 entradas, textos dentro dos tetos.
-- 4. `user_records_problem(...)` (create or replace) despacha 'binder' para a função nova.
--
-- A cota de 20 MB por conta e o limite de 2000 registros não filtram por tipo: os binders
-- entram nas mesmas somas. Nada existente é alterado. Depois de aplicar, rode os casos de
-- supabase/checks/20261203_user_records_binder_tests.sql.

alter table public.user_records drop constraint user_records_kind_check;
alter table public.user_records
  add constraint user_records_kind_check
  check (kind in ('deck', 'wantlist', 'tierlist', 'tournament', 'binder'));

comment on table public.user_records is
  'Decks, wantlists, tierlists, torneios e binders de cada conta (Archivist). Ver docs/ACCOUNTS.md.';

-- ---------------------------------------------------------------------------
-- 1. Tetos (fonte única no app: RECORD_LIMITS; não edite um sem o outro)
-- ---------------------------------------------------------------------------

create or replace function public.user_records_limits()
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
  "binder": {
    "name": 200,
    "notes": 10000,
    "entries": 4000,
    "note": 120,
    "quantity": 999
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
    ],
    "binder": [
      "schemaVersion",
      "id",
      "name",
      "entries",
      "notes",
      "createdAt",
      "updatedAt",
      "revision"
    ]
  },
  "schemaVersions": {
    "deck": 5,
    "wantlist": 1,
    "tierlist": 1,
    "tournament": 2,
    "binder": 1
  }
}
$limits$::jsonb
$$;

-- ---------------------------------------------------------------------------
-- 2. Binder (null = válido; senão, o problema)
-- ---------------------------------------------------------------------------

create function public.ur_binder_problem(d jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  lim constant jsonb := public.user_records_limits();
  l constant jsonb := lim -> 'binder';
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
        or not public.ur_card_id(e -> 'editionId')
        or not public.ur_one_of(e -> 'finish', array['normal', 'foil', 'curio-foil'])
        or not public.ur_one_of(e -> 'condition', array['NM', 'LP', 'MP', 'HP', 'DMG'])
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

-- ---------------------------------------------------------------------------
-- 3. Despacho por tipo (mesmo corpo de 20261129000000, mais 'binder')
-- ---------------------------------------------------------------------------

-- O problema de um registro (null = válido). Usada pelo gatilho e pelo diagnóstico.
-- As mensagens nunca repetem o conteúdo gravado.
create or replace function public.user_records_problem(p_kind text, p_id text, p_data jsonb)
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
    when 'binder' then public.ur_binder_problem(d)
  end;
  return case when problem is null then null else p_kind || '.' || problem end;
end;
$$;

revoke all on function public.ur_binder_problem(jsonb) from public, anon, authenticated;
revoke all on function public.user_records_limits() from public, anon, authenticated;
revoke all on function public.user_records_problem(text, text, jsonb) from public, anon, authenticated;
