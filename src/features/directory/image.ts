import "server-only";
import sharp from "sharp";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_WIDTH = 1600;
/** Tope de alto para fotos muy verticales (la base acepta hasta 10 000 px). */
export const MAX_HEIGHT = 4000;
/** Evita imágenes «bomba» (dimensiones enormes en pocos bytes). */
const MAX_INPUT_PIXELS = 60_000_000;
export const ACCEPTED_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);

export type ImageRejection = "empty" | "too_large" | "unsupported_format" | "unreadable";

export const IMAGE_REJECTION_MESSAGE: Record<ImageRejection, string> = {
  empty: "Elige una foto.",
  too_large: "La foto pesa más de 5 MB. Elige una más ligera.",
  unsupported_format: "Formato no permitido. Usa una foto JPG, PNG o WebP.",
  unreadable: "No pudimos leer la foto. Prueba con otro archivo JPG, PNG o WebP.",
};

export class ImageRejectedError extends Error {
  constructor(readonly reason: ImageRejection) {
    super(IMAGE_REJECTION_MESSAGE[reason]);
  }
}

export type ProcessedImage = { data: Buffer; width: number; height: number; bytes: number; contentType: "image/webp" };

/**
 * Valida y prepara una foto para el directorio:
 *  - solo JPG, PNG o WebP (por su contenido, no por la extensión) y hasta 5 MB;
 *  - respeta la orientación de la cámara y reescala a un ancho máximo de 1600 px;
 *  - la vuelve a codificar en WebP SIN metadatos: se eliminan EXIF (incluida la
 *    ubicación GPS), XMP, IPTC y perfiles de color incrustados.
 */
export async function processImage(input: Uint8Array): Promise<ProcessedImage> {
  if (input.byteLength === 0) throw new ImageRejectedError("empty");
  if (input.byteLength > MAX_UPLOAD_BYTES) throw new ImageRejectedError("too_large");

  const options = { failOn: "error" as const, limitInputPixels: MAX_INPUT_PIXELS, animated: false };
  let format: string | undefined;
  try {
    format = (await sharp(input, options).metadata()).format;
  } catch {
    throw new ImageRejectedError("unsupported_format");
  }
  if (!format || !ACCEPTED_FORMATS.has(format)) throw new ImageRejectedError("unsupported_format");

  try {
    const { data, info } = await sharp(input, options)
      .rotate() // aplica la orientación EXIF antes de descartarla
      .resize({ width: MAX_WIDTH, height: MAX_HEIGHT, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, bytes: info.size, contentType: "image/webp" };
  } catch {
    throw new ImageRejectedError("unreadable");
  }
}
