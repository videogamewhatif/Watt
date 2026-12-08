import { getMediaStore } from "@/features/directory/media/store";
import { getAppContext } from "@/lib/session";

/**
 * Foto del directorio (original procesado, aún sin publicar) para quien puede
 * verla en la app: RLS decide si la fila existe para esta cuenta.
 */
export async function GET(_request: Request, ctx: RouteContext<"/perfil-publico/foto/[id]">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("No encontrado", { status: 404 });
  const app = await getAppContext();
  const { data: photo } = await app.supabase.from("directory_photos").select("storage_key").eq("id", id).maybeSingle();
  const store = getMediaStore();
  if (!photo || !store) return new Response("No encontrado", { status: 404 });
  const object = await store.get(photo.storage_key);
  if (!object) return new Response("No encontrado", { status: 404 });
  return new Response(Buffer.from(object.body), {
    headers: { "Content-Type": object.contentType, "Cache-Control": "private, max-age=300" },
  });
}
