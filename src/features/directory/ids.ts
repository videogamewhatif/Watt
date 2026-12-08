// Identificadores públicos y slugs. Equivalentes a private.directory_public_id,
// private.directory_slug_base y private.directory_unique_slug (una prueba de
// base de datos verifica que den lo mismo).
import { createHash, randomBytes } from "node:crypto";

export type PublicIdPrefix = "prof" | "sede" | "srv";

/** Id público estable que no revela el UUID interno (p. ej. «prof_3f9a0c1b2d4e»). */
export function publicId(prefix: PublicIdPrefix, id: string): string {
  return `${prefix}_${createHash("sha256").update(`wattalis-directorio:${prefix}:${id}`).digest("hex").slice(0, 12)}`;
}

const HONORIFIC = /^-*(dra|dr|lic|lcda|lcdo|mtra|mtro|psic|nut|ing|c-d|cd|qfb|opt)-/;

/** «Dra. Ana Lucía Ríos Peralta» → «ana-lucia-rios-peralta». */
export function slugBase(value: string): string {
  const plain = value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  return plain.replace(HONORIFIC, "").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/g, "");
}

/** Primer slug libre: base, base-2, base-3… */
export function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
  let root = base.replace(/^-+|-+$/g, "");
  if (root.length < 3) root = `perfil-${root}`.replace(/-+$/g, "");
  let slug = root;
  for (let n = 2; taken(slug); n++) slug = `${root}-${n}`;
  return slug;
}

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Token aleatorio para nombres de archivo (32 hex). */
export function fileToken(): string {
  return randomBytes(16).toString("hex");
}

/** Clave privada del original procesado. */
export function draftKey(organizationId: string, token: string): string {
  return `borradores/${organizationId}/${token}.webp`;
}

/** Ruta pública relativa a «publico/» (retrato: p/…, instalaciones: s/…). */
export function publicPath(owner: { profileId: string } | { locationId: string }, token: string): string {
  return "profileId" in owner ? `p/${publicId("prof", owner.profileId)}/${token}.webp` : `s/${publicId("sede", owner.locationId)}/${token}.webp`;
}

/** Clave del objeto público en el almacenamiento (lo que sirve el origen de medios). */
export function publicKey(path: string): string {
  return `publico/${path}`;
}
