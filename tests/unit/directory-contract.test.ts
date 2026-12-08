// Contrato del directorio: solo claves permitidas, opcionales omitidos y URLs del origen de medios.
import { describe, expect, it } from "vitest";
import { ALLOWED_KEYS, keysOutsideContract, toPublicProfessional } from "@/features/directory/contract";
import { publicId, slugBase, uniqueSlug } from "@/features/directory/ids";
import { buildSnapshot, profileProblems, type SnapshotInput } from "@/features/directory/snapshot";
import type { DirectoryPhotoRow, DirectoryProfileRow, ServiceRow } from "@/lib/database.types";

const MEDIA = "https://media.wattalis.mx";
const ORG = "00000000-0000-4000-8000-0000000000aa";
const PROFILE = "00000000-0000-4000-8000-000000000001";
const LOC_A = "00000000-0000-4000-8000-0000000000a1";
const LOC_B = "00000000-0000-4000-8000-0000000000b1";
const T = "2027-01-15T10:00:00.000Z";
const token = (n: number) => n.toString(16).padStart(32, "0");

function profile(overrides: Partial<DirectoryProfileRow> = {}): DirectoryProfileRow {
  return {
    id: PROFILE,
    organization_id: ORG,
    professional_id: "00000000-0000-4000-8000-0000000000f1",
    slug: "ana-lucia-rios-peralta",
    status: "draft",
    given_names: "Ana Lucía",
    family_names: "Ríos Peralta",
    professional_title: "Psicóloga",
    specialty_slugs: ["terapia-de-pareja", "psicologia-clinica", "pediatria"],
    summary: "Acompañamiento psicológico para personas adultas y parejas.",
    bio: null,
    education: [],
    experience: [],
    languages: ["Español", "Inglés"],
    license_number: null,
    modalities: ["presencial", "en-linea"],
    payment_methods: ["efectivo", "tarjeta"],
    issues_invoice: true,
    insurers: [],
    portrait_photo_id: "00000000-0000-4000-8000-0000000000c1",
    published_snapshot: null,
    published_at: null,
    published_by: null,
    withdrawn_at: null,
    withdrawn_by: null,
    created_by: null,
    updated_by: null,
    created_at: T,
    updated_at: T,
    ...overrides,
  };
}

const location = (id: string, name: string) => ({
  id,
  organization_id: ORG,
  name,
  street: "Calle Ejemplo 101, interior 3",
  neighborhood: "Roma Norte",
  municipality: "Cuauhtémoc",
  city: "Ciudad de México",
  state: "Ciudad de México",
  postal_code: "06700",
  reference: null,
  phone: "5500000101",
  email: null,
  latitude: 19.4195,
  longitude: -99.1617,
  wheelchair_accessible: true,
  parking: false,
  created_by: null,
  created_at: T,
  updated_at: T,
});

const photo = (over: Partial<DirectoryPhotoRow>): DirectoryPhotoRow => ({
  id: "00000000-0000-4000-8000-0000000000c1",
  organization_id: ORG,
  profile_id: PROFILE,
  location_id: null,
  storage_key: `borradores/${ORG}/${token(1)}.webp`,
  public_path: `p/${publicId("prof", PROFILE)}/${token(1)}.webp`,
  alt: "Retrato de Ana Lucía Ríos Peralta",
  caption: null,
  width: 800,
  height: 800,
  bytes: 1000,
  sort_order: 0,
  consent_confirmed: true,
  public_copy: false,
  created_by: null,
  created_at: T,
  updated_at: T,
  ...over,
});

const service = (id: string, name: string, over: Partial<ServiceRow> = {}): ServiceRow => ({
  id,
  organization_id: ORG,
  name,
  duration_minutes: 50,
  description: null,
  active: true,
  price: 850,
  created_at: T,
  updated_at: T,
  ...over,
});

