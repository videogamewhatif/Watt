// Directorio público contra PostgreSQL real: RLS por rol, publicación, lectura
// pública con token, contrato, fotos y equivalencia con el armado en TypeScript.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { SPECIALTIES } from "../../src/features/directory/catalog";
import { keysOutsideContract, toPublicProfessional } from "../../src/features/directory/contract";
import { draftKey, publicId, publicPath, slugBase } from "../../src/features/directory/ids";
import { buildSnapshot, type SnapshotInput } from "../../src/features/directory/snapshot";
import { buildFixture, expectPgError, type Fixture, freshDatabase, type Session, type TestDb } from "./helpers";

const TOKEN = `wdt_${"5a".repeat(24)}`;
const MEDIA = "https://media.wattalis.mx";

let db: TestDb;
let f: Fixture;
let profileId: string;
let roma: string;
let sur: string;
let portraitId: string;
let galleryPhotoId: string;
let galleryPath: string;

type Row = Record<string, unknown>;
const hex = () => crypto.randomUUID().replaceAll("-", "");

async function insertPhoto(s: Session, org: string, owner: { profileId: string } | { locationId: string }, extra: Row = {}) {
  const t = hex();
  return s.one<{ id: string; public_path: string }>(
    `insert into public.directory_photos (organization_id, profile_id, location_id, storage_key, public_path, alt, caption, width, height, bytes, consent_confirmed)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1000, true) returning id, public_path`,
    [
      org,
      "profileId" in owner ? owner.profileId : null,
      "locationId" in owner ? owner.locationId : null,
      draftKey(org, t),
      publicPath(owner, t),
      extra.alt ?? "Foto de prueba válida",
      extra.caption ?? null,
      extra.width ?? 1600,
      extra.height ?? 1200,
    ],
  );
}

/** Lectura pública como la hace la API: rol anon, sin sesión de usuario. */
const readPublic = (token: string, slug: string | null = null) =>
  db.as(null, (s) => s.query<{ organization_id: string; profile: Row; published_at: Date }>(`select * from public.directory_published_profiles($1, $2)`, [token, slug]));

beforeAll(async () => {
  db = await freshDatabase();
  f = await buildFixture(db);
  await db.sql(`insert into private.directory_api_tokens (token_hash) values ($1)`, [createHash("sha256").update(TOKEN).digest("hex")]);

  await db.as(f.users.clinicAdmin, async (s) => {
    const insertLocation = (name: string, phone: string | null, lat: number | null, lng: number | null) =>
      s.one<{ id: string }>(
        `insert into public.directory_locations (organization_id, name, street, neighborhood, municipality, city, state, postal_code, phone, latitude, longitude, wheelchair_accessible, parking)
         values ($1, $2, 'Calle Ejemplo 101, interior 3', 'Roma Norte', 'Cuauhtémoc', 'Ciudad de México', 'Ciudad de México', '06700', $3, $4, $5, true, false) returning id`,
        [f.clinicId, name, phone, lat, lng],
      );
    roma = (await insertLocation("Consultorio Roma", "55 0000 0101", 19.4195, -99.1617)).id;
    await s.query(`update public.directory_locations set reference = 'Frente al parque' where id = $1`, [roma]);
    await s.query(`update public.services set price = 850, description = 'Valoración y plan de tratamiento.' where id = $1`, [f.clinic.consultaId]);
    sur = (await insertLocation("Consultorio Sur", null, null, null)).id;
    profileId = (await s.one<{ id: string }>(`select public.directory_create_profile($1) as id`, [f.clinic.ruizId])).id;
    await s.query(
      `update public.directory_profiles set given_names = 'Ana Lucía', family_names = 'Ruiz Peralta', professional_title = 'Médica general',
         specialty_slugs = array['pediatria', 'medicina-general', 'ortodoncia'], summary = 'Consulta para toda la familia.',
         modalities = array['en-linea', 'presencial'], payment_methods = array['tarjeta', 'efectivo'], issues_invoice = true,
         languages = array['Español', 'Inglés']
       where id = $1`,
      [profileId],
    );
    await s.query(`select public.directory_set_profile_locations($1, $2::jsonb)`, [
      profileId,
      JSON.stringify([
        { location_id: roma, show_hours: true },
        { location_id: sur, show_hours: false },
      ]),
    ]);
    await s.query(`select public.directory_set_profile_services($1, $2::jsonb)`, [profileId, JSON.stringify([{ service_id: f.clinic.consultaId, show_price: true, location_ids: [roma] }])]);
    await s.query(`select public.directory_set_office_hours($1, $2::jsonb)`, [
      profileId,
      JSON.stringify([
        { location_id: roma, weekday: 1, opens: "16:00", closes: "20:00" },
        { location_id: roma, weekday: 1, opens: "09:00", closes: "14:00" },
        { location_id: sur, weekday: 2, opens: "10:00", closes: "12:00" },
      ]),
    ]);
    portraitId = (await insertPhoto(s, f.clinicId, { profileId }, { alt: "Retrato de Ana Lucía Ruiz Peralta", width: 800, height: 800 })).id;
    await s.query(`update public.directory_profiles set portrait_photo_id = $2 where id = $1`, [profileId, portraitId]);
    const gallery = await insertPhoto(s, f.clinicId, { locationId: roma }, { alt: "Recepción con mostrador y área de registro", caption: "Recepción" });
    galleryPhotoId = gallery.id;
    galleryPath = gallery.public_path;
  });
});

