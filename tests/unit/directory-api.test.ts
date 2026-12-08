// API de solo lectura del directorio (con el almacén del modo de prueba como fuente).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { noSubscription } from "@/features/billing/entitlements";
import { getBillingService } from "@/features/billing/server";
import { getProfessional, listProfessionals } from "@/features/directory/api";
import { ALLOWED_KEYS, keysOutsideContract, type PublicDirectoryList, type PublicProfessional } from "@/features/directory/contract";
import { draftKey, publicId, publicPath } from "@/features/directory/ids";
import { createDemoClient } from "@/lib/demo/client";
import { getDemoStore, resetDemoStore } from "@/lib/demo/data";
import { DEMO_PERSONAS } from "@/lib/demo/personas";

const TOKEN = `wdt_${"3f".repeat(24)}`;
const MEDIA = "https://media.wattalis.mx";
const [LAURA] = DEMO_PERSONAS.map((p) => p.id);
const CLINIC = "b0000000-0000-4000-8000-000000000001";
const ANA_PROFILE = "d2000000-0000-4000-8000-000000000001";
const P_RUIZ = "c0000000-0000-4000-8000-000000000001";
const P_SALAS = "c0000000-0000-4000-8000-000000000002";
const BASE = "http://localhost/api/public/directory/professionals";

const auth = { authorization: `Bearer ${TOKEN}` };
const list = (headers: Record<string, string> = auth) => listProfessionals(new Request(BASE, { headers }));
const bySlug = (slug: string, headers: Record<string, string> = auth) => getProfessional(new Request(`${BASE}/${slug}`, { headers }), slug);

