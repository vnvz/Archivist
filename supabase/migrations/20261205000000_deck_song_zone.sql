-- Archivist: zona Song Deck nos decks (esquema do deck 6, versão 1.0.0 do app).
--
-- ORDEM DE PUBLICAÇÃO: aplique esta migração ANTES do deploy da versão do app que traz o
-- Song Deck. Todo deck salvo por essa versão tem a zona `song` (vazia ou não); sem esta
-- migração o banco recusa o envio ("deck.zones: unknown zone") e a sincronização de decks
-- termina com erro (nada se perde no navegador). Versões anteriores do app continuam
-- aceitas: os decks delas não têm a zona `song` e o esquema 5 segue válido.
--
-- Única mudança: `user_records_limits()` (create or replace) ganha "song" em `zones` e
-- `schemaVersions.deck` passa de 5 para 6. É a cópia de RECORD_LIMITS e ZONE_IDS do app
-- (packages/core/src/domain/limits.ts e zones.ts); um teste (apps/web/test/record-limits.test.ts)
-- compara este JSON com o app. As funções de validação não mudam: `ur_zones_problem` já lê
-- a lista de zonas deste JSON. Depois de aplicar, rode os casos de
-- supabase/checks/20261205_deck_song_zone_tests.sql.

-- ---------------------------------------------------------------------------
-- Tetos (fonte única no app: RECORD_LIMITS; não edite um sem o outro)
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
    "song",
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
    "deck": 6,
    "wantlist": 1,
    "tierlist": 1,
    "tournament": 2,
    "binder": 1
  }
}
$limits$::jsonb
$$;

revoke all on function public.user_records_limits() from public, anon, authenticated;
