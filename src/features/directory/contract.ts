// Contrato de datos del sitio público (tal como lo usa su proveedor de datos).
// toPublicProfessional() es la ÚLTIMA barrera antes de responder: reconstruye
// cada objeto solo con las claves permitidas, valida tipos y formatos, omite
// los opcionales vacíos (nunca envía null) y convierte las rutas de las fotos
// en URLs https absolutas del origen de medios.
import { AREA_IDS, type AreaId, SPECIALTIES } from "./catalog";

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface PublicPhoto {
  src: string;
  alt: string;
  width: number;
  height: number;
  illustrative: false;
}

export interface PublicGalleryPhoto extends PublicPhoto {
  caption?: string;
}

export interface PublicLocation {
  id: string;
  name: string;
  street?: string;
  neighborhood?: string;
  municipality: string;
  city: string;
  state: string;
  postalCode?: string;
  reference?: string;
  phone?: string;
  email?: string;
  latitude?: number;
  longitude?: number;
  wheelchairAccessible?: boolean;
  parking?: boolean;
  photos?: PublicGalleryPhoto[];
}

export interface PublicService {
  id: string;
  name: string;
  description?: string;
  durationMinutes?: number;
  priceMXN?: number;
  locationIds: string[];
}

export interface PublicOfficeHours {
  locationId: string;
  day: Weekday;
  opens: string;
  closes: string;
}

export interface PublicProfessional {
  id: string;
  slug: string;
  status: "published";
  isDemo: false;
  publicName: string;
  sortName: string;
  professionalTitle?: string;
  areaId: AreaId;
  specialtySlugs: string[];
  summary?: string;
  bio?: string;
  experience?: string[];
  education?: string[];
  languages?: string[];
  licenseNumber?: string;
  photo?: PublicPhoto;
  modalities?: ("presencial" | "en-linea")[];
  paymentMethods?: ("efectivo" | "tarjeta" | "transferencia")[];
  issuesInvoice?: boolean;
  insurers?: string[];
  locations: PublicLocation[];
  services: PublicService[];
  officeHours: PublicOfficeHours[];
}

export interface PublicDirectoryList {
  generatedAt: string;
  professionals: PublicProfessional[];
}

/** Claves permitidas por objeto (la prueba de la API compara contra estas listas). */
export const ALLOWED_KEYS = {
  professional: [
    "id",
    "slug",
    "status",
    "isDemo",
    "publicName",
    "sortName",
    "professionalTitle",
    "areaId",
    "specialtySlugs",
    "summary",
    "bio",
    "experience",
    "education",
    "languages",
    "licenseNumber",
    "photo",
    "modalities",
    "paymentMethods",
    "issuesInvoice",
    "insurers",
    "locations",
    "services",
    "officeHours",
  ],
  location: [
    "id",
    "name",
    "street",
    "neighborhood",
    "municipality",
    "city",
    "state",
    "postalCode",
    "reference",
    "phone",
    "email",
    "latitude",
    "longitude",
    "wheelchairAccessible",
    "parking",
    "photos",
  ],
  service: ["id", "name", "description", "durationMinutes", "priceMXN", "locationIds"],
  officeHours: ["locationId", "day", "opens", "closes"],
  photo: ["src", "alt", "width", "height", "illustrative"],
  galleryPhoto: ["src", "alt", "width", "height", "illustrative", "caption"],
  list: ["generatedAt", "professionals"],
} as const satisfies Record<string, readonly string[]>;

/** Ruta relativa de una foto dentro de «publico/» (ver directory_photos.public_path). */
export const PHOTO_PATH_RE = /^(p|s)\/[a-z]+_[0-9a-f]{12}\/[0-9a-f]{32}\.webp$/;
const PUBLIC_ID_RE = /^[a-z]+_[0-9a-f]{12}$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE_RE = /^\d{10}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() !== "" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);
const textList = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const items = v.filter((x): x is string => typeof x === "string" && x.trim() !== "");
  return items.length ? items : undefined;
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): v is T => typeof v === "string" && (allowed as readonly string[]).includes(v);

/** Asigna solo si hay valor: los opcionales vacíos se omiten, nunca se envían como null. */
function put<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | undefined) {
  if (value !== undefined) target[key] = value;
}

