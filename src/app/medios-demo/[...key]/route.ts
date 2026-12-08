import { getMediaStore } from "@/features/directory/media/store";

/**
 * Origen de medios de DESARROLLO: sirve las copias públicas («publico/…») del
 * almacén en memoria, igual que lo hará CloudFront en producción. Con S3
 * configurado (o fuera del modo de prueba) no existe.
 */
export async function GET(_request: Request, ctx: RouteContext<"/medios-demo/[...key]">) {
  const { key } = await ctx.params;
  const store = getMediaStore();
  const path = key.join("/");
  if (store?.kind !== "memory" || !/^publico\/(p|s)\/[a-z]+_[0-9a-f]{12}\/[0-9a-f]{32}\.webp$/.test(path)) {
    return new Response("No encontrado", { status: 404 });
  }
  const object = await store.get(path);
  if (!object) return new Response("No encontrado", { status: 404 });
  return new Response(Buffer.from(object.body), {
    headers: { "Content-Type": object.contentType, "Cache-Control": "public, max-age=60", "Cross-Origin-Resource-Policy": "cross-origin" },
  });
}
