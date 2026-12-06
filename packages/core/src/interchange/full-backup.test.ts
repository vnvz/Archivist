import { describe, expect, it } from 'bun:test';
import { createBinder } from '../domain/binder';
import { createDeck } from '../domain/deck';
import { addCard } from '../domain/deck-ops';
import { createTierlist } from '../domain/tierlist';
import type { Tournament } from '../domain/tournament';
import { createTournament } from '../domain/tournament-ops';
import { addWant, createWantlist } from '../domain/wantlist';
import {
  FULL_BACKUP_FORMAT,
  countFullBackup,
  decodeFullBackup,
  encodeFullBackup,
  planFullBackupRestore,
  type ExistingIds,
  type FullBackupContents,
} from './full-backup';

const NOW = '2026-12-05T12:00:00.000Z';
// Silvie, Loved by All (id oficial, o mesmo dos casos do banco).
const SILVIE = { cardId: 'GKEpAulogu', name: 'Silvie, Loved by All' };
const PHOTO_DATA = btoa('não é uma imagem de verdade, só bytes');

function withPhoto(t: Tournament, photoId: string): Tournament {
  return {
    ...t,
    list: {
      kind: 'photo',
      photoId,
      mime: 'image/webp',
      width: 10,
      height: 10,
      bytes: 37,
      savedAt: NOW,
    },
  };
}

function sample(): FullBackupContents {
  const deck = addCard(
    createDeck({ id: 'd1', name: 'Silvie', format: 'STANDARD', now: NOW }),
    'main',
    SILVIE,
    4,
  );
  const tournament = withPhoto(
    createTournament({ id: 't1', name: 'Liga', date: '2026-11-20', format: 'STANDARD', now: NOW }),
    'p1',
  );
  return {
    records: {
      deck: [deck],
      wantlist: [addWant(createWantlist({ id: 'w1', name: 'Compras', now: NOW }), SILVIE, 2)],
      tierlist: [
        createTierlist({
          id: 'tl1',
          name: 'Champions',
          subject: { kind: 'champions', filter: null },
          now: NOW,
        }),
      ],
      tournament: [tournament],
      binder: [createBinder({ id: 'b1', name: 'Coleção', now: NOW })],
    },
    photos: [
      { photoId: 'p1', mime: 'image/webp', data: PHOTO_DATA },
      // Foto sem torneio que a cite: fica fora do arquivo.
      { photoId: 'solta', mime: 'image/jpeg', data: PHOTO_DATA },
    ],
  };
}

const NONE: ExistingIds = {
  deck: new Set(),
  wantlist: new Set(),
  tierlist: new Set(),
  tournament: new Set(),
  binder: new Set(),
};

