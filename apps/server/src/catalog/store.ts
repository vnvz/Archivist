import { mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isCatalogSnapshot, type CatalogSnapshot } from '@ga-deckbuilder/core';

/** Persistência de um snapshot para sobreviver a reinicializações do servidor. */
export interface SnapshotStore<T = CatalogSnapshot> {
  load(): Promise<T | null>;
  save(snapshot: T): Promise<void>;
}

/**
 * Guarda um snapshot em um arquivo JSON (gravação atômica via arquivo
 * temporário). Esquema diferente ou arquivo inválido é ignorado (`null`).
 */
export class JsonFileStore<T> implements SnapshotStore<T> {
  constructor(
    private readonly path: string,
    private readonly isValid: (value: unknown) => value is T,
  ) {}

  async load(): Promise<T | null> {
    const file = Bun.file(this.path);
    if (!(await file.exists())) return null;
    const data: unknown = await file.json();
    return this.isValid(data) ? data : null;
  }

  async save(snapshot: T): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    await Bun.write(tmp, JSON.stringify(snapshot));
    await rename(tmp, this.path);
  }
}

/** Snapshot do catálogo em arquivo (o servidor sincroniza de novo se for inválido). */
export class FileSnapshotStore extends JsonFileStore<CatalogSnapshot> {
  constructor(path: string) {
    super(path, isCatalogSnapshot);
  }
}

/** Armazenamento em memória (testes ou execução sem disco). */
export class MemorySnapshotStore<T = CatalogSnapshot> implements SnapshotStore<T> {
  constructor(public snapshot: T | null = null) {}

  load(): Promise<T | null> {
    return Promise.resolve(this.snapshot);
  }

  save(snapshot: T): Promise<void> {
    this.snapshot = snapshot;
    return Promise.resolve();
  }
}
