// Fotos del directorio: formatos, tamaño, reescalado y eliminación de metadatos.
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ImageRejectedError, MAX_UPLOAD_BYTES, processImage } from "@/features/directory/image";
import { uploadSchema } from "@/features/directory/validation";

/**
 * Inserta en un JPEG un bloque EXIF (APP1) con ubicación GPS: GPSLatitudeRef = N,
 * GPSLatitude = 19° 25' 10", GPSLongitudeRef = W, GPSLongitude = 99° 9' 40".
 */
function withGpsExif(jpeg: Buffer): Buffer {
  // Encabezado (8) + IFD0 (18) + IFD de GPS (54) + latitud (24) + longitud (24) = 128 bytes.
  const tiff = Buffer.alloc(128);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  // IFD0: una entrada, el apuntador al IFD de GPS (0x8825).
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x8825, 10);
  tiff.writeUInt16BE(4, 12); // LONG
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt32BE(26, 18);
  tiff.writeUInt32BE(0, 22);
  // IFD de GPS en 26: cuatro entradas.
  const entries: [number, number, number, number | string][] = [
    [0x0001, 2, 2, "N"],
    [0x0002, 5, 3, 80],
    [0x0003, 2, 2, "W"],
    [0x0004, 5, 3, 104],
  ];
  tiff.writeUInt16BE(entries.length, 26);
  entries.forEach(([tag, type, count, value], i) => {
    const at = 28 + i * 12;
    tiff.writeUInt16BE(tag, at);
    tiff.writeUInt16BE(type, at + 2);
    tiff.writeUInt32BE(count, at + 4);
    if (typeof value === "string") tiff.write(value, at + 8, "latin1");
    else tiff.writeUInt32BE(value, at + 8);
  });
  tiff.writeUInt32BE(0, 76);
  [19, 25, 10].forEach((n, i) => {
    tiff.writeUInt32BE(n, 80 + i * 8);
    tiff.writeUInt32BE(1, 84 + i * 8);
  });
  [99, 9, 40].forEach((n, i) => {
    tiff.writeUInt32BE(n, 104 + i * 8);
    tiff.writeUInt32BE(1, 108 + i * 8);
  });
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const header = Buffer.alloc(4);
  header.writeUInt16BE(0xffe1, 0);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), header, payload, jpeg.subarray(2)]);
}

const solid = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#5b8f86" } });

describe("processImage", () => {
  it("elimina EXIF (incluida la ubicación GPS), reescala a 1600 px y entrega el tamaño real", async () => {
    const input = withGpsExif(await solid(2400, 1800).jpeg().toBuffer());
    const before = await sharp(input).metadata();
    expect(before.exif, "la foto de prueba sí trae EXIF").toBeDefined();
    expect(before.exif!.includes(Buffer.from([0x88, 0x25])), "y un bloque GPS").toBe(true);

    const out = await processImage(input);
    const after = await sharp(out.data).metadata();
    expect(after.format).toBe("webp");
    expect(after.exif).toBeUndefined();
    expect(after.xmp).toBeUndefined();
    expect(after.icc).toBeUndefined();
    expect(out.data.includes(Buffer.from("Exif", "latin1"))).toBe(false);
    expect([out.width, out.height]).toEqual([1600, 1200]);
    expect([after.width, after.height]).toEqual([out.width, out.height]);
    expect(out.bytes).toBe(out.data.length);
  });

  it("borra datos de autor y respeta la orientación de la cámara antes de descartarla", async () => {
    const input = await solid(2400, 1800).withExif({ IFD0: { Artist: "Persona X", Copyright: "Dato privado" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect((await sharp(input).metadata()).orientation).toBe(6);
    const out = await processImage(input);
    const after = await sharp(out.data).metadata();
    expect(after.orientation).toBeUndefined();
    expect(out.data.includes(Buffer.from("Persona X"))).toBe(false);
    // 2400×1800 girada 90° se ve vertical: 1800×2400 → 1600×2133.
    expect([out.width, out.height]).toEqual([1600, 2133]);
  });

  it("acepta PNG y WebP y no agranda fotos pequeñas", async () => {
    const png = await processImage(await solid(800, 800).png().toBuffer());
    expect([png.width, png.height]).toEqual([800, 800]);
    const webp = await processImage(await solid(1200, 900).webp().toBuffer());
    expect([webp.width, webp.height]).toEqual([1200, 900]);
  });

  it("rechaza formatos no permitidos aunque digan ser imágenes", async () => {
    const gif = await solid(100, 100).gif().toBuffer();
    await expect(processImage(gif)).rejects.toMatchObject({ reason: "unsupported_format" });
    const tiff = await solid(100, 100).tiff().toBuffer();
    await expect(processImage(tiff)).rejects.toMatchObject({ reason: "unsupported_format" });
    await expect(processImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).rejects.toBeInstanceOf(ImageRejectedError);
    await expect(processImage(Buffer.from("no soy una imagen"))).rejects.toMatchObject({ reason: "unsupported_format" });
  });

  it("rechaza archivos vacíos y de más de 5 MB", async () => {
    await expect(processImage(new Uint8Array())).rejects.toMatchObject({ reason: "empty" });
    await expect(processImage(new Uint8Array(MAX_UPLOAD_BYTES + 1))).rejects.toMatchObject({ reason: "too_large" });
  });
});

describe("datos obligatorios al subir", () => {
  const base = { organizationId: crypto.randomUUID(), target: "location" as const, ownerId: crypto.randomUUID(), caption: "" };

  it("exige texto alternativo", () => {
    const result = uploadSchema.safeParse({ ...base, alt: "  ", consent: true });
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.path[0] === "alt")).toBe(true);
  });

  it("exige confirmar que no aparecen pacientes ni personas sin su consentimiento", () => {
    const result = uploadSchema.safeParse({ ...base, alt: "Sala de espera con sillas", consent: false });
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.path[0] === "consent")).toBe(true);
    expect(uploadSchema.safeParse({ ...base, alt: "Sala de espera con sillas", consent: true }).success).toBe(true);
  });
});