function input(over: Partial<SnapshotInput> = {}): SnapshotInput {
  const p = over.profile ?? profile();
  return {
    profile: p,
    professional: { professional_type: "psicologo", active: true },
    links: [
      { organization_id: ORG, profile_id: PROFILE, location_id: LOC_A, sort_order: 0, show_hours: true, location: location(LOC_A, "Consultorio Roma") },
      { organization_id: ORG, profile_id: PROFILE, location_id: LOC_B, sort_order: 1, show_hours: false, location: location(LOC_B, "Consultorio Sur") },
    ],
    photos: [
      photo({}),
      photo({
        id: "00000000-0000-4000-8000-0000000000c2",
        profile_id: null,
        location_id: LOC_A,
        storage_key: `borradores/${ORG}/${token(2)}.webp`,
        public_path: `s/${publicId("sede", LOC_A)}/${token(2)}.webp`,
        alt: "Recepción con mostrador",
        caption: "Recepción",
        width: 1600,
        height: 1200,
      }),
    ],
    services: [
      { organization_id: ORG, profile_id: PROFILE, service_id: "00000000-0000-4000-8000-0000000000d1", sort_order: 0, show_price: true, location_ids: [LOC_A], service: service("00000000-0000-4000-8000-0000000000d1", "Sesión individual"), offered: true },
      { organization_id: ORG, profile_id: PROFILE, service_id: "00000000-0000-4000-8000-0000000000d2", sort_order: 1, show_price: false, location_ids: [], service: service("00000000-0000-4000-8000-0000000000d2", "Terapia de pareja", { price: 1200 }), offered: true },
      { organization_id: ORG, profile_id: PROFILE, service_id: "00000000-0000-4000-8000-0000000000d3", sort_order: 2, show_price: true, location_ids: [], service: service("00000000-0000-4000-8000-0000000000d3", "Servicio desactivado", { active: false }), offered: true },
      { organization_id: ORG, profile_id: PROFILE, service_id: "00000000-0000-4000-8000-0000000000d4", sort_order: 3, show_price: true, location_ids: [], service: service("00000000-0000-4000-8000-0000000000d4", "Ya no lo ofrece"), offered: false },
    ],
    hours: [
      { id: "h1", organization_id: ORG, profile_id: PROFILE, location_id: LOC_A, weekday: 1, opens: "16:00:00", closes: "20:00:00" },
      { id: "h2", organization_id: ORG, profile_id: PROFILE, location_id: LOC_A, weekday: 1, opens: "09:00:00", closes: "14:00:00" },
      { id: "h3", organization_id: ORG, profile_id: PROFILE, location_id: LOC_B, weekday: 2, opens: "10:00:00", closes: "12:00:00" },
    ],
    ...over,
  };
}

describe("foto fija (buildSnapshot) + contrato", () => {
  const result = toPublicProfessional(buildSnapshot(input()), MEDIA)!;

  it("entrega solo claves del contrato en todos los niveles", () => {
    expect(result).not.toBeNull();
    expect(keysOutsideContract(result)).toEqual([]);
    expect(Object.keys(result).every((k) => (ALLOWED_KEYS.professional as readonly string[]).includes(k))).toBe(true);
    expect(result.status).toBe("published");
    expect(result.isDemo).toBe(false);
    expect(result.publicName).toBe("Ana Lucía Ríos Peralta");
    expect(result.sortName).toBe("Ríos Peralta, Ana Lucía");
    expect(result.areaId).toBe("psicologia");
    expect(result.id).toBe(publicId("prof", PROFILE));
    expect(result.id).not.toContain(PROFILE);
  });

  it("omite los opcionales vacíos o no aprobados (no los manda como null)", () => {
    for (const key of ["bio", "education", "experience", "licenseNumber", "insurers"]) {
      expect(key in result, key).toBe(false);
    }
    expect(JSON.stringify(result)).not.toContain("null");
    const [roma, sur] = result.locations;
    expect("reference" in roma).toBe(false);
    expect("email" in roma).toBe(false);
    expect("photos" in sur).toBe(false);
    // Precio no aprobado: el servicio sale sin priceMXN.
    const pareja = result.services.find((s) => s.name === "Terapia de pareja")!;
    expect("priceMXN" in pareja).toBe(false);
    expect(result.services.find((s) => s.name === "Sesión individual")!.priceMXN).toBe(850);
  });

  it("no publica servicios desactivados ni los que el profesional ya no ofrece", () => {
    expect(result.services.map((s) => s.name)).toEqual(["Sesión individual", "Terapia de pareja"]);
    expect(result.services[0].locationIds).toEqual([publicId("sede", LOC_A)]);
    expect(result.services[1].locationIds).toEqual([publicId("sede", LOC_A), publicId("sede", LOC_B)]);
  });

  it("horario solo de las sedes que lo muestran, ordenado y en HH:MM", () => {
    expect(result.officeHours).toEqual([
      { locationId: publicId("sede", LOC_A), day: 1, opens: "09:00", closes: "14:00" },
      { locationId: publicId("sede", LOC_A), day: 1, opens: "16:00", closes: "20:00" },
    ]);
  });

  it("especialidades del catálogo del área, en el orden elegido", () => {
    expect(result.specialtySlugs).toEqual(["terapia-de-pareja", "psicologia-clinica"]);
  });

  it("fotos con URL https absoluta del origen de medios, alt, tamaño real y pie", () => {
    expect(result.photo).toEqual({
      src: `${MEDIA}/publico/p/${publicId("prof", PROFILE)}/${token(1)}.webp`,
      alt: "Retrato de Ana Lucía Ríos Peralta",
      width: 800,
      height: 800,
      illustrative: false,
    });
    expect(result.locations[0].photos).toEqual([
      { src: `${MEDIA}/publico/s/${publicId("sede", LOC_A)}/${token(2)}.webp`, alt: "Recepción con mostrador", width: 1600, height: 1200, illustrative: false, caption: "Recepción" },
    ]);
  });
});

