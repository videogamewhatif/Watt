// Validación de lo que llega de los formularios del perfil público. La base de
// datos vuelve a validar (checks, triggers y RLS); aquí se dan mensajes claros.
import { z } from "zod";
import { MODALITIES, PAYMENT_METHODS, SPECIALTIES } from "./catalog";
import { SLUG_RE } from "./ids";

const uuid = z.uuid();

/** Texto con una entrada por renglón → lista sin vacíos. */
const lines = (maxItems: number, maxLength: number, what: string) =>
  z
    .string()
    .transform((v) =>
      v
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    )
    .refine((items) => items.length <= maxItems, `Máximo ${maxItems} ${what}.`)
    .refine((items) => items.every((i) => i.length <= maxLength), `Cada renglón admite hasta ${maxLength} caracteres.`);

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((v) => v || null);

export const triState = z.enum(["yes", "no", "unset"]).transform((v) => (v === "unset" ? null : v === "yes"));

/** Lo que edita el propio profesional (y también Administración). */
export const professionalFieldsSchema = z.object({
  bio: optionalText(2000, "La biografía admite hasta 2000 caracteres."),
  education: lines(15, 200, "renglones de formación"),
  experience: lines(15, 200, "renglones de trayectoria"),
  languages: lines(10, 40, "idiomas"),
});

/** Lo que solo edita Administración. */
export const adminFieldsSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Mínimo 3 caracteres.")
    .max(80, "Máximo 80 caracteres.")
    .regex(SLUG_RE, "Solo minúsculas sin acentos, números y guiones (p. ej. ana-lucia-rios).")
    .optional(),
  givenNames: z.string().trim().max(80, "Máximo 80 caracteres."),
  familyNames: z.string().trim().max(80, "Máximo 80 caracteres."),
  professionalTitle: optionalText(80, "Máximo 80 caracteres.").refine((v) => v === null || v.length >= 2, "Mínimo 2 caracteres."),
  specialtySlugs: z
    .array(z.string())
    .max(10, "Máximo 10 especialidades.")
    .refine((s) => new Set(s).size === s.length, "Hay especialidades repetidas.")
    .refine((s) => s.every((x) => SPECIALTIES.some((c) => c.slug === x)), "Elige especialidades del catálogo."),
  summary: optionalText(160, "El resumen es de una línea: máximo 160 caracteres."),
  licenseNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, "") || null)
    .refine((v) => v === null || /^[A-Za-z0-9-]{4,20}$/.test(v), "Escribe la cédula sin espacios (4 a 20 letras, números o guiones)."),
  modalities: z.array(z.enum(MODALITIES.map((m) => m.value) as [string, ...string[]])),
  paymentMethods: z.array(z.enum(PAYMENT_METHODS.map((m) => m.value) as [string, ...string[]])),
  issuesInvoice: triState,
  insurers: lines(20, 80, "aseguradoras"),
});

export const profileDetailsSchema = z.object({
  organizationId: uuid,
  profileId: uuid,
  professional: professionalFieldsSchema,
  admin: adminFieldsSchema.nullable(),
});

export const MEXICAN_STATES = [
  "Aguascalientes",
  "Baja California",
  "Baja California Sur",
  "Campeche",
  "Chiapas",
  "Chihuahua",
  "Ciudad de México",
  "Coahuila",
  "Colima",
  "Durango",
  "Estado de México",
  "Guanajuato",
  "Guerrero",
  "Hidalgo",
  "Jalisco",
  "Michoacán",
  "Morelos",
  "Nayarit",
  "Nuevo León",
  "Oaxaca",
  "Puebla",
  "Querétaro",
  "Quintana Roo",
  "San Luis Potosí",
  "Sinaloa",
  "Sonora",
  "Tabasco",
  "Tamaulipas",
  "Tlaxcala",
  "Veracruz",
  "Yucatán",
  "Zacatecas",
] as const;

const coordinate = (min: number, max: number) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
    .refine((v) => v === null || (Number.isFinite(v) && v >= min && v <= max), "Coordenada no válida.");

export const locationSchema = z
  .object({
    organizationId: uuid,
    id: uuid.nullish(),
    name: z.string().trim().min(2, "Escribe el nombre de la sede.").max(120, "Máximo 120 caracteres."),
    street: optionalText(200, "Máximo 200 caracteres."),
    neighborhood: optionalText(120, "Máximo 120 caracteres."),
    municipality: z.string().trim().min(2, "Escribe el municipio o alcaldía.").max(120, "Máximo 120 caracteres."),
    city: z.string().trim().min(2, "Escribe la ciudad.").max(120, "Máximo 120 caracteres."),
    state: z.string().refine((s) => (MEXICAN_STATES as readonly string[]).includes(s), "Elige el estado."),
    postalCode: z
      .string()
      .trim()
      .transform((v) => v || null)
      .refine((v) => v === null || /^\d{5}$/.test(v), "El código postal tiene 5 dígitos."),
    reference: optionalText(200, "Máximo 200 caracteres."),
    phone: z
      .string()
      .transform((v) => v.replace(/\D/g, "") || null)
      .refine((v) => v === null || v.length === 10, "Escribe el teléfono a 10 dígitos."),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .transform((v) => v || null)
      .refine((v) => v === null || (v.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)), "El correo no es válido."),
    latitude: coordinate(-90, 90),
    longitude: coordinate(-180, 180),
    wheelchairAccessible: triState,
    parking: triState,
  })
  .refine((v) => (v.latitude === null) === (v.longitude === null), { path: ["latitude"], message: "Escribe latitud y longitud, o ninguna." });

export const photoFieldsSchema = z.object({
  alt: z
    .string()
    .trim()
    .min(5, "Describe la foto (texto alternativo obligatorio, mínimo 5 caracteres).")
    .max(200, "Máximo 200 caracteres."),
  caption: optionalText(80, "El pie de foto admite hasta 80 caracteres."),
});

export const uploadSchema = photoFieldsSchema.extend({
  organizationId: uuid,
  target: z.enum(["portrait", "location"]),
  ownerId: uuid,
  consent: z.literal(true, { error: "Confirma que en las fotos no aparecen pacientes ni personas sin su consentimiento." }),
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora no válida.");

export const officeHoursSchema = z
  .array(z.object({ locationId: uuid, weekday: z.number().int().min(1).max(7), opens: hhmm, closes: hhmm }))
  .max(140, "Demasiados bloques de horario.")
  .refine((rows) => rows.every((r) => r.closes > r.opens), "Cada bloque debe cerrar después de abrir.")
  .refine(
    (rows) =>
      rows.every((a, i) => rows.every((b, j) => j <= i || a.locationId !== b.locationId || a.weekday !== b.weekday || a.closes <= b.opens || b.closes <= a.opens)),
    "Hay bloques que se traslapan el mismo día en la misma sede.",
  );

export const profileLocationsSchema = z.array(z.object({ locationId: uuid, showHours: z.boolean() })).max(30);

export const profileServicesSchema = z.array(z.object({ serviceId: uuid, showPrice: z.boolean(), locationIds: z.array(uuid).max(30) })).max(60);