describe("Recepción no tiene acceso", () => {
  it("no ve perfiles, sedes, fotos ni horarios", async () => {
    await db.as(f.users.reception, async (s) => {
      for (const table of ["directory_profiles", "directory_locations", "directory_photos", "directory_profile_locations", "directory_profile_services", "directory_office_hours"]) {
        expect(await s.query(`select * from public.${table}`), table).toHaveLength(0);
      }
    });
  });

  it("no consulta, crea, publica ni retira", async () => {
    for (const sql of [
      `select public.directory_profile_check('${profileId}')`,
      `select public.directory_publish('${profileId}')`,
      `select public.directory_withdraw('${profileId}')`,
      `select public.directory_create_profile('${f.clinic.salasId}')`,
      `select * from public.directory_media_state('${f.clinicId}')`,
      `insert into public.directory_locations (organization_id, name, municipality, city, state) values ('${f.clinicId}', 'Otra', 'Coyoacán', 'CDMX', 'Ciudad de México')`,
    ]) {
      const error = await expectPgError(db.as(f.users.reception, (s) => s.query(sql)));
      expect(error.code, sql).toBe("42501");
    }
  });
});

describe("Profesional", () => {
  it("edita biografía, formación, trayectoria e idiomas de SU perfil", async () => {
    await db.as(f.users.drRuiz, async (s) => {
      const rows = await s.query(
        `update public.directory_profiles set bio = 'Atiendo desde 2012.', education = array['Médica cirujana, UNAM'], experience = array['Consulta externa'] where id = $1 returning id`,
        [profileId],
      );
      expect(rows).toHaveLength(1);
    });
  });

  it("no cambia lo que solo edita Administración ni el estado", async () => {
    for (const set of ["given_names = 'Otra'", "summary = 'Otro'", "specialty_slugs = array['pediatria']", "insurers = array['X']", "slug = 'otro-slug'"]) {
      const error = await expectPgError(db.as(f.users.drRuiz, (s) => s.query(`update public.directory_profiles set ${set} where id = $1`, [profileId])));
      expect(error.code, set).toBe("42501");
      expect(error.message, set).toBe("directory_field_forbidden");
    }
    const error = await expectPgError(db.as(f.users.drRuiz, (s) => s.query(`update public.directory_profiles set status = 'published' where id = $1`, [profileId])));
    expect(error.code).toBe("42501"); // privilegio por columna
  });

  it("no gestiona sedes, servicios, horario ni fotos de instalaciones", async () => {
    for (const sql of [
      `select public.directory_set_profile_locations('${profileId}', '[]'::jsonb)`,
      `select public.directory_set_profile_services('${profileId}', '[]'::jsonb)`,
      `select public.directory_set_office_hours('${profileId}', '[]'::jsonb)`,
      `update public.directory_locations set name = 'Cambio' where id = '${roma}'`,
    ]) {
      const result = db.as(f.users.drRuiz, (s) => s.query(sql + (sql.startsWith("update") ? " returning id" : "")));
      if (sql.startsWith("update")) expect(await result, sql).toHaveLength(0);
      else expect((await expectPgError(result)).code, sql).toBe("42501");
    }
    const error = await expectPgError(db.as(f.users.drRuiz, (s) => insertPhoto(s, f.clinicId, { locationId: roma })));
    expect(error.code).toBe("42501");
  });

  it("no ve ni publica el perfil de otra persona", async () => {
    const salasProfile = await db.as(f.users.clinicAdmin, async (s) => (await s.one<{ id: string }>(`select public.directory_create_profile($1) as id`, [f.clinic.salasId])).id);
    await db.as(f.users.drRuiz, async (s) => {
      expect(await s.query(`select id from public.directory_profiles where id = $1`, [salasProfile])).toHaveLength(0);
    });
    for (const fn of ["directory_publish", "directory_withdraw", "directory_profile_check"]) {
      const error = await expectPgError(db.as(f.users.drRuiz, (s) => s.query(`select public.${fn}($1)`, [salasProfile])));
      expect(error.code, fn).toBe("42501");
    }
  });
});

