import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileSnapshotStore } from '../src/catalog/store';
import { makeSnapshot } from './helpers';

const dirs: string[] = [];
async function tempPath(name: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'ga-snapshot-'));
  dirs.push(dir);
  return join(dir, 'nested', name);
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('FileSnapshotStore', () => {
  it('retorna null quando o arquivo não existe', async () => {
    expect(await new FileSnapshotStore(await tempPath('none.json')).load()).toBeNull();
  });

  it('grava (criando diretórios) e lê o snapshot', async () => {
    const store = new FileSnapshotStore(await tempPath('snapshot.json'));
    const snapshot = makeSnapshot({ version: 'v7' });
    await store.save(snapshot);
    expect(await store.load()).toEqual(snapshot);
  });

  it('ignora arquivos com esquema diferente', async () => {
    const path = await tempPath('old.json');
    const store = new FileSnapshotStore(path);
    await store.save(makeSnapshot());
    await writeFile(path, JSON.stringify({ ...makeSnapshot(), schemaVersion: 0 }));
    expect(await store.load()).toBeNull();
  });
});