describe('backup completo', () => {
  it('ida e volta preserva todos os registros e a foto citada', () => {
    const contents = sample();
    const result = decodeFullBackup(encodeFullBackup(contents, NOW));
    if (!result.ok) throw new Error(result.problem);
    expect(result.backup.exportedAt).toBe(NOW);
    expect(result.backup.records).toEqual(contents.records);
    expect(result.backup.photos.map((p) => p.photoId)).toEqual(['p1']);
    expect(countFullBackup(result.backup.records)).toEqual({
      deck: 1,
      wantlist: 1,
      tierlist: 1,
      tournament: 1,
      binder: 1,
    });
    expect(Object.values(result.backup.rejected).every((n) => n === 0)).toBe(true);
    expect(result.backup.rejectedPhotos).toBe(0);
  });

  it('reconhece o que não é backup', () => {
    // O backup antigo de decks é texto (um código por linha).
    expect(decodeFullBackup('GADB1;Deck;STANDARD;DGKEpAulogu4')).toEqual({
      ok: false,
      problem: 'not-json',
    });
    expect(decodeFullBackup('{"format":"outra-coisa","version":1}')).toEqual({
      ok: false,
      problem: 'not-backup',
    });
    expect(decodeFullBackup('[1,2,3]')).toEqual({ ok: false, problem: 'not-backup' });
    expect(decodeFullBackup(`{"format":"${FULL_BACKUP_FORMAT}","version":"1"}`)).toEqual({
      ok: false,
      problem: 'not-backup',
    });
    expect(decodeFullBackup(`{"format":"${FULL_BACKUP_FORMAT}","version":2}`)).toEqual({
      ok: false,
      problem: 'newer-version',
    });
  });

  it('recusa registros inválidos, de versão mais nova ou repetidos, sem descartar os outros', () => {
    const file = JSON.parse(encodeFullBackup(sample(), NOW)) as {
      records: Record<string, unknown[]>;
      photos: unknown[];
    };
    const deck = file.records['deck']![0] as Record<string, unknown>;
    file.records['deck'] = [
      deck,
      { ...deck }, // mesmo id
      { ...deck, id: 'd2', schemaVersion: 999 }, // app mais novo
      { ...deck, id: 'd3', zones: 'x' }, // corrompido
      'lixo',
    ];
    file.records['wantlist'] = 'não é lista' as unknown as unknown[];
    file.photos.push(
      { photoId: 'p2', mime: 'image/png', data: PHOTO_DATA },
      { photoId: 'p3', mime: 'image/webp', data: 'não é base64!' },
      { photoId: 'p4', mime: 'image/webp', data: 'A'.repeat(2_000_000) },
    );
    const result = decodeFullBackup(JSON.stringify(file));
    if (!result.ok) throw new Error(result.problem);
    expect(result.backup.records.deck.map((d) => d.id)).toEqual(['d1']);
    expect(result.backup.rejected.deck).toBe(4);
    expect(result.backup.records.wantlist).toEqual([]);
    expect(result.backup.records.binder).toHaveLength(1);
    expect(result.backup.photos.map((p) => p.photoId)).toEqual(['p1']);
    expect(result.backup.rejectedPhotos).toBe(3);
  });

  it('a restauração nunca sobrescreve: ids existentes ficam como estão', () => {
    const contents = sample();
    const plan = planFullBackupRestore(
      contents,
      { ...NONE, deck: new Set(['d1']), binder: new Set(['b1']) },
      new Set(),
    );
    expect(plan.add.deck).toEqual([]);
    expect(plan.existing.deck).toBe(1);
    expect(plan.add.binder).toEqual([]);
    expect(plan.existing.binder).toBe(1);
    expect(plan.add.wantlist.map((w) => w.id)).toEqual(['w1']);
    expect(plan.add.tournament.map((t) => t.id)).toEqual(['t1']);
    expect(plan.photos.map((p) => p.photoId)).toEqual(['p1']);
  });

  it('foto só entra com um torneio novo que a cite e se ainda não estiver aqui', () => {
    const contents = sample();
    expect(planFullBackupRestore(contents, NONE, new Set(['p1'])).photos).toEqual([]);
    const tournamentExists = { ...NONE, tournament: new Set(['t1']) };
    expect(planFullBackupRestore(contents, tournamentExists, new Set()).photos).toEqual([]);
  });

  it('restaurar duas vezes não muda nada na segunda', () => {
    const contents = sample();
    const first = planFullBackupRestore(contents, NONE, new Set());
    const after: ExistingIds = {
      deck: new Set(first.add.deck.map((x) => x.id)),
      wantlist: new Set(first.add.wantlist.map((x) => x.id)),
      tierlist: new Set(first.add.tierlist.map((x) => x.id)),
      tournament: new Set(first.add.tournament.map((x) => x.id)),
      binder: new Set(first.add.binder.map((x) => x.id)),
    };
    const second = planFullBackupRestore(
      contents,
      after,
      new Set(first.photos.map((p) => p.photoId)),
    );
    expect(Object.values(countFullBackup(second.add)).every((n) => n === 0)).toBe(true);
    expect(second.photos).toEqual([]);
  });
});