describe("Lectura pública (directory_published_profiles)", () => {
  it("rechaza un token no registrado", async () => {
    for (const token of ["", "otro-token", TOKEN.toUpperCase()]) {
      const error = await expectPgError(readPublic(token));
      expect(error.code).toBe("28000");
      expect(error.message).toBe("directory_token_invalid");
    }
  });

  it("un borrador no aparece, ni por slug", async () => {
    expect(await readPublic(TOKEN)).toHaveLength(0);
    const slug = (await db.one<{ slug: string }>(`select slug from public.directory_profiles where id = $1`, [profileId])).slug;
    expect(await readPublic(TOKEN, slug)).toHaveLength(0);
  });

  it("el propio profesional publica su perfil y aparece con solo claves del contrato", async () => {
    await db.as(f.users.drRuiz, (s) => s.query(`select public.directory_publish($1)`, [profileId]));
    const rows = await readPublic(TOKEN);
    expect(rows).toHaveLength(1);
    const raw = rows[0].profile;
    expect(keysOutsideContract(raw)).toEqual([]);
    expect(JSON.stringify(raw)).not.toContain("null");
    const pub = toPublicProfessional(raw, MEDIA)!;
    expect(pub).not.toBeNull();
    expect(keysOutsideContract(pub)).toEqual([]);
    expect(pub).toMatchObject({ id: publicId("prof", profileId), status: "published", isDemo: false, areaId: "atencion-medica", publicName: "Ana Lucía Ruiz Peralta", sortName: "Ruiz Peralta, Ana Lucía" });
    // La especialidad de otra área (ortodoncia) no se publica.
    expect(pub.specialtySlugs).toEqual(["pediatria", "medicina-general"]);
    expect(pub.modalities).toEqual(["presencial", "en-linea"]);
    expect(pub.paymentMethods).toEqual(["efectivo", "tarjeta"]);
    // Opcionales no aprobados u omitidos.
    for (const key of ["licenseNumber", "insurers"]) expect(key in pub, key).toBe(false);
    const [r, s2] = pub.locations;
    expect(r.phone).toBe("5500000101");
    expect(r.latitude).toBe(19.4195);
    expect("latitude" in s2 || "phone" in s2 || "photos" in s2 || "reference" in s2).toBe(false);
    expect(pub.services).toEqual([
      { id: publicId("srv", f.clinic.consultaId), name: "Consulta general", description: "Valoración y plan de tratamiento.", durationMinutes: 30, priceMXN: 850, locationIds: [publicId("sede", roma)] },
    ]);
    expect(r.reference).toBe("Frente al parque");
    expect(r.photos).toEqual([{ src: `${MEDIA}/publico/${galleryPath}`, alt: "Recepción con mostrador y área de registro", width: 1600, height: 1200, illustrative: false, caption: "Recepción" }]);
    expect(pub.officeHours).toEqual([
      { locationId: publicId("sede", roma), day: 1, opens: "09:00", closes: "14:00" },
      { locationId: publicId("sede", roma), day: 1, opens: "16:00", closes: "20:00" },
    ]);
    expect(pub.photo).toEqual({ src: `${MEDIA}/publico/p/${publicId("prof", profileId)}/${pub.photo!.src.split("/").pop()}`, alt: "Retrato de Ana Lucía Ruiz Peralta", width: 800, height: 800, illustrative: false });
    // Nada interno.
    const text = JSON.stringify(raw);
    for (const leak of [profileId, f.clinicId, f.clinic.ruizId, "ana.ruiz@", "Paciente", "borradores/"]) expect(text).not.toContain(leak);
  });

  it("genera el JSON real de un perfil de prueba (docs/ejemplo-perfil-publico.json con WRITE_DIRECTORY_EXAMPLE=1)", async () => {
    const [row] = await readPublic(TOKEN);
    const example = toPublicProfessional(row.profile, MEDIA);
    expect(example).not.toBeNull();
    if (process.env.WRITE_DIRECTORY_EXAMPLE === "1") {
      await writeFile(new URL("../../docs/ejemplo-perfil-publico.json", import.meta.url), `${JSON.stringify(example, null, 2)}\n`);
    }
  });

  it("el armado en TypeScript (modo de prueba) da exactamente la misma foto fija", async () => {
    const sql = (await db.one<{ s: Row }>(`select private.directory_build_snapshot($1) as s`, [profileId])).s;
    const profile = await db.one(`select * from public.directory_profiles where id = $1`, [profileId]);
    const professional = await db.one(`select professional_type, active from public.professionals where id = $1`, [f.clinic.ruizId]);
    const links = await db.sql(
      `select pl.*, to_jsonb(l) as location from public.directory_profile_locations pl join public.directory_locations l on l.id = pl.location_id where pl.profile_id = $1`,
      [profileId],
    );
    const photos = await db.sql(`select * from public.directory_photos where organization_id = $1`, [f.clinicId]);
    const services = await db.sql(
      `select ps.*, to_jsonb(s) as service, exists (select 1 from public.professional_services x where x.professional_id = $2 and x.service_id = ps.service_id) as offered
       from public.directory_profile_services ps join public.services s on s.id = ps.service_id where ps.profile_id = $1`,
      [profileId, f.clinic.ruizId],
    );
    const hours = await db.sql(`select * from public.directory_office_hours where profile_id = $1`, [profileId]);
    const ts = buildSnapshot({ profile, professional, links, photos, services, hours } as unknown as SnapshotInput);
    expect(ts).toEqual(sql);
  });

  it("retirar lo saca de inmediato, también por slug; volver a publicar conserva el slug", async () => {
    const slug = (await db.one<{ slug: string }>(`select slug from public.directory_profiles where id = $1`, [profileId])).slug;
    await db.as(f.users.clinicAdmin, (s) => s.query(`select public.directory_withdraw($1)`, [profileId]));
    expect(await readPublic(TOKEN)).toHaveLength(0);
    expect(await readPublic(TOKEN, slug)).toHaveLength(0);
    expect((await db.one(`select status, published_snapshot from public.directory_profiles where id = $1`, [profileId])).published_snapshot).toBeNull();
    await db.as(f.users.clinicAdmin, (s) => s.query(`select public.directory_publish($1)`, [profileId]));
    expect(await readPublic(TOKEN, slug)).toHaveLength(1);
  });

  it("un token revocado deja de funcionar", async () => {
    const other = `wdt_${"7c".repeat(24)}`;
    await db.sql(`insert into private.directory_api_tokens (token_hash, revoked_at) values ($1, now())`, [createHash("sha256").update(other).digest("hex")]);
    expect((await expectPgError(readPublic(other))).code).toBe("28000");
  });

  it("no entrega perfiles de profesionales desactivados", async () => {
    await db.as(f.users.clinicAdmin, (s) => s.query(`update public.professionals set active = false where id = $1`, [f.clinic.ruizId]));
    expect(await readPublic(TOKEN)).toHaveLength(0);
    await db.as(f.users.clinicAdmin, (s) => s.query(`update public.professionals set active = true where id = $1`, [f.clinic.ruizId]));
    expect(await readPublic(TOKEN)).toHaveLength(1);
  });
});