describe("toPublicProfessional como última barrera", () => {
  const valid = buildSnapshot(input());

  it("descarta cualquier clave ajena, aunque llegue en la foto fija", () => {
    const tampered = {
      ...valid,
      organizationId: ORG,
      patients: [{ name: "Paciente" }],
      internalNotes: "nota",
      userEmail: "persona@correo.test",
      status: "draft",
      isDemo: true,
      locations: (valid.locations as Record<string, unknown>[]).map((l) => ({ ...l, internalId: LOC_A, photos: [{ ...((l.photos as object[] | undefined)?.[0] ?? {}), storage_key: "borradores/x" }] })),
      services: (valid.services as Record<string, unknown>[]).map((s) => ({ ...s, cost: 10, chargesCount: 3 })),
      officeHours: [...(valid.officeHours as object[]), { locationId: "sede_000000000000", day: 1, opens: "09:00", closes: "10:00", availability: true }],
    };
    expect(keysOutsideContract(tampered).length).toBeGreaterThan(0);
    const clean = toPublicProfessional(tampered, MEDIA)!;
    expect(keysOutsideContract(clean)).toEqual([]);
    expect(clean.status).toBe("published");
    expect(clean.isDemo).toBe(false);
    expect(JSON.stringify(clean)).not.toMatch(/Paciente|persona@correo|borradores|internal/);
  });

  it("rechaza fotos fuera del origen de medios o sin texto alternativo", () => {
    const bad = { ...valid, photo: { src: "https://otro-sitio.test/a.webp", alt: "x", width: 1, height: 1 } };
    expect("photo" in toPublicProfessional(bad, MEDIA)!).toBe(false);
    const noAlt = { ...valid, photo: { ...(valid.photo as object), alt: "" } };
    expect("photo" in toPublicProfessional(noAlt, MEDIA)!).toBe(false);
  });

  it("no entrega perfiles sin sede, sin nombre o sin área", () => {
    expect(toPublicProfessional({ ...valid, locations: [] }, MEDIA)).toBeNull();
    expect(toPublicProfessional({ ...valid, publicName: "" }, MEDIA)).toBeNull();
    expect(toPublicProfessional({ ...valid, areaId: "veterinaria" }, MEDIA)).toBeNull();
  });
});

describe("requisitos para publicar", () => {
  it("retrato obligatorio, nombre, área y al menos una sede", () => {
    expect(profileProblems(input())).toEqual([]);
    expect(profileProblems(input({ profile: profile({ portrait_photo_id: null }) }))).toEqual(["missing_portrait"]);
    expect(profileProblems({ ...input({ profile: profile({ family_names: "" }) }), links: [] })).toEqual(["missing_names", "missing_location"]);
    expect(profileProblems({ ...input(), professional: { professional_type: "otro", active: false } })).toEqual(["unsupported_area", "professional_inactive"]);
  });
});

describe("slug e identificadores públicos", () => {
  it("slug legible, sin acentos ni tratamientos", () => {
    expect(slugBase("Dra. Ana Lucía Ríos Peralta")).toBe("ana-lucia-rios-peralta");
    expect(slugBase("Lic. Daniela Soto")).toBe("daniela-soto");
    expect(slugBase("Dr. José Ñúñez")).toBe("jose-nunez");
  });

  it("único: agrega un número si ya existe", () => {
    const taken = new Set(["ana-ruiz", "ana-ruiz-2"]);
    expect(uniqueSlug("ana-ruiz", (s) => taken.has(s))).toBe("ana-ruiz-3");
    expect(uniqueSlug("al", () => false)).toBe("perfil-al");
  });

  it("ids públicos estables que no revelan el UUID", () => {
    expect(publicId("prof", PROFILE)).toBe(publicId("prof", PROFILE));
    expect(publicId("prof", PROFILE)).toMatch(/^prof_[0-9a-f]{12}$/);
    expect(publicId("sede", PROFILE)).not.toBe(publicId("prof", PROFILE).replace("prof", "sede"));
  });
});
