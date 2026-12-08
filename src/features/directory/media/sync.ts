import "server-only";
import { logError } from "@/lib/errors";
import type { ServerClient } from "@/lib/supabase/server";
import { publicKey } from "../ids";
import type { MediaStore } from "./types";

export type SyncResult = { ok: boolean; copied: number; removed: number; deleted: number; failures: number };

/**
 * Deja el origen de medios igual a lo publicado en el espacio:
 *  - crea la copia pública de cada foto que usa alguna foto fija publicada;
 *  - borra (e invalida en el CDN) la copia de las que ya nadie usa;
 *  - borra por completo los retratos reemplazados que ya no se usan.
 * Es idempotente: si algo falla, la siguiente sincronización lo corrige.
 * `onlyPaths` limita las copias a esas rutas (se usa justo antes de publicar).
 */
export async function syncPublicMedia(
  supabase: ServerClient,
  store: MediaStore,
  organizationId: string,
  { onlyCopy }: { onlyCopy?: Set<string> } = {},
): Promise<SyncResult> {
  const result: SyncResult = { ok: true, copied: 0, removed: 0, deleted: 0, failures: 0 };
  const { data: state, error } = await supabase.rpc("directory_media_state", { p_organization_id: organizationId });
  if (error || !state) {
    logError("directory_media_state", error);
    return { ...result, ok: false, failures: 1 };
  }

  const copied: string[] = [];
  const removed: string[] = [];
  const deleted: string[] = [];
  const invalidate: string[] = [];

  for (const row of state) {
    const pub = publicKey(row.public_path);
    try {
      if (onlyCopy) {
        if (onlyCopy.has(row.public_path) && !row.public_copy) {
          await store.copy(row.storage_key, pub);
          copied.push(row.id);
        }
        continue;
      }
      if (row.wanted && !row.public_copy) {
        await store.copy(row.storage_key, pub);
        copied.push(row.id);
      } else if (!row.wanted && row.public_copy) {
        await store.remove([pub]);
        invalidate.push(pub);
        removed.push(row.id);
      }
      if (row.orphan) {
        await store.remove([row.storage_key, pub]);
        deleted.push(row.id);
      }
    } catch (e) {
      result.failures++;
      logError("directory_media_sync", { message: e instanceof Error ? e.message : "error", code: "media" });
    }
  }

  if (invalidate.length) {
    try {
      await store.invalidate(invalidate);
    } catch (e) {
      result.failures++;
      logError("directory_media_invalidate", { message: e instanceof Error ? e.message : "error", code: "media" });
    }
  }

  if (copied.length || removed.length || deleted.length) {
    const { error: markError } = await supabase.rpc("directory_media_mark", {
      p_organization_id: organizationId,
      p_copied: copied,
      p_removed: removed,
      p_deleted: deleted,
    });
    if (markError) {
      result.failures++;
      logError("directory_media_mark", markError);
    }
  }

  return { ok: result.failures === 0, copied: copied.length, removed: removed.length, deleted: deleted.length, failures: result.failures };
}

/** ¿Hay copias pendientes o sobrantes? (para ofrecer «Sincronizar fotos»). */
export async function mediaOutOfSync(supabase: ServerClient, organizationId: string): Promise<boolean> {
  const { data } = await supabase.rpc("directory_media_state", { p_organization_id: organizationId });
  return (data ?? []).some((r) => r.wanted !== r.public_copy || r.orphan);
}
