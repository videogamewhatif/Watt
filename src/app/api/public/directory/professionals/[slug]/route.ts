import { getProfessional } from "@/features/directory/api";

/** Un perfil publicado por su slug; 404 si no existe o no está publicado. */
export async function GET(request: Request, ctx: RouteContext<"/api/public/directory/professionals/[slug]">) {
  const { slug } = await ctx.params;
  return getProfessional(request, slug);
}
