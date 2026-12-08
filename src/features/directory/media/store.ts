import "server-only";
import { isDemoEnabled } from "@/lib/demo/personas";
import { MemoryMediaStore } from "./memory";
import { S3MediaStore } from "./s3";
import type { MediaStore } from "./types";

export type { MediaStore } from "./types";

const globalForMedia = globalThis as unknown as { __wattalisMediaS3?: S3MediaStore; __wattalisMediaMemory?: MemoryMediaStore };

function trimSlash(url: string) {
  return url.replace(/\/+$/, "");
}

/**
 * S3 si hay bucket configurado. Sin bucket, en desarrollo o con WATTALIS_DEMO=1,
 * un almacén en memoria (se pierde al reiniciar). En producción sin bucket: null
 * (la subida de fotos queda deshabilitada con un aviso).
 */
export function getMediaStore(): MediaStore | null {
  const bucket = process.env.WATTALIS_MEDIA_BUCKET?.trim();
  if (bucket) {
    globalForMedia.__wattalisMediaS3 ??= new S3MediaStore({
      bucket,
      region: process.env.WATTALIS_MEDIA_REGION?.trim() || process.env.AWS_REGION?.trim() || "us-east-1",
      distributionId: process.env.WATTALIS_MEDIA_CLOUDFRONT_DISTRIBUTION_ID?.trim() || null,
    });
    return globalForMedia.__wattalisMediaS3;
  }
  if (!isDemoEnabled()) return null;
  globalForMedia.__wattalisMediaMemory ??= new MemoryMediaStore();
  return globalForMedia.__wattalisMediaMemory;
}

/**
 * Origen https de las fotos públicas (WATTALIS_MEDIA_URL, p. ej.
 * https://media.wattalis.mx). La URL de cada foto es `${origen}/publico/${ruta}`.
 * En desarrollo, con el almacén en memoria, la sirve esta app en /medios-demo.
 */
export function mediaBaseUrl(): string | null {
  const configured = process.env.WATTALIS_MEDIA_URL?.trim();
  if (configured) {
    if (process.env.NODE_ENV === "production" && !configured.startsWith("https://")) return null;
    return trimSlash(configured);
  }
  if (getMediaStore()?.kind === "memory") {
    return `${trimSlash(process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000")}/medios-demo`;
  }
  return null;
}

export const MEDIA_NOT_CONFIGURED =
  "El almacenamiento de fotos no está configurado. Define WATTALIS_MEDIA_BUCKET y WATTALIS_MEDIA_URL (ver docs/PERFIL_PUBLICO.md).";

/** «Reiniciar datos» del modo de prueba: borra las fotos del almacén en memoria. */
export function resetDemoMedia() {
  globalForMedia.__wattalisMediaMemory?.clear();
}
