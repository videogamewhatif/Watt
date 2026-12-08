// Permisos del perfil público por rol (modo de prueba, equivalente a las políticas RLS).
// La garantía real se prueba contra PostgreSQL en tests/db/directory.test.ts.
import { beforeEach, describe, expect, it } from "vitest";
import { draftKey, publicPath } from "@/features/directory/ids";
import { snapshotPhotoPaths } from "@/features/directory/snapshot";
import { createDemoClient } from "@/lib/demo/client";
import { getDemoStore, resetDemoStore } from "@/lib/demo/data";
import { DEMO_PERSONAS } from "@/lib/demo/personas";
import { directoryAccess, navigationFor, permissionsFor } from "@/lib/permissions";

const [LAURA, MARIO, ANA] = DEMO_PERSONAS.map((p) => p.id);
const CLINIC = "b0000000-0000-4000-8000-000000000001";
const ANA_PROFILE = "d2000000-0000-4000-8000-000000000001";
const LOCATION = "d1000000-0000-4000-8000-000000000001";
const P_SALAS = "c0000000-0000-4000-8000-000000000002";

const admin = () => createDemoClient(LAURA);
const reception = () => createDemoClient(MARIO);
const professional = () => createDemoClient(ANA);

async function insertPhoto(client: ReturnType<typeof createDemoClient>, owner: { profileId: string } | { locationId: string }, alt = "Foto de prueba válida") {
  const t = crypto.randomUUID().replaceAll("-", "");
  return client
    .from("directory_photos")
    .insert({
      organization_id: CLINIC,
      profile_id: "profileId" in owner ? owner.profileId : null,
      location_id: "locationId" in owner ? owner.locationId : null,
      storage_key: draftKey(CLINIC, t),
      public_path: publicPath(owner, t),
      alt,
      caption: null,
      width: 1600,
      height: 1200,
      bytes: 999,
      consent_confirmed: true,
    })
    .select("id, public_path")
    .single();
}

beforeEach(() => resetDemoStore());

describe("navegación", () => {
  it("Recepción no ve la sección; Administración y quien tiene perfil profesional sí", () => {
    expect(directoryAccess("reception", false)).toBe("none");
    expect(directoryAccess("reception", true)).toBe("none");
    expect(directoryAccess("professional", false)).toBe("none");
    expect(directoryAccess("professional", true)).toBe("own");
    expect(directoryAccess("admin", false)).toBe("all");
    expect(navigationFor("reception").some((i) => i.href === "/perfil-publico")).toBe(false);
    expect(navigationFor("professional").some((i) => i.href === "/perfil-publico")).toBe(false);
    expect(navigationFor("professional", { ownSchedule: true }).some((i) => i.href === "/perfil-publico")).toBe(true);
    expect(permissionsFor("reception").manageDirectory).toBe(false);
  });
});

describe("Recepción", () => {
  it("no ve perfiles, sedes ni fotos y no puede publicar ni editar", async () => {
    const r = reception();
    for (const table of ["directory_profiles", "directory_locations", "directory_photos", "directory_profile_services", "directory_office_hours"] as const) {
      const { data } = await r.from(table).select("*");
      expect(data, table).toEqual([]);
    }
    expect((await r.rpc("directory_profile_check", { p_profile_id: ANA_PROFILE })).error?.code).toBe("42501");
    expect((await r.rpc("directory_publish", { p_profile_id: ANA_PROFILE })).error?.code).toBe("42501");
    expect((await r.rpc("directory_withdraw", { p_profile_id: ANA_PROFILE })).error?.code).toBe("42501");
    expect((await r.rpc("directory_create_profile", { p_professional_id: P_SALAS })).error?.code).toBe("42501");
    expect((await r.rpc("directory_media_state", { p_organization_id: CLINIC })).error?.code).toBe("42501");
    const { data: updated } = await r.from("directory_profiles").update({ bio: "x" }).eq("id", ANA_PROFILE).select("id");
    expect(updated).toEqual([]);
    expect((await r.from("directory_locations").insert({ organization_id: CLINIC, name: "Otra", municipality: "Coyoacán", city: "CDMX", state: "Ciudad de México" })).error?.code).toBe("42501");
  });
});