function photo(raw: unknown, mediaBase: string): PublicPhoto | undefined {
  if (!isObject(raw)) return undefined;
  const path = raw.src;
  const alt = text(raw.alt);
  const width = num(raw.width);
  const height = num(raw.height);
  if (typeof path !== "string" || !PHOTO_PATH_RE.test(path) || !alt || !width || !height) return undefined;
  return { src: `${mediaBase}/publico/${path}`, alt, width, height, illustrative: false };
}

function galleryPhoto(raw: unknown, mediaBase: string): PublicGalleryPhoto | undefined {
  const base = photo(raw, mediaBase);
  if (!base) return undefined;
  const out: PublicGalleryPhoto = { ...base };
  put(out, "caption", text((raw as Raw).caption));
  return out;
}

function location(raw: unknown, mediaBase: string): PublicLocation | undefined {
  if (!isObject(raw)) return undefined;
  const id = raw.id;
  const name = text(raw.name);
  const municipality = text(raw.municipality);
  const city = text(raw.city);
  const state = text(raw.state);
  if (typeof id !== "string" || !PUBLIC_ID_RE.test(id) || !name || !municipality || !city || !state) return undefined;
  const out: PublicLocation = { id, name, municipality, city, state };
  put(out, "street", text(raw.street));
  put(out, "neighborhood", text(raw.neighborhood));
  put(out, "postalCode", typeof raw.postalCode === "string" && /^\d{5}$/.test(raw.postalCode) ? raw.postalCode : undefined);
  put(out, "reference", text(raw.reference));
  put(out, "phone", typeof raw.phone === "string" && PHONE_RE.test(raw.phone) ? raw.phone : undefined);
  put(out, "email", typeof raw.email === "string" && EMAIL_RE.test(raw.email) ? raw.email : undefined);
  const lat = num(raw.latitude);
  const lng = num(raw.longitude);
  if (lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    out.latitude = lat;
    out.longitude = lng;
  }
  put(out, "wheelchairAccessible", bool(raw.wheelchairAccessible));
  put(out, "parking", bool(raw.parking));
  const photos = Array.isArray(raw.photos) ? raw.photos.map((p) => galleryPhoto(p, mediaBase)).filter((p): p is PublicGalleryPhoto => Boolean(p)) : [];
  if (photos.length) out.photos = photos;
  return ordered(out, ALLOWED_KEYS.location);
}

/** Mismo objeto con las claves en el orden del contrato (solo legibilidad del JSON). */
function ordered<T extends object>(value: T, keys: readonly string[]): T {
  const out: Raw = {};
  for (const key of keys) if (key in value) out[key] = (value as Raw)[key];
  return out as T;
}

function service(raw: unknown, knownLocations: Set<string>): PublicService | undefined {
  if (!isObject(raw)) return undefined;
  const id = raw.id;
  const name = text(raw.name);
  const ids = Array.isArray(raw.locationIds) ? raw.locationIds.filter((x): x is string => typeof x === "string" && knownLocations.has(x)) : [];
  if (typeof id !== "string" || !PUBLIC_ID_RE.test(id) || !name || ids.length === 0) return undefined;
  const out = { id, name } as PublicService;
  put(out, "description", text(raw.description));
  const duration = num(raw.durationMinutes);
  put(out, "durationMinutes", duration !== undefined && Number.isInteger(duration) && duration > 0 ? duration : undefined);
  const price = num(raw.priceMXN);
  put(out, "priceMXN", price !== undefined && price >= 0 ? price : undefined);
  out.locationIds = ids;
  return out;
}

function officeHours(raw: unknown, locationIds: Set<string>): PublicOfficeHours | undefined {
  if (!isObject(raw)) return undefined;
  const { locationId, day, opens, closes } = raw;
  if (typeof locationId !== "string" || !locationIds.has(locationId)) return undefined;
  if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 7) return undefined;
  if (typeof opens !== "string" || typeof closes !== "string" || !HHMM_RE.test(opens) || !HHMM_RE.test(closes) || closes <= opens) return undefined;
  return { locationId, day: day as Weekday, opens, closes };
}