describe("Reglas de publicación", () => {
  it("sin retrato no se publica (obligatorio)", async () => {
    const id = await db.as(f.users.drHerrera, async (s) => (await s.one<{ id: string }>(`select public.directory_create_profile($1) as id`, [f.indep.professionalId])).id);
    const error = await expectPgError(db.as(f.users.drHerrera, (s) => s.query(`select public.directory_publish($1)`, [id])));
    expect(error.message).toBe("directory_not_ready");
    expect(error.detail).toBe("missing_names,missing_portrait,missing_location");
  });

  it("slug único y legible, y fijo después de publicar", async () => {
    const dup = await db.as(f.users.clinicAdmin, async (s) => {
      const p = await s.one<{ id: string }>(`insert into public.professionals (organization_id, display_name, professional_type) values ($1, 'Dra. Ana Ruiz', 'medico') returning id`, [f.clinicId]);
      return (await s.one<{ id: string }>(`select public.directory_create_profile($1) as id`, [p.id])).id;
    });
    const slugs = await db.sql<{ slug: string }>(`select slug from public.directory_profiles where id in ($1, $2) order by created_at`, [profileId, dup]);
    expect(slugs.map((r) => r.slug)).toEqual(["ana-ruiz", "ana-ruiz-2"]);
    const error = await expectPgError(db.as(f.users.clinicAdmin, (s) => s.query(`update public.directory_profiles set slug = 'ana-lucia-ruiz' where id = $1`, [profileId])));
    expect(error.message).toBe("directory_slug_locked");
    // Antes de publicar, Administración sí puede elegirlo.
    await db.as(f.users.clinicAdmin, (s) => s.query(`update public.directory_profiles set slug = 'ana-ruiz-consultorio-sur' where id = $1`, [dup]));
  });

  it("borrar una foto la quita de inmediato de lo publicado; el retrato publicado no se puede quitar", async () => {
    const before = (await readPublic(TOKEN))[0].profile as { locations: { photos?: { src: string }[] }[] };
    expect(before.locations[0].photos?.map((p) => p.src)).toEqual([galleryPath]);
    await db.as(f.users.clinicAdmin, (s) => s.query(`delete from public.directory_photos where id = $1`, [galleryPhotoId]));
    const after = (await readPublic(TOKEN))[0].profile as { locations: Row[] };
    expect("photos" in after.locations[0]).toBe(false);
    expect(JSON.stringify(after)).not.toContain(galleryPath);
    const error = await expectPgError(db.as(f.users.clinicAdmin, (s) => s.query(`delete from public.directory_photos where id = $1`, [portraitId])));
    expect(error.message).toBe("directory_portrait_required");
  });

  it("hasta 8 fotos por sede, con texto alternativo y consentimiento", async () => {
    await db.as(f.users.clinicAdmin, async (s) => {
      for (let i = 0; i < 8; i++) await insertPhoto(s, f.clinicId, { locationId: sur });
    });
    expect((await expectPgError(db.as(f.users.clinicAdmin, (s) => insertPhoto(s, f.clinicId, { locationId: sur })))).message).toBe("directory_photo_limit");
    expect((await expectPgError(db.as(f.users.clinicAdmin, (s) => insertPhoto(s, f.clinicId, { locationId: roma }, { alt: "  " })))).code).toBe("23514");
    const t = hex();
    const noConsent = db.as(f.users.clinicAdmin, (s) =>
      s.query(
        `insert into public.directory_photos (organization_id, location_id, storage_key, public_path, alt, width, height, bytes, consent_confirmed)
         values ($1, $2, $3, $4, 'Sala de espera', 100, 100, 10, false)`,
        [f.clinicId, roma, draftKey(f.clinicId, t), publicPath({ locationId: roma }, t)],
      ),
    );
    expect((await expectPgError(noConsent)).code).toBe("23514");
  });

  it("una sede que aparece en un perfil publicado no se borra", async () => {
    const error = await expectPgError(db.as(f.users.clinicAdmin, (s) => s.query(`delete from public.directory_locations where id = $1`, [roma])));
    expect(error.message).toBe("directory_location_in_use");
  });

  it("el horario de atención no admite bloques traslapados ni invertidos", async () => {
    const overlap = await expectPgError(
      db.as(f.users.clinicAdmin, (s) =>
        s.query(`select public.directory_set_office_hours($1, $2::jsonb)`, [
          profileId,
          JSON.stringify([
            { location_id: roma, weekday: 3, opens: "09:00", closes: "12:00" },
            { location_id: roma, weekday: 3, opens: "11:00", closes: "13:00" },
          ]),
        ]),
      ),
    );
    expect(overlap.code).toBe("23P01");
    const inverted = await expectPgError(
      db.as(f.users.clinicAdmin, (s) =>
        s.query(`select public.directory_set_office_hours($1, $2::jsonb)`, [profileId, JSON.stringify([{ location_id: roma, weekday: 3, opens: "12:00", closes: "09:00" }])]),
      ),
    );
    expect(inverted.code).toBe("23514");
  });

  it("aislamiento: no se usan sedes ni perfiles de otra organización", async () => {
    const indepProfile = (await db.one<{ id: string }>(`select id from public.directory_profiles where professional_id = $1`, [f.indep.professionalId])).id;
    const crossLink = await expectPgError(
      db.as(f.users.drHerrera, (s) => s.query(`select public.directory_set_profile_locations($1, $2::jsonb)`, [indepProfile, JSON.stringify([{ location_id: roma, show_hours: true }])])),
    );
    expect(["23503", "42501"]).toContain(crossLink.code);
    const foreign = await expectPgError(db.as(f.users.drHerrera, (s) => s.query(`select public.directory_publish($1)`, [profileId])));
    expect(foreign.code).toBe("42501");
    await db.as(f.users.drHerrera, async (s) => {
      expect(await s.query(`select id from public.directory_locations where organization_id = $1`, [f.clinicId])).toHaveLength(0);
    });
  });
});

