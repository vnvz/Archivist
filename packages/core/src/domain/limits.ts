import {
  BINDER_ENTRIES_MAX,
  BINDER_NAME_MAX_LENGTH,
  BINDER_NOTES_MAX_LENGTH,
  BINDER_NOTE_MAX_LENGTH,
  BINDER_QUANTITY_MAX,
} from './binder';
import {
  DECK_NAME_MAX_LENGTH,
  DECK_NOTES_MAX_LENGTH,
  DECK_QUANTITY_MAX,
  DECK_ZONE_ENTRIES_MAX,
} from './deck-ops';
import {
  FOLDER_MAX_LENGTH,
  MAX_TAGS,
  MAX_VERSIONS,
  TAG_MAX_LENGTH,
  VERSION_LABEL_MAX_LENGTH,
} from './deck-organize';
import {
  TIERLIST_DESCRIPTION_MAX_LENGTH,
  TIERLIST_NAME_MAX_LENGTH,
  TIER_LABEL_MAX_LENGTH,
  TIERS_MAX,
} from './tierlist';
import { TOURNAMENT_LIMITS, TOURNAMENT_PHOTO_LIMITS } from './tournament';
import {
  WANTLIST_NAME_MAX_LENGTH,
  WANTLIST_NOTES_MAX_LENGTH,
  WANT_NOTE_MAX_LENGTH,
  WANT_QUANTITY_MAX,
} from './wantlist';

/**
 * Tetos de sanidade dos registros do usuário (spec 10, "validação no servidor"). Não são
 * regras de jogo: o limite de cópias de um formato continua no `validateDeck`.
 *
 * Fonte única: os leitores (`parseStoredDeck` e equivalentes) recusam o que passa daqui
 * (o registro vira "ilegível", preservado), a interface não deixa chegar perto, e o banco
 * repete os mesmos números em `user_records_limits()` (última definição:
 * `supabase/migrations/20261203000000_user_records_binder.sql`; um teste,
 * `apps/web/test/record-limits.test.ts`, confere).
 *
 * Os tetos de texto ficam um pouco acima do que a interface aceita (margem para registros
 * antigos e para o banco nunca recusar o que o app gravou).
 */
export const RECORD_LIMITS = {
  /** JSON de um registro, em bytes (`octet_length(data::text)` no banco). */
  recordBytes: 1_000_000,
  /** Soma dos registros não excluídos de uma conta, em bytes (decisão do usuário, 2026-11-29). */
  accountBytes: 20 * 1024 * 1024,
  /** Id de um registro (já é o `check` da tabela). */
  idLength: 100,
  /** Datas ISO (`createdAt`, `updatedAt`, `savedAt`). */
  timestamp: 40,
  /** Nome da carta guardado com a entrada. */
  nameSnapshot: 200,
  /** Identificador de formato (`STANDARD`, `PANTHEON`...). */
  format: 50,
  deck: {
    name: DECK_NAME_MAX_LENGTH * 2,
    notes: DECK_NOTES_MAX_LENGTH,
    folder: FOLDER_MAX_LENGTH * 2,
    tags: MAX_TAGS,
    tagLength: TAG_MAX_LENGTH * 2,
    versions: MAX_VERSIONS,
    versionLabel: VERSION_LABEL_MAX_LENGTH * 2,
    /** Cartas diferentes por zona (o Maybeboard é o que mais cresce). */
    zoneEntries: DECK_ZONE_ENTRIES_MAX,
    /** Cópias de uma carta numa zona. */
    quantity: DECK_QUANTITY_MAX,
  },
  wantlist: {
    name: WANTLIST_NAME_MAX_LENGTH * 2,
    notes: WANTLIST_NOTES_MAX_LENGTH,
    /** Pares carta/edição; o catálogo tem ~7.500 (2026-11-29). */
    entries: 10_000,
    note: WANT_NOTE_MAX_LENGTH * 2,
    quantity: WANT_QUANTITY_MAX,
  },
  tierlist: {
    name: TIERLIST_NAME_MAX_LENGTH * 2,
    description: TIERLIST_DESCRIPTION_MAX_LENGTH * 2,
    tiers: TIERS_MAX,
    tierLabel: TIER_LABEL_MAX_LENGTH * 2,
    tierId: 40,
    /** Cartas na tierlist inteira (o catálogo tem ~2.500 cartas, 2026-11-29). */
    items: 5_000,
  },
  tournament: {
    ...TOURNAMENT_LIMITS,
    /** Código GADB1 da lista usada (mesmo teto do link curto). */
    code: 20_000,
    /** Ids de deck e de rodada. */
    refId: 100,
    /** Foto da lista: lado em pixels (o app reduz a 2000) e bytes (limite do bucket). */
    photoSide: 10_000,
    photoBytes: TOURNAMENT_PHOTO_LIMITS.bucketBytes,
  },
  binder: {
    name: BINDER_NAME_MAX_LENGTH * 2,
    notes: BINDER_NOTES_MAX_LENGTH,
    /** Combinações carta/edição/acabamento/condição (medido para caber em `recordBytes`). */
    entries: BINDER_ENTRIES_MAX,
    note: BINDER_NOTE_MAX_LENGTH * 2,
    quantity: BINDER_QUANTITY_MAX,
  },
} as const;

/** Identificador oficial de carta e de edição (10 caracteres base62, como na API). */
export const CARD_ID_PATTERN = /^[0-9A-Za-z]{10}$/;

/** Chaves de primeiro nível conhecidas de cada tipo (o banco recusa as outras). */
export const RECORD_KEYS = {
  deck: [
    'schemaVersion',
    'id',
    'name',
    'format',
    'zones',
    'notes',
    'favorite',
    'folder',
    'tags',
    'versions',
    'createdAt',
    'updatedAt',
    'revision',
  ],
  wantlist: [
    'schemaVersion',
    'id',
    'name',
    'entries',
    'notes',
    'createdAt',
    'updatedAt',
    'revision',
  ],
  tierlist: [
    'schemaVersion',
    'id',
    'name',
    'description',
    'subject',
    'tiers',
    'placements',
    'unranked',
    'createdAt',
    'updatedAt',
    'revision',
  ],
  tournament: [
    'schemaVersion',
    'id',
    'name',
    'date',
    'location',
    'format',
    'deck',
    'list',
    'placement',
    'playerCount',
    'notes',
    'rounds',
    'finished',
    'createdAt',
    'updatedAt',
    'revision',
  ],
  binder: ['schemaVersion', 'id', 'name', 'entries', 'notes', 'createdAt', 'updatedAt', 'revision'],
} as const;
