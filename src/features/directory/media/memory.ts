import type { MediaStore } from "./types";

/** Almacén en memoria para desarrollo y el modo de prueba. Se pierde al reiniciar el servidor. */
export class MemoryMediaStore implements MediaStore {
  readonly kind = "memory" as const;
  private readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();

  async put(key: string, body: Uint8Array, contentType: string) {
    this.objects.set(key, { body: new Uint8Array(body), contentType });
  }

  async get(key: string) {
    return this.objects.get(key) ?? null;
  }

  async copy(fromKey: string, toKey: string) {
    const source = this.objects.get(fromKey);
    if (!source) throw new Error("media_not_found");
    this.objects.set(toKey, { ...source });
  }

  async remove(keys: string[]) {
    for (const key of keys) this.objects.delete(key);
  }

  async invalidate() {}

  /** Para pruebas y «Reiniciar datos». */
  has(key: string) {
    return this.objects.has(key);
  }

  clear() {
    this.objects.clear();
  }
}
