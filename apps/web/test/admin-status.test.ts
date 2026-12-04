import { describe, expect, it } from 'bun:test';
import { createAdminStatusStore, isAdminResponse } from '../src/account/admin-status';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('isAdminResponse', () => {
  it('só true sem erro é admin', () => {
    expect(isAdminResponse(true, null)).toBe(true);
    expect(isAdminResponse(false, null)).toBe(false);
    expect(isAdminResponse(null, null)).toBe(false);
    expect(isAdminResponse('true', null)).toBe(false);
    expect(isAdminResponse(true, { code: '42501', message: 'permission denied' })).toBe(false);
    expect(
      isAdminResponse(null, { code: 'PGRST202', message: 'Could not find the function' }),
    ).toBe(false);
  });
});

describe('createAdminStatusStore', () => {
  it('pergunta uma vez por conta e guarda a resposta', async () => {
    let calls = 0;
    const store = createAdminStatusStore(async () => {
      calls++;
      return true;
    });
    expect(store.get('u1')).toBe(false); // ainda sem resposta: esconde
    store.check('u1');
    store.check('u1');
    await tick();
    store.check('u1');
    expect(calls).toBe(1);
    expect(store.get('u1')).toBe(true);
    expect(store.get(null)).toBe(false);
  });

  it('status: pending enquanto pergunta, depois yes ou no; outra conta volta a pending', async () => {
    const store = createAdminStatusStore(async () => false);
    expect(store.status('u1')).toBe('pending');
    store.check('u1');
    expect(store.status('u1')).toBe('pending');
    await tick();
    expect(store.status('u1')).toBe('no');
    expect(store.status('u2')).toBe('pending');
    const admin = createAdminStatusStore(async () => true);
    admin.check('u1');
    await tick();
    expect(admin.status('u1')).toBe('yes');
  });

  it('erro conta como "não é admin"', async () => {
    const store = createAdminStatusStore(() => Promise.reject(new Error('offline')));
    store.check('u1');
    await tick();
    expect(store.get('u1')).toBe(false);
  });

  it('sair esquece; outra conta pergunta de novo e não herda a resposta', async () => {
    const answers: Record<string, boolean> = { admin: true, comum: false };
    const asked: string[] = [];
    let next = 'admin';
    const store = createAdminStatusStore(async () => {
      asked.push(next);
      return answers[next]!;
    });
    store.check('admin');
    await tick();
    expect(store.get('admin')).toBe(true);
    store.clear();
    expect(store.get('admin')).toBe(false);
    next = 'comum';
    store.check('comum');
    await tick();
    expect(store.get('comum')).toBe(false);
    expect(store.get('admin')).toBe(false);
    expect(asked).toEqual(['admin', 'comum']);
  });

  it('resposta que chega depois de trocar de conta é descartada', async () => {
    let release: (value: boolean) => void = () => undefined;
    const store = createAdminStatusStore(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    );
    store.check('admin');
    const first = release;
    store.clear();
    first(true);
    await tick();
    expect(store.get('admin')).toBe(false);
  });

  it('avisa os ouvintes quando a resposta chega', async () => {
    const store = createAdminStatusStore(async () => true);
    let notified = 0;
    const stop = store.subscribe(() => notified++);
    store.check('u1');
    await tick();
    expect(notified).toBe(1);
    stop();
    store.clear();
    expect(notified).toBe(1);
  });
});
