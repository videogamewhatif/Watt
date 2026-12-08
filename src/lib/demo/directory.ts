// Directorio público en el modo de prueba: equivalentes en memoria de las
// políticas RLS, los triggers y las RPC de 20261207090000_public_directory.sql.
// La garantía real sigue siendo la base de datos.
import { canonical, MAX_LOCATION_PHOTOS, MODALITIES, PAYMENT_METHODS, SPECIALTIES } from "@/features/directory/catalog";
import { publicId, SLUG_RE, slugBase, uniqueSlug } from "@/features/directory/ids";
import { buildSnapshot, profileProblems, type SnapshotInput, snapshotPhotoPaths } from "@/features/directory/snapshot";
import type { DemoStore, Row } from "./data";

type DbError = { message: string; code: string; details: string | null; hint: string | null };
type Result = { data: unknown; error: DbError | null };
const err = (message: string, code = "P0001", details: string | null = null): DbError => ({ message, code, details, hint: null });
const fail = (message: string, code = "P0001", details: string | null = null): Result => ({ data: null, error: err(message, code, details) });

export const DIRECTORY_TABLES = [
  "directory_specialties",
  "directory_locations",
  "directory_profiles",
  "directory_photos",
  "directory_profile_locations",
  "directory_profile_services",
  "directory_office_hours",
] as const;
export type DirectoryTable = (typeof DIRECTORY_TABLES)[number];

export function isDirectoryTable(table: string): table is DirectoryTable {
  return (DIRECTORY_TABLES as readonly string[]).includes(table);
}

/** Lo que necesita el directorio del visor del cliente en memoria. */
export type DirectoryViewer = { db: DemoStore; uid: string; admin: Set<string>; ownProfessionals: Set<string> };

function ownProfileIds(v: DirectoryViewer) {
  return new Set(v.db.directory_profiles.filter((d) => v.ownProfessionals.has(d.professional_id)).map((d) => d.id));
}
function ownProfessionalOrgs(v: DirectoryViewer) {
  return new Set(v.db.professionals.filter((p) => v.ownProfessionals.has(p.id)).map((p) => p.organization_id));
}
function canManageProfile(v: DirectoryViewer, profile: Row | undefined) {
  return Boolean(profile && (v.admin.has(profile.organization_id) || v.ownProfessionals.has(profile.professional_id)));
}

// ---------------------------------------------------------------------------
// RLS
// ---------------------------------------------------------------------------
export function directoryCanSee(v: DirectoryViewer, table: DirectoryTable, r: Row): boolean {
  const org = r.organization_id;
  switch (table) {
    case "directory_specialties":
      return true;
    case "directory_locations":
      return v.admin.has(org) || ownProfessionalOrgs(v).has(org);
    case "directory_profiles":
      return v.admin.has(org) || v.ownProfessionals.has(r.professional_id);
    case "directory_photos":
      return v.admin.has(org) || (r.location_id != null && ownProfessionalOrgs(v).has(org)) || ownProfileIds(v).has(r.profile_id);
    case "directory_profile_locations":
    case "directory_profile_services":
    case "directory_office_hours":
      return v.admin.has(org) || ownProfileIds(v).has(r.profile_id);
  }
}

export function directoryCanWrite(v: DirectoryViewer, table: DirectoryTable, op: "insert" | "update" | "delete", r: Row): boolean {
  const org = r.organization_id;
  switch (table) {
    case "directory_specialties":
      return false;
    case "directory_locations":
      return v.admin.has(org);
    case "directory_profiles":
      // Se crean con directory_create_profile(); nunca se borran desde la app.
      return op === "update" && (v.admin.has(org) || v.ownProfessionals.has(r.professional_id));
    case "directory_photos":
      return v.admin.has(org) || (r.profile_id != null && ownProfileIds(v).has(r.profile_id));
    case "directory_profile_locations":
    case "directory_profile_services":
    case "directory_office_hours":
      return v.admin.has(org);
  }
}