/**
 * Convierte la foto fija guardada en la base en un PublicProfessional válido.
 * Devuelve null si falta algo obligatorio (el perfil no se entrega).
 */
export function toPublicProfessional(raw: unknown, mediaBase: string): PublicProfessional | null {
  if (!isObject(raw)) return null;
  const { id, slug, areaId } = raw;
  const publicName = text(raw.publicName);
  const sortName = text(raw.sortName);
  if (typeof id !== "string" || !PUBLIC_ID_RE.test(id) || typeof slug !== "string" || !SLUG_RE.test(slug)) return null;
  if (!publicName || !sortName || !oneOf(areaId, AREA_IDS)) return null;

  const locations = Array.isArray(raw.locations) ? raw.locations.map((l) => location(l, mediaBase)).filter((l): l is PublicLocation => Boolean(l)) : [];
  if (locations.length === 0) return null;
  const locationIds = new Set(locations.map((l) => l.id));
  const allowedSpecialties = new Set(SPECIALTIES.filter((s) => s.areaId === areaId).map((s) => s.slug));

  const out: PublicProfessional = {
    id,
    slug,
    status: "published",
    isDemo: false,
    publicName,
    sortName,
    areaId,
    specialtySlugs: [],
    locations: [],
    services: [],
    officeHours: [],
  };
  put(out, "professionalTitle", text(raw.professionalTitle));
  out.specialtySlugs = Array.isArray(raw.specialtySlugs)
    ? [...new Set(raw.specialtySlugs.filter((s): s is string => typeof s === "string" && allowedSpecialties.has(s)))]
    : [];
  put(out, "summary", text(raw.summary));
  put(out, "bio", text(raw.bio));
  put(out, "experience", textList(raw.experience));
  put(out, "education", textList(raw.education));
  put(out, "languages", textList(raw.languages));
  put(out, "licenseNumber", text(raw.licenseNumber));
  put(out, "photo", photo(raw.photo, mediaBase));
  const modalities = Array.isArray(raw.modalities) ? raw.modalities.filter((m) => oneOf(m, ["presencial", "en-linea"] as const)) : [];
  if (modalities.length) out.modalities = modalities;
  const payments = Array.isArray(raw.paymentMethods) ? raw.paymentMethods.filter((m) => oneOf(m, ["efectivo", "tarjeta", "transferencia"] as const)) : [];
  if (payments.length) out.paymentMethods = payments;
  put(out, "issuesInvoice", bool(raw.issuesInvoice));
  put(out, "insurers", textList(raw.insurers));
  out.locations = locations;
  out.services = Array.isArray(raw.services) ? raw.services.map((s) => service(s, locationIds)).filter((s): s is PublicService => Boolean(s)) : [];
  out.officeHours = Array.isArray(raw.officeHours)
    ? raw.officeHours.map((h) => officeHours(h, locationIds)).filter((h): h is PublicOfficeHours => Boolean(h))
    : [];

  return ordered(out, ALLOWED_KEYS.professional);
}

/** Recorre una respuesta y devuelve las claves que no están en el contrato (para pruebas y registro). */
export function keysOutsideContract(value: unknown, kind: keyof typeof ALLOWED_KEYS = "professional", path = "$"): string[] {
  if (!isObject(value)) return [];
  const allowed: readonly string[] = ALLOWED_KEYS[kind];
  const out: string[] = [];
  for (const [key, child] of Object.entries(value)) {
    const here = `${path}.${key}`;
    if (!allowed.includes(key)) {
      out.push(here);
      continue;
    }
    const nested: Partial<Record<string, keyof typeof ALLOWED_KEYS>> =
      kind === "list"
        ? { professionals: "professional" }
        : kind === "professional"
          ? { photo: "photo", locations: "location", services: "service", officeHours: "officeHours" }
          : kind === "location"
            ? { photos: "galleryPhoto" }
            : {};
    const childKind = nested[key];
    if (!childKind) continue;
    if (Array.isArray(child)) child.forEach((c, i) => out.push(...keysOutsideContract(c, childKind, `${here}[${i}]`)));
    else out.push(...keysOutsideContract(child, childKind, here));
  }
  return out;
}
