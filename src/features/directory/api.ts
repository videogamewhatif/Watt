import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { billingEnabled, getBillingService } from "@/features/billing/server";
import type { Database } from "@/lib/database.types";
import { getDemoStore } from "@/lib/demo/data";
import { publishedProfilesFrom } from "@/lib/demo/directory";
import { isDemoEnabled } from "@/lib/demo/personas";
import { hasSupabaseEnv, supabaseEnv } from "@/lib/env";
import { type PublicDirectoryList, type PublicProfessional, toPublicProfessional } from "./contract";
import { SLUG_RE } from "./ids";
import { mediaBaseUrl } from "./media/store";

/**
 * API de solo lectura del directorio para el SERVIDOR del sitio público.
 *   GET /api/public/directory/professionals          → { generatedAt, professionals }
 *   GET /api/public/directory/professionals/{slug}   → PublicProfessional | 404
 * Autenticación: `Authorization: Bearer <WATTALIS_DIRECTORY_TOKEN>`.
 */

const JSON_TYPE = "application/json; charset=utf-8";
const CACHE_OK = "private, max-age=60";

type PublishedRow = { organization_id: string; profile: unknown; published_at: string };
type Source = "supabase" | "demo";

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": JSON_TYPE, "Cache-Control": "private, no-store", Vary: "Authorization", ...headers },
  });
}

const unauthorized = () => respond(401, { error: "unauthorized" }, { "WWW-Authenticate": 'Bearer realm="wattalis-directory"' });
const notFound = () => respond(404, { error: "not_found" });
const unavailable = () => respond(503, { error: "unavailable" });

/** Token del encabezado Authorization si coincide (en tiempo constante) con WATTALIS_DIRECTORY_TOKEN. */
export function bearerToken(request: Request): string | null {
  const expected = process.env.WATTALIS_DIRECTORY_TOKEN?.trim();
  if (!expected) {
    console.error("[wattalis] directorio: falta WATTALIS_DIRECTORY_TOKEN; la API rechaza todas las solicitudes.");
    return null;
  }
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") ?? "");
  if (!match) return null;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(match[1]), digest(expected)) ? match[1] : null;
}

function source(): Source | null {
  if (hasSupabaseEnv()) return "supabase";
  return isDemoEnabled() ? "demo" : null;
}

async function loadPublished(src: Source, token: string, slug: string | null): Promise<PublishedRow[] | "unauthorized" | "error"> {
  if (src === "demo") return publishedProfilesFrom(getDemoStore(), slug);
  const { url, key } = supabaseEnv();
  // Sin sesión de usuario: la función valida el token contra su hash en la base.
  const supabase = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc("directory_published_profiles", { p_token: token, p_slug: slug });
  if (error) {
    if (error.message === "directory_token_invalid") {
      console.error("[wattalis] directorio: el token no está registrado en la base (npm run directory:token).");
      return "unauthorized";
    }
    console.error(`[wattalis] directorio: ${error.code ?? "?"}`);
    return "error";
  }
  return (data ?? []) as PublishedRow[];
}

/**
 * ¿La organización tiene derecho al directorio según su plan? Sin facturación
 * habilitada no se restringe nada (igual que el resto de la app). Con
 * facturación, el plan debe incluir «directory.profile» y el espacio debe tener
 * acceso completo (no en modo de consulta por impago, cancelación o vencimiento).
 */
async function entitledOrganizations(src: Source, organizationIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(organizationIds)];
  const billingApplies = billingEnabled() && (src === "demo" || process.env.WATTALIS_BILLING_PROVIDER?.trim().toLowerCase() === "mock");
  if (!billingApplies) return new Set(ids);
  const service = getBillingService();
  const allowed = new Set<string>();
  for (const id of ids) {
    const ent = await service.getEntitlements(null, id);
    if (ent.status === "unmanaged" || (ent.features["directory.profile"] && ent.access === "full")) allowed.add(id);
  }
  return allowed;
}

function etagFor(payload: unknown) {
  return `"${createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32)}"`;
}

function notModified(request: Request, etag: string) {
  const header = request.headers.get("if-none-match");
  if (!header) return false;
  return header.split(",").some((t) => {
    const tag = t.trim().replace(/^W\//, "");
    return tag === "*" || tag === etag;
  });
}

function ok(request: Request, body: unknown, etagSource: unknown) {
  const etag = etagFor(etagSource);
  const headers = { "Cache-Control": CACHE_OK, ETag: etag };
  if (notModified(request, etag)) return respond(304, null, headers);
  return respond(200, body, headers);
}

async function publicProfessionals(src: Source, token: string, slug: string | null): Promise<PublicProfessional[] | Response> {
  const mediaBase = mediaBaseUrl();
  if (!mediaBase) {
    console.error("[wattalis] directorio: falta WATTALIS_MEDIA_URL (origen https de las fotos).");
    return unavailable();
  }
  const rows = await loadPublished(src, token, slug);
  if (rows === "unauthorized") return unauthorized();
  if (rows === "error") return unavailable();
  const entitled = await entitledOrganizations(
    src,
    rows.map((r) => r.organization_id),
  );
  const out: PublicProfessional[] = [];
  for (const row of rows) {
    if (!entitled.has(row.organization_id)) continue;
    const professional = toPublicProfessional(row.profile, mediaBase);
    if (professional) out.push(professional);
    else console.error("[wattalis] directorio: se omitió un perfil publicado que no cumple el contrato.");
  }
  return out.sort((a, b) => a.sortName.localeCompare(b.sortName, "es") || a.slug.localeCompare(b.slug));
}

export async function listProfessionals(request: Request): Promise<Response> {
  const token = bearerToken(request);
  if (!token) return unauthorized();
  const src = source();
  if (!src) return unavailable();
  const professionals = await publicProfessionals(src, token, null);
  if (professionals instanceof Response) return professionals;
  const body: PublicDirectoryList = { generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), professionals };
  return ok(request, body, professionals);
}

export async function getProfessional(request: Request, slug: string): Promise<Response> {
  const token = bearerToken(request);
  if (!token) return unauthorized();
  const src = source();
  if (!src) return unavailable();
  if (!SLUG_RE.test(slug) || slug.length > 80) return notFound();
  const professionals = await publicProfessionals(src, token, slug);
  if (professionals instanceof Response) return professionals;
  const professional = professionals.find((p) => p.slug === slug);
  if (!professional) return notFound();
  return ok(request, professional, professional);
}