describe("Fotos y origen de medios", () => {
  it("un retrato reemplazado sigue público hasta volver a publicar; después queda huérfano", async () => {
    const newPortrait = await db.as(f.users.drRuiz, async (s) => {
      const photo = await insertPhoto(s, f.clinicId, { profileId }, { alt: "Nuevo retrato de Ana Lucía", width: 800, height: 800 });
      await s.query(`update public.directory_profiles set portrait_photo_id = $2 where id = $1`, [profileId, photo.id]);
      return photo.id;
    });
    const state = async () =>
      new Map(
        (await db.as(f.users.drRuiz, (s) => s.query<{ id: string; wanted: boolean; orphan: boolean }>(`select * from public.directory_media_state($1)`, [f.clinicId]))).map((r) => [r.id, r]),
      );
    let s1 = await state();
    expect(s1.get(portraitId)).toMatchObject({ wanted: true, orphan: false });
    expect(s1.get(newPortrait)).toMatchObject({ wanted: false, orphan: false });

    await db.as(f.users.drRuiz, (s) => s.query(`select public.directory_publish($1)`, [profileId]));
    s1 = await state();
    expect(s1.get(portraitId)).toMatchObject({ wanted: false, orphan: true });
    expect(s1.get(newPortrait)).toMatchObject({ wanted: true });

    // La sincronización registra copias y borra huérfanos; ignora lo incoherente.
    await db.as(f.users.drRuiz, (s) => s.query(`select public.directory_media_mark($1, $2, $3, $4)`, [f.clinicId, [newPortrait], [newPortrait], [portraitId, newPortrait]]));
    const rows = await db.sql<{ id: string; public_copy: boolean }>(`select id, public_copy from public.directory_photos where id = any ($1)`, [[portraitId, newPortrait]]);
    expect(rows).toEqual([{ id: newPortrait, public_copy: true }]);
    portraitId = newPortrait;
  });
});