describe("Profesional", () => {
  it("edita su biografía, formación, trayectoria e idiomas", async () => {
    const { data, error } = await professional()
      .from("directory_profiles")
      .update({ bio: "Nueva biografía", education: ["UNAM"], experience: ["10 años"], languages: ["Español", "Inglés"] })
      .eq("id", ANA_PROFILE)
      .select("bio");
    expect(error).toBeNull();
    expect(data).toEqual([{ bio: "Nueva biografía" }]);
  });

  it("no cambia los datos que solo edita Administración", async () => {
    for (const values of [{ given_names: "Otra" }, { professional_title: "Cirujana" }, { specialty_slugs: ["pediatria"] }, { slug: "otro-slug" }, { license_number: "1234567" }, { insurers: ["X"] }]) {
      const { error } = await professional().from("directory_profiles").update(values).eq("id", ANA_PROFILE).select("id");
      expect(error?.message, JSON.stringify(values)).toBe("directory_field_forbidden");
      expect(error?.code).toBe("42501");
    }
    // Ni el estado ni la foto fija (solo cambian con las RPC).
    const { error } = await professional().from("directory_profiles").update({ status: "published" } as never).eq("id", ANA_PROFILE).select("id");
    expect(error?.code).toBe("42501");
  });

  it("no gestiona sedes, servicios ni horario del perfil", async () => {
    const p = professional();
    expect((await p.rpc("directory_set_profile_locations", { p_profile_id: ANA_PROFILE, p_items: [] })).error?.code).toBe("42501");
    expect((await p.rpc("directory_set_profile_services", { p_profile_id: ANA_PROFILE, p_items: [] })).error?.code).toBe("42501");
    expect((await p.rpc("directory_set_office_hours", { p_profile_id: ANA_PROFILE, p_hours: [] })).error?.code).toBe("42501");
    expect((await insertPhoto(p, { locationId: LOCATION })).error?.code).toBe("42501");
  });

  it("sube su retrato y publica o retira SU perfil (decisión: el profesional puede publicar el suyo)", async () => {
    const p = professional();
    const { data: photo, error } = await insertPhoto(p, { profileId: ANA_PROFILE }, "Retrato de Ana Ruiz");
    expect(error).toBeNull();
    expect((await p.from("directory_profiles").update({ portrait_photo_id: (photo as { id: string }).id }).eq("id", ANA_PROFILE).select("id")).error).toBeNull();
    expect((await p.rpc("directory_publish", { p_profile_id: ANA_PROFILE })).error).toBeNull();
    expect(getDemoStore().directory_profiles.find((d) => d.id === ANA_PROFILE)?.status).toBe("published");
    expect((await p.rpc("directory_withdraw", { p_profile_id: ANA_PROFILE })).error).toBeNull();
    expect(getDemoStore().directory_profiles.find((d) => d.id === ANA_PROFILE)?.status).toBe("withdrawn");
  });

  it("no ve ni publica el perfil de otra persona", async () => {
    const { data: salas } = await admin().rpc("directory_create_profile", { p_professional_id: P_SALAS });
    const p = professional();
    expect((await p.from("directory_profiles").select("id").eq("id", salas as string)).data).toEqual([]);
    expect((await p.rpc("directory_publish", { p_profile_id: salas as string })).error?.code).toBe("42501");
    expect((await p.rpc("directory_withdraw", { p_profile_id: salas as string })).error?.code).toBe("42501");
    expect((await p.rpc("directory_create_profile", { p_professional_id: P_SALAS })).error?.code).toBe("42501");
  });
});

describe("Administración y reglas de publicación", () => {
  it("no publica sin retrato (obligatorio)", async () => {
    const { error } = await admin().rpc("directory_publish", { p_profile_id: ANA_PROFILE });
    expect(error?.message).toBe("directory_not_ready");
    expect(error?.details).toBe("missing_portrait");
  });

  it("el slug es estable: no cambia solo con el nombre y se fija al publicar", async () => {
    const a = admin();
    await a.from("directory_profiles").update({ given_names: "Ana María" }).eq("id", ANA_PROFILE);
    expect(getDemoStore().directory_profiles.find((d) => d.id === ANA_PROFILE)?.slug).toBe("ana-ruiz-demo");
    const { data: photo } = await insertPhoto(a, { profileId: ANA_PROFILE });
    await a.from("directory_profiles").update({ portrait_photo_id: (photo as { id: string }).id }).eq("id", ANA_PROFILE);
    await a.rpc("directory_publish", { p_profile_id: ANA_PROFILE });
    const { error } = await a.from("directory_profiles").update({ slug: "ana-maria-ruiz" }).eq("id", ANA_PROFILE).select("id");
    expect(error?.message).toBe("directory_slug_locked");
  });

  it("borrar una foto la quita de inmediato de la foto fija publicada; el retrato publicado no se quita", async () => {
    const a = admin();
    const { data: portrait } = await insertPhoto(a, { profileId: ANA_PROFILE }, "Retrato de Ana Ruiz");
    const { data: gallery } = await insertPhoto(a, { locationId: LOCATION }, "Sala de espera con sillas");
    await a.from("directory_profiles").update({ portrait_photo_id: (portrait as { id: string }).id }).eq("id", ANA_PROFILE);
    await a.rpc("directory_publish", { p_profile_id: ANA_PROFILE });
    const snapshot = () => getDemoStore().directory_profiles.find((d) => d.id === ANA_PROFILE)?.published_snapshot;
    const galleryPath = (gallery as { public_path: string }).public_path;
    expect(snapshotPhotoPaths(snapshot())).toContain(galleryPath);

    expect((await a.from("directory_photos").delete().eq("id", (gallery as { id: string }).id)).error).toBeNull();
    expect(snapshotPhotoPaths(snapshot())).not.toContain(galleryPath);

    const { error } = await a.from("directory_photos").delete().eq("id", (portrait as { id: string }).id);
    expect(error?.message).toBe("directory_portrait_required");
  });

  it("hasta 8 fotos por sede y una sede publicada no se borra", async () => {
    const a = admin();
    for (let i = 0; i < 8; i++) expect((await insertPhoto(a, { locationId: LOCATION })).error).toBeNull();
    expect((await insertPhoto(a, { locationId: LOCATION })).error?.message).toBe("directory_photo_limit");

    const { data: portrait } = await insertPhoto(a, { profileId: ANA_PROFILE });
    await a.from("directory_profiles").update({ portrait_photo_id: (portrait as { id: string }).id }).eq("id", ANA_PROFILE);
    await a.rpc("directory_publish", { p_profile_id: ANA_PROFILE });
    expect((await a.from("directory_locations").delete().eq("id", LOCATION)).error?.message).toBe("directory_location_in_use");
  });
});
