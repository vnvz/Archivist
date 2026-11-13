import { mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isCatalogSnapshot, type CatalogSnapshot } from '@ga-deckbuilder/core';

/** Persistência do snapshot para sobreviver a reinicializações do servidor. */
export interface SnapshotStore {
  load(): Promise<CatalogSnapshot | null>;
  save(snapshot: CatalogSnapshot): Promise<void>;
}

/** Guarda o snapshot em um arquivo JSON (gravação atômica via arquivo temporário). */
export class FileSnapshotStore implements SnapshotStore {
  constructor(private readonly path: string) {}

  async load(): Promise<CatalogSnapshot | null> {
    const file = Bun.file(this.path);
    if (!(await file.exists())) return null;
    const data: unknown = await file.json();
    // Esquema diferente ou arquivo inválido: ignora (o servidor sincroniza de novo).
    return isCatalogSnapshot(data) ? data : null;
  }

  async save(snapshot: CatalogSnapshot): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    await Bun.write(tmp, JSON.stringify(snapshot));
    await rename(tmp, this.path);
  }
}

/** Armazenamento em memória (testes ou execução sem disco). */
export class MemorySnapshotStore implements SnapshotStore {
  constructor(public snapshot: CatalogSnapshot | null = null) {}

  load(): Promise<CatalogSnapshot | null> {
    return Promise.resolve(this.snapshot);
  }

  save(snapshot: CatalogSnapshot): Promise<void> {
    this.snapshot = snapshot;
    return Promise.resolve();
  }
}