describe("Catálogo y equivalencias", () => {
  it("las especialidades de la base son las del sitio público", async () => {
    const rows = await db.sql<{ slug: string; area_id: string }>(`select slug, area_id from public.directory_specialties order by slug`);
    expect(rows).toEqual(SPECIALTIES.map((s) => ({ slug: s.slug, area_id: s.areaId })).sort((a, b) => a.slug.localeCompare(b.slug)));
  });

  it("ids públicos y slugs iguales en SQL y TypeScript", async () => {
    const id = crypto.randomUUID();
    const row = await db.one<{ prof: string; sede: string; srv: string }>(
      `select private.directory_public_id('prof', $1) as prof, private.directory_public_id('sede', $1) as sede, private.directory_public_id('srv', $1) as srv`,
      [id],
    );
    expect(row).toEqual({ prof: publicId("prof", id), sede: publicId("sede", id), srv: publicId("srv", id) });
    for (const name of ["Dra. Ana Lucía Ríos Peralta", "Lic. Daniela Soto", "Dr. José Ñúñez  Ávila", "C.D. María Pérez", "Ópt. Luis"]) {
      expect((await db.one<{ s: string }>(`select private.directory_slug_base($1) as s`, [name])).s, name).toBe(slugBase(name));
    }
  });

  it("todos los planes incluyen el perfil público", async () => {
    const rows = await db.sql<{ code: string }>(
      `select p.code from public.subscription_plans p
       where not exists (select 1 from public.plan_entitlements e where e.plan_id = p.id and e.feature_code = 'directory.profile' and e.enabled)`,
    );
    expect(rows).toEqual([]);
  });
});
