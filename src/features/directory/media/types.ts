/**
 * Almacenamiento de las fotos del directorio.
 *  - «borradores/…»: originales procesados (sin EXIF). Privados; la app los
 *    muestra a quien tiene acceso mediante /perfil-publico/foto/[id].
 *  - «publico/…»: copias que sirve el origen de medios (CloudFront). Solo existen
 *    mientras una foto fija publicada las usa.
 */
export interface MediaStore {
  readonly kind: "s3" | "memory";
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: Uint8Array; contentType: string } | null>;
  copy(fromKey: string, toKey: string): Promise<void>;
  remove(keys: string[]): Promise<void>;
  /** Invalida la caché del CDN para esas claves (no-op en memoria). */
  invalidate(keys: string[]): Promise<void>;
}

/** Caché del CDN para las copias públicas. Cada foto tiene un nombre único que nunca se reutiliza. */
export const PUBLIC_CACHE_CONTROL = "public, max-age=86400";
