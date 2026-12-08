// Catálogo del directorio público. Debe coincidir EXACTAMENTE con el del sitio
// público (que solo muestra lo que coincida) y con la tabla
// public.directory_specialties (una prueba verifica que sean iguales).
// Si hacen falta más especialidades, se agregan primero en el sitio público.

export const AREA_IDS = ["atencion-medica", "nutricion", "psicologia", "odontologia", "optica"] as const;
export type AreaId = (typeof AREA_IDS)[number];

/** Tipo de profesional de la aplicación → área del sitio público. «otro» no tiene área. */
export const AREA_BY_PROFESSIONAL_TYPE: Record<string, AreaId> = {
  medico: "atencion-medica",
  nutriologo: "nutricion",
  psicologo: "psicologia",
  dentista: "odontologia",
  optica: "optica",
};

export function areaIdFor(professionalType: string): AreaId | null {
  return AREA_BY_PROFESSIONAL_TYPE[professionalType] ?? null;
}

export const AREA_LABEL: Record<AreaId, string> = {
  "atencion-medica": "Atención médica",
  nutricion: "Nutrición",
  psicologia: "Psicología",
  odontologia: "Odontología",
  optica: "Óptica",
};

export type Specialty = { slug: string; areaId: AreaId; label: string; sortOrder: number };

export const SPECIALTIES: Specialty[] = [
  { slug: "medicina-general", areaId: "atencion-medica", label: "Medicina general", sortOrder: 10 },
  { slug: "pediatria", areaId: "atencion-medica", label: "Pediatría", sortOrder: 20 },
  { slug: "dermatologia", areaId: "atencion-medica", label: "Dermatología", sortOrder: 30 },
  { slug: "nutricion-clinica", areaId: "nutricion", label: "Nutrición clínica", sortOrder: 10 },
  { slug: "nutricion-deportiva", areaId: "nutricion", label: "Nutrición deportiva", sortOrder: 20 },
  { slug: "psicologia-clinica", areaId: "psicologia", label: "Psicología clínica", sortOrder: 10 },
  { slug: "psicologia-infantil", areaId: "psicologia", label: "Psicología infantil", sortOrder: 20 },
  { slug: "terapia-de-pareja", areaId: "psicologia", label: "Terapia de pareja", sortOrder: 30 },
  { slug: "odontologia-general", areaId: "odontologia", label: "Odontología general", sortOrder: 10 },
  { slug: "odontopediatria", areaId: "odontologia", label: "Odontopediatría", sortOrder: 20 },
  { slug: "ortodoncia", areaId: "odontologia", label: "Ortodoncia", sortOrder: 30 },
  { slug: "optometria", areaId: "optica", label: "Optometría", sortOrder: 10 },
  { slug: "lentes-de-contacto", areaId: "optica", label: "Lentes de contacto", sortOrder: 20 },
];

export const SPECIALTY_LABEL: Record<string, string> = Object.fromEntries(SPECIALTIES.map((s) => [s.slug, s.label]));

export function specialtiesFor(areaId: AreaId | null): Specialty[] {
  return SPECIALTIES.filter((s) => s.areaId === areaId).sort((a, b) => a.sortOrder - b.sortOrder);
}

export const MODALITIES = [
  { value: "presencial", label: "Presencial" },
  { value: "en-linea", label: "En línea" },
] as const;
export type Modality = (typeof MODALITIES)[number]["value"];

export const PAYMENT_METHODS = [
  { value: "efectivo", label: "Efectivo" },
  { value: "tarjeta", label: "Tarjeta" },
  { value: "transferencia", label: "Transferencia" },
] as const;
export type DirectoryPaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

/** Orden canónico sin duplicados (igual que private.directory_canonical). */
export function canonical<T extends string>(items: readonly string[], order: readonly { value: T }[]): T[] {
  const set = new Set(items);
  return order.map((o) => o.value).filter((v) => set.has(v));
}

export type DirectoryStatus = "draft" | "published" | "withdrawn";

export const STATUS_INFO: Record<DirectoryStatus, { label: string; badge: string; description: string }> = {
  draft: { label: "Borrador", badge: "bg-amber-50 text-amber-900 ring-amber-300", description: "Aún no aparece en el directorio." },
  published: { label: "Publicado", badge: "bg-emerald-50 text-emerald-900 ring-emerald-300", description: "Aparece en el directorio público." },
  withdrawn: { label: "Retirado", badge: "bg-stone-100 text-stone-700 ring-stone-300", description: "Se retiró del directorio público." },
};

/** Requisitos que faltan para publicar (códigos de private.directory_problems). */
export const PROBLEM_MESSAGES: Record<string, string> = {
  missing_names: "Escribe el nombre y los apellidos públicos.",
  unsupported_area: "El tipo de profesional «Otro» no tiene área en el directorio. Cambia el tipo en Profesionales.",
  professional_inactive: "El profesional está desactivado.",
  missing_portrait: "Sube el retrato del profesional (es obligatorio).",
  missing_location: "Elige al menos una sede donde atiende.",
};

/** Campos que el propio profesional puede editar; lo demás solo Administración. */
export const PROFESSIONAL_EDITABLE_FIELDS = ["bio", "education", "experience", "languages", "portrait"] as const;

export const MAX_LOCATION_PHOTOS = 8;