/** Sube (directo al almacén en memoria) un retrato y lo asigna, como lo haría la acción. */
async function addPortrait(profileId: string) {
  const admin = createDemoClient(LAURA);
  const t = crypto.randomUUID().replaceAll("-", "");
  const { data, error } = await admin
    .from("directory_photos")
    .insert({
      organization_id: CLINIC,
      profile_id: profileId,
      storage_key: draftKey(CLINIC, t),
      public_path: publicPath({ profileId }, t),
      alt: "Retrato de la profesional",
      width: 800,
      height: 800,
      bytes: 1234,
      consent_confirmed: true,
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  const { error: linkError } = await admin.from("directory_profiles").update({ portrait_photo_id: (data as { id: string }).id }).eq("id", profileId);
  expect(linkError).toBeNull();
}

async function publish(profileId: string) {
  const { error } = await createDemoClient(LAURA).rpc("directory_publish", { p_profile_id: profileId });
  expect(error).toBeNull();
}

beforeEach(() => {
  resetDemoStore();
  vi.stubEnv("WATTALIS_DIRECTORY_TOKEN", TOKEN);
  vi.stubEnv("WATTALIS_MEDIA_URL", MEDIA);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("autenticación servidor a servidor", () => {
  it("responde 401 sin token, con token equivocado o mal formado", async () => {
    const attempts: Record<string, string>[] = [{}, { authorization: "Bearer otro-token" }, { authorization: TOKEN }, { authorization: `Basic ${TOKEN}` }];
    for (const headers of attempts) {
      const res = await list(headers);
      expect(res.status, JSON.stringify(headers)).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain("Bearer");
      expect((await bySlug("ana-ruiz-demo", headers)).status).toBe(401);
    }
  });

  it("si la variable WATTALIS_DIRECTORY_TOKEN no está definida, rechaza todo", async () => {
    vi.stubEnv("WATTALIS_DIRECTORY_TOKEN", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await list()).status).toBe(401);
  });
});

describe("solo perfiles publicados", () => {
  it("un borrador no aparece y su slug da 404", async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(((await res.json()) as PublicDirectoryList).professionals).toEqual([]);
    expect((await bySlug("ana-ruiz-demo")).status).toBe(404);
  });

  it("al publicar aparece con el formato del contrato y solo claves permitidas", async () => {
    await addPortrait(ANA_PROFILE);
    await publish(ANA_PROFILE);
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("private, max-age=60");
    expect(res.headers.get("etag")).toMatch(/^"[0-9a-f]{32}"$/);
    const body = (await res.json()) as PublicDirectoryList;
    expect(Object.keys(body).sort()).toEqual([...ALLOWED_KEYS.list].sort());
    expect(body.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(keysOutsideContract(body, "list")).toEqual([]);
    expect(body.professionals).toHaveLength(1);
    const ana = body.professionals[0];
    expect(ana).toMatchObject({ id: publicId("prof", ANA_PROFILE), slug: "ana-ruiz-demo", status: "published", isDemo: false, areaId: "atencion-medica" });
    expect(ana.photo?.src.startsWith(`${MEDIA}/publico/p/${publicId("prof", ANA_PROFILE)}/`)).toBe(true);
    // Nada interno: ni UUID, ni datos de agenda, pacientes o usuarios.
    const text = JSON.stringify(body);
    for (const leak of [ANA_PROFILE, P_RUIZ, CLINIC, "ana.ruiz@", "admin@", "borradores/", "Paciente"]) expect(text).not.toContain(leak);

    const one = await bySlug("ana-ruiz-demo");
    expect(one.status).toBe(200);
    expect(one.headers.get("cache-control")).toBe("private, max-age=60");
    const single = (await one.json()) as PublicProfessional;
    expect(keysOutsideContract(single)).toEqual([]);
    expect(single).toEqual(ana);
  });

  it("un campo opcional no aprobado se omite (no se envía como null)", async () => {
    await addPortrait(ANA_PROFILE);
    await publish(ANA_PROFILE);
    const ana = (await (await bySlug("ana-ruiz-demo")).json()) as Record<string, unknown> & PublicProfessional;
    expect("licenseNumber" in ana).toBe(false);
    expect("insurers" in ana).toBe(false);
    expect(JSON.stringify(ana)).not.toContain("null");
    // En el ejemplo, la «Revisión de seguimiento» se muestra sin publicar su precio.
    const followUp = ana.services.find((s) => s.name === "Revisión de seguimiento")!;
    expect(followUp).toBeDefined();
    expect("priceMXN" in followUp).toBe(false);
    expect(ana.services.find((s) => s.name === "Consulta general")!.priceMXN).toBe(450);
  });

  it("retirar lo saca de la API de inmediato (lista y slug)", async () => {
    await addPortrait(ANA_PROFILE);
    await publish(ANA_PROFILE);
    expect((await bySlug("ana-ruiz-demo")).status).toBe(200);
    const { error } = await createDemoClient(LAURA).rpc("directory_withdraw", { p_profile_id: ANA_PROFILE });
    expect(error).toBeNull();
    expect(((await (await list()).json()) as PublicDirectoryList).professionals).toEqual([]);
    expect((await bySlug("ana-ruiz-demo")).status).toBe(404);
  });

  it("no entrega perfiles de organizaciones sin derecho por su plan", async () => {
    await addPortrait(ANA_PROFILE);
    await publish(ANA_PROFILE);
    vi.spyOn(getBillingService(), "getEntitlements").mockResolvedValue(noSubscription(true));
    expect(((await (await list()).json()) as PublicDirectoryList).professionals).toEqual([]);
    expect((await bySlug("ana-ruiz-demo")).status).toBe(404);
  });

  it("no entrega perfiles de profesionales desactivados", async () => {
    await addPortrait(ANA_PROFILE);
    await publish(ANA_PROFILE);
    getDemoStore().professionals.find((p) => p.id === P_RUIZ)!.active = false;
    expect((await bySlug("ana-ruiz-demo")).status).toBe(404);
  });

  it("un slug con formato inválido da 404 sin consultar", async () => {
    expect((await bySlug("../etc/passwd")).status).toBe(404);
    expect((await bySlug("Ana Ruiz")).status).toBe(404);
  });
});

describe("caché condicional", () => {
  it("responde 304 si el ETag no cambió y 200 cuando cambia la publicación", async () => {
    await addPortrait(ANA_PROFILE);
    await publish(ANA_PROFILE);
    const first = await list();
    const etag = first.headers.get("etag")!;
    const again = await list({ ...auth, "if-none-match": etag });
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe(etag);
    expect(await again.text()).toBe("");

    // Otro perfil publicado cambia el contenido y por lo tanto el ETag.
    const { data: salasProfile } = await createDemoClient(LAURA).rpc("directory_create_profile", { p_professional_id: P_SALAS });
    const admin = createDemoClient(LAURA);
    await admin.from("directory_profiles").update({ given_names: "Jorge", family_names: "Salas" }).eq("id", salasProfile as string);
    await admin.rpc("directory_set_profile_locations", { p_profile_id: salasProfile as string, p_items: [{ location_id: "d1000000-0000-4000-8000-000000000001", show_hours: true }] });
    await addPortrait(salasProfile as string);
    await publish(salasProfile as string);
    const changed = await list({ ...auth, "if-none-match": etag });
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as PublicDirectoryList).professionals.map((p) => p.sortName)).toEqual(["Ruiz (demo), Ana", "Salas, Jorge"]);
  });
});
