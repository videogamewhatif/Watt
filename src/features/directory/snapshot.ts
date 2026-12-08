// Armado de la «foto fija» en TypeScript. Es el equivalente exacto de
// private.directory_build_snapshot / private.directory_problems y lo usa el modo
// de prueba (en memoria). En producción la arma SIEMPRE la base de datos, para
// que nadie pueda publicar contenido distinto del que está guardado.
import type {
  DirectoryLocationRow,
  DirectoryOfficeHoursRow,
  DirectoryPhotoRow,
  DirectoryProfileLocationRow,
  DirectoryProfileRow,
  DirectoryProfileServiceRow,
  ServiceRow,
} from "@/lib/database.types";
import { areaIdFor, SPECIALTIES } from "./catalog";
import { publicId } from "./ids";

export type SnapshotInput = {
  profile: DirectoryProfileRow;
  professional: { professional_type: string; active: boolean };
  /** Vínculos perfil–sede y sus sedes. */
  links: (DirectoryProfileLocationRow & { location: DirectoryLocationRow })[];
  /** Fotos de las sedes vinculadas y el retrato. */
  photos: DirectoryPhotoRow[];
  services: (DirectoryProfileServiceRow & { service: ServiceRow; offered: boolean })[];
  hours: DirectoryOfficeHoursRow[];
};

type Json = Record<string, unknown>;

const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
const hhmm = (time: string) => time.slice(0, 5);
const listOrUndefined = (items: string[]) => (items.length ? [...items] : undefined);

/** Quita las claves con null/undefined, como jsonb_strip_nulls. */
function strip(value: Json): Json {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined));
}

export function buildSnapshot(input: SnapshotInput): Json {
  const { profile, professional } = input;
  const areaId = areaIdFor(professional.professional_type);
  const links = [...input.links].sort(
    (a, b) => cmp(a.sort_order, b.sort_order) || cmp(a.location.name, b.location.name) || cmp(a.location.id, b.location.id),
  );
  const locationPublicId = new Map(links.map((l) => [l.location_id, publicId("sede", l.location_id)]));
  const portrait = input.photos.find((p) => p.id === profile.portrait_photo_id);

  const locations = links.map(({ location: l }) => {
    const photos = input.photos
      .filter((p) => p.location_id === l.id)
      .sort((a, b) => cmp(a.sort_order, b.sort_order) || cmp(a.created_at, b.created_at) || cmp(a.id, b.id))
      .map((p) => strip({ src: p.public_path, alt: p.alt, caption: p.caption, width: p.width, height: p.height, illustrative: false }));
    return strip({
      id: locationPublicId.get(l.id),
      name: l.name,
      street: l.street,
      neighborhood: l.neighborhood,
      municipality: l.municipality,
      city: l.city,
      state: l.state,
      postalCode: l.postal_code,
      reference: l.reference,
      phone: l.phone,
      email: l.email,
      latitude: l.latitude == null ? null : Number(l.latitude),
      longitude: l.longitude == null ? null : Number(l.longitude),
      wheelchairAccessible: l.wheelchair_accessible,
      parking: l.parking,
      photos: photos.length ? photos : undefined,
    });
  });

  const services = input.services
    .filter((s) => s.service.active && s.offered)
    .map((s) => {
      const ids = links.filter((l) => s.location_ids.length === 0 || s.location_ids.includes(l.location_id)).map((l) => locationPublicId.get(l.location_id)!);
      return { s, ids };
    })
    .filter(({ ids }) => ids.length > 0)
    .sort((a, b) => cmp(a.s.sort_order, b.s.sort_order) || cmp(a.s.service.name, b.s.service.name) || cmp(a.s.service.id, b.s.service.id))
    .map(({ s, ids }) =>
      strip({
        id: publicId("srv", s.service.id),
        name: s.service.name,
        description: s.service.description?.trim() || null,
        durationMinutes: s.service.duration_minutes,
        priceMXN: s.show_price ? Number(s.service.price) : null,
        locationIds: ids,
      }),
    );

  const linkIndex = new Map(links.map((l, i) => [l.location_id, i]));
  const officeHours = input.hours
    .filter((h) => links.some((l) => l.location_id === h.location_id && l.show_hours))
    .sort((a, b) => cmp(linkIndex.get(a.location_id)!, linkIndex.get(b.location_id)!) || cmp(a.weekday, b.weekday) || cmp(a.opens, b.opens))
    .map((h) => ({ locationId: locationPublicId.get(h.location_id), day: h.weekday, opens: hhmm(h.opens), closes: hhmm(h.closes) }));

  const allowed = new Set(SPECIALTIES.filter((s) => s.areaId === areaId).map((s) => s.slug));
  const given = profile.given_names;
  const family = profile.family_names;

  return strip({
    id: publicId("prof", profile.id),
    slug: profile.slug,
    status: "published",
    isDemo: false,
    publicName: `${given} ${family}`.trim(),
    sortName: given === "" ? family : family === "" ? given : `${family}, ${given}`,
    professionalTitle: profile.professional_title,
    areaId,
    specialtySlugs: profile.specialty_slugs.filter((s) => allowed.has(s)),
    summary: profile.summary,
    bio: profile.bio,
    experience: listOrUndefined(profile.experience),
    education: listOrUndefined(profile.education),
    languages: listOrUndefined(profile.languages),
    licenseNumber: profile.license_number,
    photo: portrait ? { src: portrait.public_path, alt: portrait.alt, width: portrait.width, height: portrait.height, illustrative: false } : undefined,
    modalities: listOrUndefined(profile.modalities),
    paymentMethods: listOrUndefined(profile.payment_methods),
    issuesInvoice: profile.issues_invoice,
    insurers: listOrUndefined(profile.insurers),
    locations,
    services,
    officeHours,
  });
}

/** Requisitos para publicar (mismos códigos que private.directory_problems). */
export function profileProblems(input: Pick<SnapshotInput, "profile" | "professional" | "links">): string[] {
  const { profile, professional } = input;
  const problems: string[] = [];
  if (profile.given_names === "" || profile.family_names === "") problems.push("missing_names");
  if (!areaIdFor(professional.professional_type)) problems.push("unsupported_area");
  if (!professional.active) problems.push("professional_inactive");
  if (!profile.portrait_photo_id) problems.push("missing_portrait");
  if (input.links.length === 0) problems.push("missing_location");
  return problems;
}

/** Rutas de fotos que usa una foto fija (retrato y galerías). */
export function snapshotPhotoPaths(snapshot: unknown): string[] {
  const paths: string[] = [];
  const s = snapshot as { photo?: { src?: string }; locations?: { photos?: { src?: string }[] }[] } | null;
  if (s?.photo?.src) paths.push(s.photo.src);
  for (const l of s?.locations ?? []) for (const p of l.photos ?? []) if (p.src) paths.push(p.src);
  return paths;
}
