import { describe, expect, it } from 'bun:test';
import {
  USAGE_MAX_EVENTS_PER_REQUEST,
  dailySeries,
  dayRange,
  deviceFromWidth,
  parseAdminDashboard,
  parseUsageBatch,
  respectsPrivacySignals,
  totalsByDim,
  type UsageRow,
} from './usage';

describe('parseUsageBatch', () => {
  it('aceita eventos conhecidos com dimensão válida', () => {
    expect(
      parseUsageBatch({
        events: [
          { event: 'page_view', dim: 'decks' },
          { event: 'feature', dim: 'export-image' },
          { event: 'ctx_version', dim: '0.14.0' },
        ],
      }),
    ).toEqual([
      { event: 'page_view', dim: 'decks' },
      { event: 'feature', dim: 'export-image' },
      { event: 'ctx_version', dim: '0.14.0' },
    ]);
  });

  it('descarta evento desconhecido, dimensão fora da lista e texto livre', () => {
    expect(
      parseUsageBatch({
        events: [
          { event: 'visitor', dim: '' }, // só o servidor cria
          { event: 'page_view', dim: 'decks/abc-123' }, // id de deck não é aceito
          { event: 'feature', dim: 'Meu deck secreto' },
          { event: 'ctx_version', dim: '0.14' },
          { event: '__proto__', dim: 'x' },
          { event: 'page_view', dim: 'catalog' },
        ],
      }),
    ).toEqual([{ event: 'page_view', dim: 'catalog' }]);
  });

  it('recusa corpo sem eventos válidos ou de forma errada', () => {
    expect(parseUsageBatch(null)).toBeNull();
    expect(parseUsageBatch('x')).toBeNull();
    expect(parseUsageBatch({ events: 'x' })).toBeNull();
    expect(parseUsageBatch({ events: [] })).toBeNull();
    expect(parseUsageBatch({ events: [{ event: 'nope', dim: 'x' }, 7, null] })).toBeNull();
  });

  it('corta o lote no limite por requisição', () => {
    const events = Array.from({ length: 50 }, () => ({ event: 'page_view', dim: 'home' }));
    expect(parseUsageBatch({ events })).toHaveLength(USAGE_MAX_EVENTS_PER_REQUEST);
  });
});

describe('sinais de privacidade', () => {
  it('Do Not Track e Global Privacy Control desligam a medição', () => {
    expect(respectsPrivacySignals({})).toBe(true);
    expect(respectsPrivacySignals({ doNotTrack: '0', globalPrivacyControl: false })).toBe(true);
    expect(respectsPrivacySignals({ doNotTrack: '1' })).toBe(false);
    expect(respectsPrivacySignals({ doNotTrack: 'yes' })).toBe(false);
    expect(respectsPrivacySignals({ globalPrivacyControl: true })).toBe(false);
    expect(respectsPrivacySignals({ globalPrivacyControl: '1' })).toBe(false);
  });
});

describe('deviceFromWidth', () => {
  it('celular, tablet e desktop pelos cortes do site', () => {
    expect(deviceFromWidth(390)).toBe('phone');
    expect(deviceFromWidth(599)).toBe('phone');
    expect(deviceFromWidth(768)).toBe('tablet');
    expect(deviceFromWidth(1024)).toBe('desktop');
  });
});

describe('agregações do painel', () => {
  const rows: UsageRow[] = [
    { day: '2026-11-26', event: 'page_view', dim: 'decks', count: 4 },
    { day: '2026-11-26', event: 'page_view', dim: 'catalog', count: 6 },
    { day: '2026-11-28', event: 'page_view', dim: 'decks', count: 3 },
    { day: '2026-11-28', event: 'visitor', dim: '', count: 5 },
  ];

  it('dayRange inclui as duas pontas, também na virada de mês', () => {
    expect(dayRange('2026-11-29', '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
  });

  it('dailySeries soma as dimensões e preenche dias sem registro com 0', () => {
    const days = dayRange('2026-11-26', '2026-11-28');
    expect(dailySeries(rows, 'page_view', days)).toEqual([10, 0, 3]);
    expect(dailySeries(rows, 'page_view', days, 'decks')).toEqual([4, 0, 3]);
    expect(dailySeries(rows, 'visitor', days)).toEqual([0, 0, 5]);
  });

  it('totalsByDim ordena do maior para o menor', () => {
    expect(totalsByDim(rows, 'page_view')).toEqual([
      { key: 'decks', count: 7 },
      { key: 'catalog', count: 6 },
    ]);
  });
});

describe('parseAdminDashboard', () => {
  it('lê a resposta completa', () => {
    const parsed = parseAdminDashboard({
      generatedAt: '2026-11-28T12:00:00Z',
      days: 30,
      usage: [{ day: '2026-11-28', event: 'page_view', dim: 'home', count: 2 }],
      accounts: {
        total: 9,
        active7: 3,
        active30: 5,
        newPerDay: [{ day: '2026-11-27', count: 1 }],
        providers: [{ provider: 'google', count: 7 }],
      },
      records: { byKind: [{ kind: 'deck', count: 40 }], accountsWithRecords: 6 },
      sharedLinks: { total: 4 },
      feedback: { byKind: [{ kind: 'bug', count: 2 }], open: 1, last7: 2 },
    });
    expect(parsed?.accounts.total).toBe(9);
    expect(parsed?.accounts.providers).toEqual([{ key: 'google', count: 7 }]);
    expect(parsed?.records.byKind).toEqual([{ key: 'deck', count: 40 }]);
    expect(parsed?.feedback.open).toBe(1);
  });

  it('campos ausentes ou de tipo errado viram zero; não-objeto vira null', () => {
    const parsed = parseAdminDashboard({ usage: 'x', accounts: 3 });
    expect(parsed?.usage).toEqual([]);
    expect(parsed?.accounts.total).toBe(0);
    expect(parsed?.sharedLinks.total).toBe(0);
    expect(parseAdminDashboard(null)).toBeNull();
    expect(parseAdminDashboard([])).toBeNull();
  });
});