// ---------------------------------------------------------------------------
// Valores por omisión y triggers
// ---------------------------------------------------------------------------
export function directoryDefaults(table: DirectoryTable, values: Row, uid: string): Row {
  const now = new Date().toISOString();
  const base: Row = { id: crypto.randomUUID(), created_at: now, updated_at: now };
  switch (table) {
    case "directory_locations":
      return {
        ...base,
        street: null,
        neighborhood: null,
        postal_code: null,
        reference: null,
        phone: null,
        email: null,
        latitude: null,
        longitude: null,
        wheelchair_accessible: null,
        parking: null,
        ...values,
        created_by: uid,
      };
    case "directory_photos":
      return { ...base, profile_id: null, location_id: null, caption: null, sort_order: 0, ...values, public_copy: false, created_by: uid };
    default:
      return { ...base, ...values };
  }
}

const trimOrNull = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const textListOk = (items: unknown, maxItems: number, maxLength: number) =>
  Array.isArray(items) && items.length <= maxItems && items.every((t) => typeof t === "string" && t !== "" && t === t.trim() && t.length <= maxLength);

function normalizeLocation(row: Row): DbError | null {
  row.name = String(row.name ?? "").trim();
  for (const k of ["street", "neighborhood", "postal_code", "reference"]) row[k] = trimOrNull(row[k]);
  for (const k of ["municipality", "city", "state"]) row[k] = String(row[k] ?? "").trim();
  row.phone = typeof row.phone === "string" ? row.phone.replace(/\D/g, "") || null : null;
  row.email = trimOrNull(row.email)?.toLowerCase() ?? null;
  const len = (v: string, min: number, max: number) => v.length >= min && v.length <= max;
  if (!len(row.name, 2, 120) || !len(row.municipality, 2, 120) || !len(row.city, 2, 120) || !len(row.state, 2, 80)) return err("check_violation", "23514");
  if (row.postal_code && !/^\d{5}$/.test(row.postal_code)) return err("check_violation", "23514");
  if (row.phone && !/^\d{10}$/.test(row.phone)) return err("check_violation", "23514");
  if (row.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return err("check_violation", "23514");
  if ((row.latitude == null) !== (row.longitude == null)) return err("check_violation", "23514");
  if (row.latitude != null && (Math.abs(row.latitude) > 90 || Math.abs(row.longitude) > 180)) return err("check_violation", "23514");
  return null;
}

const ADMIN_ONLY_FIELDS = [
  "slug",
  "given_names",
  "family_names",
  "professional_title",
  "specialty_slugs",
  "summary",
  "license_number",
  "modalities",
  "payment_methods",
  "issues_invoice",
  "insurers",
] as const;
const RPC_ONLY_FIELDS = ["status", "published_snapshot", "published_at", "published_by", "withdrawn_at", "withdrawn_by", "organization_id", "professional_id"];
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function validateProfile(v: DirectoryViewer, before: Row, next: Row): DbError | null {
  const db = v.db;
  if (RPC_ONLY_FIELDS.some((k) => !same(before[k], next[k]))) return err("permission denied", "42501");
  next.professional_title = trimOrNull(next.professional_title);
  next.summary = trimOrNull(next.summary);
  next.bio = trimOrNull(next.bio);
  next.license_number = trimOrNull(next.license_number);
  next.modalities = canonical(next.modalities ?? [], MODALITIES);
  next.payment_methods = canonical(next.payment_methods ?? [], PAYMENT_METHODS);
  const slugs: string[] = next.specialty_slugs ?? [];
  if (new Set(slugs).size !== slugs.length || slugs.some((s) => !SPECIALTIES.some((c) => c.slug === s))) return err("directory_invalid_specialty");
  if (next.portrait_photo_id && next.portrait_photo_id !== before.portrait_photo_id) {
    if (!db.directory_photos.some((p) => p.id === next.portrait_photo_id && p.profile_id === before.id)) return err("directory_photo_invalid");
  }
  if (next.slug !== before.slug) {
    if (before.published_at) return err("directory_slug_locked");
    if (!SLUG_RE.test(next.slug) || next.slug.length < 3 || next.slug.length > 80) return err("check_violation", "23514");
    if (db.directory_profiles.some((d) => d.id !== before.id && d.slug === next.slug)) return err("duplicate key", "23505");
  }
  if (!v.admin.has(before.organization_id) && ADMIN_ONLY_FIELDS.some((k) => !same(before[k], next[k]))) {
    return err("directory_field_forbidden", "42501");
  }
  if (
    String(next.given_names ?? "").length > 80 ||
    String(next.family_names ?? "").length > 80 ||
    (next.summary && next.summary.length > 160) ||
    (next.bio && next.bio.length > 2000) ||
    !textListOk(next.education, 15, 200) ||
    !textListOk(next.experience, 15, 200) ||
    !textListOk(next.languages, 10, 40) ||
    !textListOk(next.insurers, 20, 80) ||
    (next.license_number && !/^[A-Za-z0-9-]{4,20}$/.test(next.license_number))
  ) {
    return err("check_violation", "23514");
  }
  next.updated_by = v.uid;
  return null;
}

function validatePhotoInsert(db: DemoStore, row: Row): DbError | null {
  row.alt = String(row.alt ?? "").trim();
  row.caption = trimOrNull(row.caption);
  if ((row.profile_id == null) === (row.location_id == null)) return err("check_violation", "23514");
  if (!row.consent_confirmed || row.alt.length < 5 || row.alt.length > 200 || row.width > 1600) return err("check_violation", "23514");
  if (!new RegExp(`^borradores/${row.organization_id}/[0-9a-f]{32}\\.webp$`).test(row.storage_key)) return err("directory_photo_invalid");
  if (row.profile_id) {
    const profile = db.directory_profiles.find((d) => d.id === row.profile_id && d.organization_id === row.organization_id);
    if (!profile || row.caption || !row.public_path.startsWith(`p/${publicId("prof", row.profile_id)}/`)) return err("directory_photo_invalid");
  } else {
    const location = db.directory_locations.find((l) => l.id === row.location_id && l.organization_id === row.organization_id);
    if (!location || !row.public_path.startsWith(`s/${publicId("sede", row.location_id)}/`)) return err("directory_photo_invalid");
    const count = db.directory_photos.filter((p) => p.location_id === row.location_id).length;
    if (count >= MAX_LOCATION_PHOTOS) return err("directory_photo_limit");
    if (!row.sort_order) row.sort_order = count;
  }
  return null;
}

export function directoryValidateInsert(db: DemoStore, table: DirectoryTable, row: Row): DbError | null {
  if (table === "directory_locations") return normalizeLocation(row);
  if (table === "directory_photos") return validatePhotoInsert(db, row);
  return null;
}

export function directoryValidateUpdate(v: DirectoryViewer, table: DirectoryTable, before: Row, next: Row): DbError | null {
  if (table === "directory_locations") return normalizeLocation(next);
  if (table === "directory_profiles") return validateProfile(v, before, next);
  if (table === "directory_photos") {
    for (const k of ["profile_id", "location_id", "storage_key", "public_path", "width", "height", "bytes", "consent_confirmed", "public_copy"]) {
      if (!same(before[k], next[k])) return err("directory_photo_immutable");
    }
    next.alt = String(next.alt ?? "").trim();
    next.caption = trimOrNull(next.caption);
    if (next.alt.length < 5 || next.alt.length > 200) return err("check_violation", "23514");
  }
  return null;
}

/** Quita una foto de una foto fija (igual que private.directory_strip_photo). */
export function stripPhoto(snapshot: Row, path: string): Row {
  const out: Row = { ...snapshot };
  if (out.photo?.src === path) delete out.photo;
  out.locations = (out.locations ?? []).map((l: Row) => {
    if (!l.photos) return l;
    const photos = l.photos.filter((p: Row) => p.src !== path);
    const copy: Row = { ...l, photos };
    if (photos.length === 0) delete copy.photos;
    return copy;
  });
  return out;
}

/** Valida y aplica las cascadas de un borrado (equivalente a triggers y llaves foráneas). */
export function directoryValidateDelete(db: DemoStore, table: DirectoryTable, row: Row): DbError | null {
  if (table === "directory_photos") {
    if (db.directory_profiles.some((d) => d.portrait_photo_id === row.id && d.status === "published")) return err("directory_portrait_required");
    for (const d of db.directory_profiles) {
      if (d.portrait_photo_id === row.id) d.portrait_photo_id = null;
      if (d.status === "published" && snapshotPhotoPaths(d.published_snapshot).includes(row.public_path)) {
        d.published_snapshot = stripPhoto(d.published_snapshot, row.public_path);
      }
    }
  }
  if (table === "directory_locations") {
    const sede = publicId("sede", row.id);
    if (db.directory_profiles.some((d) => d.status === "published" && (d.published_snapshot?.locations ?? []).some((l: Row) => l.id === sede))) {
      return err("directory_location_in_use");
    }
    db.directory_photos = db.directory_photos.filter((p) => p.location_id !== row.id);
    db.directory_profile_locations = db.directory_profile_locations.filter((l) => l.location_id !== row.id);
    db.directory_office_hours = db.directory_office_hours.filter((h) => h.location_id !== row.id);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Foto fija
// ---------------------------------------------------------------------------
export function snapshotInput(db: DemoStore, profile: Row): SnapshotInput {
  const professional = db.professionals.find((p) => p.id === profile.professional_id)!;
  const links = db.directory_profile_locations
    .filter((l) => l.profile_id === profile.id)
    .map((l): Row => ({ ...l, location: db.directory_locations.find((x) => x.id === l.location_id) }))
    .filter((l) => Boolean(l.location));
  const locationIds = new Set(links.map((l) => l.location_id));
  return {
    profile: profile as SnapshotInput["profile"],
    professional: { professional_type: professional.professional_type, active: professional.active },
    links: links as unknown as SnapshotInput["links"],
    photos: db.directory_photos.filter((p) => p.id === profile.portrait_photo_id || (p.location_id && locationIds.has(p.location_id))) as SnapshotInput["photos"],
    services: db.directory_profile_services
      .filter((s) => s.profile_id === profile.id)
      .map((s) => ({
        ...s,
        service: db.services.find((x) => x.id === s.service_id),
        offered: db.professional_services.some((ps) => ps.professional_id === profile.professional_id && ps.service_id === s.service_id),
      }))
      .filter((s) => s.service) as SnapshotInput["services"],
    hours: db.directory_office_hours.filter((h) => h.profile_id === profile.id) as SnapshotInput["hours"],
  };
}

function isWanted(db: DemoStore, photo: Row) {
  return db.directory_profiles.some(
    (d) => d.organization_id === photo.organization_id && d.status === "published" && snapshotPhotoPaths(d.published_snapshot).includes(photo.public_path),
  );
}

// ---------------------------------------------------------------------------
// RPC
// ---------------------------------------------------------------------------
type Rpc = (v: DirectoryViewer, args: Row) => Result;

const findProfile = (v: DirectoryViewer, id: unknown) => v.db.directory_profiles.find((d) => d.id === id);

const createProfile: Rpc = (v, a) => {
  const prof = v.db.professionals.find((p) => p.id === a.p_professional_id);
  if (!prof || !(v.admin.has(prof.organization_id) || prof.user_id === v.uid)) return fail("forbidden", "42501");
  const existing = v.db.directory_profiles.find((d) => d.professional_id === prof.id);
  if (existing) return { data: existing.id, error: null };
  const now = new Date().toISOString();
  const row: Row = {
    id: crypto.randomUUID(),
    organization_id: prof.organization_id,
    professional_id: prof.id,
    slug: uniqueSlug(slugBase(prof.display_name), (s) => v.db.directory_profiles.some((d) => d.slug === s)),
    status: "draft",
    given_names: "",
    family_names: "",
    professional_title: null,
    specialty_slugs: [],
    summary: null,
    bio: null,
    education: [],
    experience: [],
    languages: [],
    license_number: null,
    modalities: [],
    payment_methods: [],
    issues_invoice: null,
    insurers: [],
    portrait_photo_id: null,
    published_snapshot: null,
    published_at: null,
    published_by: null,
    withdrawn_at: null,
    withdrawn_by: null,
    created_by: v.uid,
    updated_by: v.uid,
    created_at: now,
    updated_at: now,
  };
  v.db.directory_profiles.push(row);
  return { data: row.id, error: null };
};

const suggestSlug: Rpc = (v, a) => {
  const profile = findProfile(v, a.p_profile_id);
  if (!canManageProfile(v, profile)) return fail("forbidden", "42501");
  return { data: uniqueSlug(slugBase(String(a.p_name ?? "")), (s) => v.db.directory_profiles.some((d) => d.id !== profile!.id && d.slug === s)), error: null };
};

const profileCheck: Rpc = (v, a) => {
  const profile = findProfile(v, a.p_profile_id);
  if (!canManageProfile(v, profile)) return fail("forbidden", "42501");
  const input = snapshotInput(v.db, profile!);
  const snapshot = buildSnapshot(input);
  return {
    data: {
      snapshot,
      problems: profileProblems(input),
      has_changes: profile!.status === "published" && !same(profile!.published_snapshot, snapshot),
    },
    error: null,
  };
};

const publish: Rpc = (v, a) => {
  const profile = findProfile(v, a.p_profile_id);
  if (!canManageProfile(v, profile)) return fail("forbidden", "42501");
  const input = snapshotInput(v.db, profile!);
  const problems = profileProblems(input);
  if (problems.length) return fail("directory_not_ready", "P0001", problems.join(","));
  const snapshot = buildSnapshot(input);
  Object.assign(profile!, {
    status: "published",
    published_snapshot: snapshot,
    published_at: new Date().toISOString(),
    published_by: v.uid,
    withdrawn_at: null,
    withdrawn_by: null,
    updated_at: new Date().toISOString(),
  });
  return { data: snapshot, error: null };
};

const withdraw: Rpc = (v, a) => {
  const profile = findProfile(v, a.p_profile_id);
  if (!canManageProfile(v, profile)) return fail("forbidden", "42501");
  if (profile!.status === "published") {
    Object.assign(profile!, { status: "withdrawn", published_snapshot: null, withdrawn_at: new Date().toISOString(), withdrawn_by: v.uid });
  }
  return { data: null, error: null };
};

const adminProfile = (v: DirectoryViewer, id: unknown) => {
  const profile = findProfile(v, id);
  return profile && v.admin.has(profile.organization_id) ? profile : null;
};

const setProfileLocations: Rpc = (v, a) => {
  const profile = adminProfile(v, a.p_profile_id);
  if (!profile) return fail("forbidden", "42501");
  if (!Array.isArray(a.p_items)) return fail("invalid_input");
  const items = a.p_items as Row[];
  if (items.some((i) => !v.db.directory_locations.some((l) => l.id === i.location_id && l.organization_id === profile.organization_id))) {
    return fail("violates foreign key constraint", "23503");
  }
  const keep = new Set(items.map((i) => i.location_id));
  v.db.directory_profile_locations = v.db.directory_profile_locations.filter((l) => l.profile_id !== profile.id);
  v.db.directory_office_hours = v.db.directory_office_hours.filter((h) => h.profile_id !== profile.id || keep.has(h.location_id));
  items.forEach((i, idx) =>
    v.db.directory_profile_locations.push({
      organization_id: profile.organization_id,
      profile_id: profile.id,
      location_id: i.location_id,
      sort_order: idx,
      show_hours: i.show_hours ?? true,
    }),
  );
  return { data: null, error: null };
};

const setProfileServices: Rpc = (v, a) => {
  const profile = adminProfile(v, a.p_profile_id);
  if (!profile) return fail("forbidden", "42501");
  if (!Array.isArray(a.p_items)) return fail("invalid_input");
  const items = a.p_items as Row[];
  if (items.some((i) => !v.db.professional_services.some((ps) => ps.professional_id === profile.professional_id && ps.service_id === i.service_id))) {
    return fail("service_not_offered");
  }
  v.db.directory_profile_services = v.db.directory_profile_services.filter((s) => s.profile_id !== profile.id);
  items.forEach((i, idx) =>
    v.db.directory_profile_services.push({
      organization_id: profile.organization_id,
      profile_id: profile.id,
      service_id: i.service_id,
      sort_order: idx,
      show_price: Boolean(i.show_price),
      location_ids: Array.isArray(i.location_ids) ? [...i.location_ids] : [],
    }),
  );
  return { data: null, error: null };
};

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const setOfficeHours: Rpc = (v, a) => {
  const profile = adminProfile(v, a.p_profile_id);
  if (!profile) return fail("forbidden", "42501");
  if (!Array.isArray(a.p_hours)) return fail("invalid_input");
  const hours = a.p_hours as Row[];
  for (const h of hours) {
    if (!v.db.directory_profile_locations.some((l) => l.profile_id === profile.id && l.location_id === h.location_id)) {
      return fail("violates foreign key constraint", "23503");
    }
    if (!(h.weekday >= 1 && h.weekday <= 7) || !/^\d{2}:\d{2}/.test(h.opens) || !/^\d{2}:\d{2}/.test(h.closes)) return fail("check_violation", "23514");
    if (minutes(h.closes) <= minutes(h.opens) || h.closes.slice(0, 5) > "23:59") return fail("check_violation", "23514");
  }
  for (const [i, x] of hours.entries()) {
    for (const y of hours.slice(i + 1)) {
      if (x.location_id === y.location_id && x.weekday === y.weekday && minutes(x.opens) < minutes(y.closes) && minutes(y.opens) < minutes(x.closes)) {
        return fail('conflicting key value violates exclusion constraint "directory_office_hours_no_overlap"', "23P01");
      }
    }
  }
  v.db.directory_office_hours = v.db.directory_office_hours.filter((h) => h.profile_id !== profile.id);
  for (const h of hours) {
    v.db.directory_office_hours.push({
      id: crypto.randomUUID(),
      organization_id: profile.organization_id,
      profile_id: profile.id,
      location_id: h.location_id,
      weekday: h.weekday,
      opens: `${h.opens.slice(0, 5)}:00`,
      closes: `${h.closes.slice(0, 5)}:00`,
    });
  }
  return { data: null, error: null };
};

const mediaAllowed = (v: DirectoryViewer, org: unknown) => v.admin.has(org as string) || ownProfessionalOrgs(v).has(org as string);

function mediaRows(db: DemoStore, org: string) {
  return db.directory_photos
    .filter((p) => p.organization_id === org)
    .map((p) => {
      const wanted = isWanted(db, p);
      return {
        id: p.id,
        storage_key: p.storage_key,
        public_path: p.public_path,
        public_copy: p.public_copy,
        wanted,
        orphan: p.profile_id != null && !wanted && !db.directory_profiles.some((d) => d.portrait_photo_id === p.id),
      };
    });
}

const mediaState: Rpc = (v, a) => {
  if (!mediaAllowed(v, a.p_organization_id)) return fail("forbidden", "42501");
  return { data: mediaRows(v.db, a.p_organization_id), error: null };
};

const mediaMark: Rpc = (v, a) => {
  if (!mediaAllowed(v, a.p_organization_id)) return fail("forbidden", "42501");
  const state = new Map(mediaRows(v.db, a.p_organization_id).map((r) => [r.id, r]));
  const copied = new Set<string>(a.p_copied ?? []);
  const removed = new Set<string>(a.p_removed ?? []);
  const deleted = new Set<string>(a.p_deleted ?? []);
  for (const p of v.db.directory_photos) {
    if (p.organization_id !== a.p_organization_id) continue;
    if (copied.has(p.id)) p.public_copy = true;
    if (removed.has(p.id) && !state.get(p.id)?.wanted) p.public_copy = false;
  }
  v.db.directory_photos = v.db.directory_photos.filter((p) => !(p.organization_id === a.p_organization_id && deleted.has(p.id) && state.get(p.id)?.orphan));
  return { data: null, error: null };
};

export const DIRECTORY_RPC: Record<string, Rpc> = {
  directory_create_profile: createProfile,
  directory_suggest_slug: suggestSlug,
  directory_profile_check: profileCheck,
  directory_publish: publish,
  directory_withdraw: withdraw,
  directory_set_profile_locations: setProfileLocations,
  directory_set_profile_services: setProfileServices,
  directory_set_office_hours: setOfficeHours,
  directory_media_state: mediaState,
  directory_media_mark: mediaMark,
};

/** Lectura pública en el modo de prueba (equivalente a directory_published_profiles). */
export function publishedProfilesFrom(db: DemoStore, slug: string | null) {
  return db.directory_profiles
    .filter((d) => d.status === "published" && d.published_snapshot && (slug === null || d.slug === slug))
    .filter((d) => db.professionals.find((p) => p.id === d.professional_id)?.active)
    .map((d) => ({ organization_id: d.organization_id as string, profile: d.published_snapshot as unknown, published_at: d.published_at as string }));
}

// ---------------------------------------------------------------------------
// Datos ficticios iniciales
// ---------------------------------------------------------------------------
export function emptyDirectoryTables(): Pick<DemoStore, DirectoryTable> {
  return {
    directory_specialties: SPECIALTIES.map((s) => ({ slug: s.slug, area_id: s.areaId, label: s.label, sort_order: s.sortOrder })),
    directory_locations: [],
    directory_profiles: [],
    directory_photos: [],
    directory_profile_locations: [],
    directory_profile_services: [],
    directory_office_hours: [],
  };
}

/**
 * Una sede de la clínica y el perfil en borrador de la Dra. Ana Ruiz, casi
 * listo: para publicarlo solo falta subir su retrato (es obligatorio).
 */
export function seedDirectory(store: DemoStore, k: { organizationId: string; professionalId: string; serviceIds: string[]; userId: string; iso: string }) {
  const locationId = "d1000000-0000-4000-8000-000000000001";
  const profileId = "d2000000-0000-4000-8000-000000000001";
  const stamp = { created_at: k.iso, updated_at: k.iso };
  store.directory_locations.push({
    id: locationId,
    organization_id: k.organizationId,
    name: "Clínica Arboleda (demo)",
    street: "Calle Ejemplo 101, interior 3",
    neighborhood: "Del Valle Centro",
    municipality: "Benito Juárez",
    city: "Ciudad de México",
    state: "Ciudad de México",
    postal_code: "03100",
    reference: "Frente al parque",
    phone: "5500000101",
    email: null,
    latitude: 19.3866,
    longitude: -99.1652,
    wheelchair_accessible: true,
    parking: false,
    created_by: k.userId,
    ...stamp,
  });
  store.directory_profiles.push({
    id: profileId,
    organization_id: k.organizationId,
    professional_id: k.professionalId,
    slug: "ana-ruiz-demo",
    status: "draft",
    given_names: "Ana",
    family_names: "Ruiz (demo)",
    professional_title: "Médica general",
    specialty_slugs: ["medicina-general"],
    summary: "Consulta de medicina general para personas adultas (perfil ficticio de demostración).",
    bio: "Perfil ficticio para probar el directorio público. No corresponde a una persona real.",
    education: ["Médica cirujana (dato de ejemplo)"],
    experience: ["Consulta externa (dato de ejemplo)"],
    languages: ["Español"],
    license_number: null,
    modalities: ["presencial"],
    payment_methods: ["efectivo", "tarjeta"],
    issues_invoice: false,
    insurers: [],
    portrait_photo_id: null,
    published_snapshot: null,
    published_at: null,
    published_by: null,
    withdrawn_at: null,
    withdrawn_by: null,
    created_by: k.userId,
    updated_by: k.userId,
    ...stamp,
  });
  store.directory_profile_locations.push({ organization_id: k.organizationId, profile_id: profileId, location_id: locationId, sort_order: 0, show_hours: true });
  k.serviceIds.forEach((service_id, i) =>
    store.directory_profile_services.push({
      organization_id: k.organizationId,
      profile_id: profileId,
      service_id,
      sort_order: i,
      show_price: i === 0,
      location_ids: [],
    }),
  );
  for (const weekday of [1, 2, 3, 4, 5]) {
    for (const [opens, closes] of [
      ["09:00:00", "13:00:00"],
      ["15:00:00", "18:00:00"],
    ]) {
      store.directory_office_hours.push({
        id: crypto.randomUUID(),
        organization_id: k.organizationId,
        profile_id: profileId,
        location_id: locationId,
        weekday,
        opens,
        closes,
      });
    }
  }
}
