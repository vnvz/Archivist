import type { SupabaseClient } from '@supabase/supabase-js';
import { accountConfig } from './config';

/**
 * Links curtos com prévia (spec 03; docs/ACCOUNTS.md §8): linhas em
 * `shared_links` e imagens no bucket público `share-previews`, só para quem
 * está logado (RLS: cada pessoa vê e altera só os próprios). Cada link guarda
 * uma foto do deck (código e imagem); "Atualizar" reenvia os dois e mantém o id.
 *
 * Arquivos do Storage são apagados pela API do Storage, nunca por SQL
 * (documentação do Supabase): ao revogar e antes de excluir a conta.
 */

export const SHARE_BUCKET = 'share-previews';
/** Limite do bucket (migração 20261124000100_shared_links.sql). */
export const SHARE_IMAGE_MAX_BYTES = 400 * 1024;

export interface SharedLinkRow {
  readonly id: string;
  readonly recordId: string;
  readonly title: string;
  readonly description: string;
  readonly imagePath: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Por que a operação falhou (a interface traduz). */
export type SharedLinkFailure = 'network' | 'limit' | 'rate' | 'not-set-up' | 'server';

export class SharedLinkError extends Error {
  override readonly name = 'SharedLinkError';
  constructor(
    readonly reason: SharedLinkFailure,
    message: string,
  ) {
    super(message);
  }
}

interface DbError {
  readonly message: string;
  readonly code?: string;
  readonly hint?: string | null;
}

function failure(error: DbError | Error): SharedLinkError {
  const message = error.message;
  const { code, hint } = error as DbError;
  const offline = navigator.onLine === false || /fetch|network/i.test(message);
  const reason: SharedLinkFailure = offline
    ? 'network'
    : hint === 'link_limit'
      ? 'limit'
      : hint === 'rate_limited'
        ? 'rate'
        : // Tabela ou bucket inexistente, ou sem permissão: migração faltando.
          code === 'PGRST205' ||
            code === '42P01' ||
            code === '42501' ||
            /bucket not found|permission denied/i.test(message)
          ? 'not-set-up'
          : 'server';
  // A tela mostra só o motivo traduzido; o detalhe técnico fica no console.
  if (reason !== 'network') console.warn('[links curtos]', code ?? '', message);
  return new SharedLinkError(reason, message);
}

const COLUMNS = 'id, record_id, title, description, image_path, created_at, updated_at';

function toRow(raw: Record<string, unknown>): SharedLinkRow {
  return {
    id: String(raw['id']),
    recordId: String(raw['record_id']),
    title: String(raw['title']),
    description: String(raw['description'] ?? ''),
    imagePath: typeof raw['image_path'] === 'string' ? raw['image_path'] : null,
    createdAt: String(raw['created_at']),
    updatedAt: String(raw['updated_at']),
  };
}

/** Endereço curto (`/s/<id>`), servido pela função `api/share-page.ts`. */
export function shortLinkUrl(id: string, origin = location.origin): string {
  return `${origin}/s/${id}`;
}

/** URL pública da imagem da prévia; `v` força os apps a buscar de novo depois de atualizar. */
export function previewImageUrl(
  row: Pick<SharedLinkRow, 'imagePath' | 'updatedAt'>,
): string | null {
  if (!row.imagePath || !accountConfig) return null;
  const path = row.imagePath.split('/').map(encodeURIComponent).join('/');
  return `${accountConfig.url}/storage/v1/object/public/${SHARE_BUCKET}/${path}?v=${encodeURIComponent(row.updatedAt)}`;
}

export interface LinkContent {
  readonly recordId: string;
  readonly code: string;
  readonly title: string;
  readonly description: string;
  readonly image: Blob;
}

/** Operações de links da conta conectada (`userId`). */
export function sharedLinks(client: SupabaseClient, userId: string) {
  const table = () => client.from('shared_links');
  const storage = () => client.storage.from(SHARE_BUCKET);
  const pathOf = (id: string) => `${userId}/${id}.jpg`;

  const upload = async (id: string, image: Blob, replace: boolean) => {
    const { error } = await storage().upload(pathOf(id), image, {
      contentType: 'image/jpeg',
      upsert: replace,
      cacheControl: '300',
    });
    if (error) throw failure(error);
    return pathOf(id);
  };

  return {
    async list(): Promise<SharedLinkRow[]> {
      const { data, error } = await table()
        .select(COLUMNS)
        .eq('kind', 'deck')
        .order('updated_at', { ascending: false });
      if (error) throw failure(error);
      return (data ?? []).map((raw) => toRow(raw as Record<string, unknown>));
    },

    /** Link já criado para este deck (o mais recente), se houver. */
    async forRecord(recordId: string): Promise<SharedLinkRow | null> {
      const { data, error } = await table()
        .select(COLUMNS)
        .eq('kind', 'deck')
        .eq('record_id', recordId)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (error) throw failure(error);
      const first = data?.[0];
      return first ? toRow(first as Record<string, unknown>) : null;
    },

    /**
     * Cria a linha (o banco gera o id), envia a imagem e grava o caminho. Se a
     * imagem não subir, a linha é apagada: nada fica pela metade.
     */
    async create(content: LinkContent): Promise<SharedLinkRow> {
      const { data, error } = await table()
        .insert({
          kind: 'deck',
          record_id: content.recordId,
          code: content.code,
          title: content.title,
          description: content.description,
        })
        .select(COLUMNS)
        .single();
      if (error) throw failure(error);
      const row = toRow(data as Record<string, unknown>);
      try {
        const imagePath = await upload(row.id, content.image, false);
        const updated = await table()
          .update({ image_path: imagePath })
          .eq('id', row.id)
          .select(COLUMNS)
          .single();
        if (updated.error) throw failure(updated.error);
        return toRow(updated.data as Record<string, unknown>);
      } catch (cause) {
        await table().delete().eq('id', row.id);
        throw cause instanceof SharedLinkError ? cause : failure(cause as Error);
      }
    },

    /** Reenvia código, textos e imagem; o id (e o link) continuam os mesmos. */
    async update(id: string, content: LinkContent): Promise<SharedLinkRow> {
      const imagePath = await upload(id, content.image, true);
      const { data, error } = await table()
        .update({
          code: content.code,
          title: content.title,
          description: content.description,
          image_path: imagePath,
        })
        .eq('id', id)
        .select(COLUMNS)
        .single();
      if (error) throw failure(error);
      return toRow(data as Record<string, unknown>);
    },

    /**
     * Revoga: apaga a imagem (API do Storage) e depois a linha. Devolve `false`
     * se a imagem não pôde ser apagada (a linha sai mesmo assim: o link para
     * de funcionar; a imagem fica sem nada que aponte para ela).
     */
    async revoke(row: SharedLinkRow): Promise<boolean> {
      let imageRemoved = true;
      if (row.imagePath) {
        const { error } = await storage().remove([row.imagePath]);
        imageRemoved = !error;
      }
      const { error } = await table().delete().eq('id', row.id);
      if (error) throw failure(error);
      return imageRemoved;
    },

    /** Apaga todas as imagens da conta (antes de excluí-la). Melhor esforço. */
    async removeAllImages(): Promise<boolean> {
      const { data, error } = await storage().list(userId, { limit: 1000 });
      if (error) return false;
      const paths = (data ?? []).map((file) => `${userId}/${file.name}`);
      if (paths.length === 0) return true;
      const removed = await storage().remove(paths);
      return !removed.error;
    },
  };
}

/** JPEG da prévia com qualidade ~0,85, reduzindo até caber no limite do bucket. */
export async function previewJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  for (const quality of [0.85, 0.75, 0.65, 0.55, 0.45]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    );
    if (!blob) break;
    if (blob.size <= SHARE_IMAGE_MAX_BYTES) return blob;
  }
  throw new SharedLinkError('server', 'Preview image too large');
}
