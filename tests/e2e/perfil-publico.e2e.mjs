// Recorrido E2E del perfil público en un navegador real (opcional, como el de suscripciones).
// Requiere el servidor en modo de prueba con un token de directorio y playwright-core:
//   WATTALIS_DIRECTORY_TOKEN=<token> npm run dev
//   E2E_DIRECTORY_TOKEN=<token> node tests/e2e/perfil-publico.e2e.mjs
// Usa datos ficticios en memoria: conviene reiniciar el servidor antes de correrlo.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import sharp from "sharp";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const TOKEN = process.env.E2E_DIRECTORY_TOKEN ?? "";
const OUT = new URL("../../.tmp/e2e/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const exe = process.env.CHROMIUM_PATH || undefined;
const P = { laura: "a0000000-0000-4000-8000-000000000001", mario: "a0000000-0000-4000-8000-000000000002", ana: "a0000000-0000-4000-8000-000000000003" };
const ANA_PROFESSIONAL = "c0000000-0000-4000-8000-000000000001";
const API = `${BASE}/api/public/directory/professionals`;

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "✔" : "✘"} ${name}${extra ? ` — ${extra}` : ""}`);
};
const api = (path = "", token = TOKEN) => fetch(`${API}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

/** JPEG de 2400×1800 con datos de autor en EXIF (deben desaparecer al subir). */
async function photoWithExif() {
  return sharp({ create: { width: 2400, height: 1800, channels: 3, background: "#4f8a80" } })
    .withExif({ IFD0: { Artist: "Persona de prueba", Copyright: "Dato privado" } })
    .jpeg()
    .toBuffer();
}

const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const CLINIC = "b0000000-0000-4000-8000-000000000001";
async function ctxAs(persona, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, locale: "es-MX" });
  // Siempre en Clínica Arboleda (Mario es Recepción ahí y Administración en otro espacio).
  if (persona)
    await ctx.addCookies([
      { name: "wattalis_demo", value: P[persona], url: BASE },
      { name: "wattalis_espacio", value: CLINIC, url: BASE },
    ]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, errors };
}
const toast = (page, text) => page.getByRole("status").filter({ hasText: text }).first().waitFor();

try {
  // --- API sin token --------------------------------------------------------
  check("API sin token → 401", (await api("", "")).status === 401);
  check("API con token equivocado → 401", (await api("", "otro")).status === 401);
  const empty = await (await api()).json();
  check("Borrador: la API no lo entrega", Array.isArray(empty.professionals) && empty.professionals.length === 0);
  check("Borrador: el slug da 404", (await api("/ana-ruiz-demo")).status === 404);

  // --- Administración --------------------------------------------------------
  const admin = await ctxAs("laura");
  await admin.page.goto(`${BASE}/perfil-publico`);
  check("Administración ve «Perfil público» en el menú", await admin.page.getByRole("link", { name: "Perfil público" }).first().isVisible());
  check("La lista muestra el borrador de Ana Ruiz", await admin.page.getByText("Borrador").first().isVisible());
  await admin.page.screenshot({ path: `${OUT}perfil-publico-lista.png`, fullPage: true });

  await admin.page.goto(`${BASE}/perfil-publico/${ANA_PROFESSIONAL}`);
  check("Falta el retrato para publicar", await admin.page.getByText("Sube el retrato del profesional (es obligatorio).").isVisible());
  check("«Publicar» deshabilitado sin retrato", await admin.page.getByRole("button", { name: "Publicar", exact: true }).isDisabled());

  const portrait = admin.page.locator("form").filter({ has: admin.page.getByRole("button", { name: "Subir retrato" }) });
  // Formato no permitido.
  const gif = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#000" } }).gif().toBuffer();
  await portrait.locator('input[type="file"]').setInputFiles({ name: "animado.gif", mimeType: "image/gif", buffer: gif });
  await portrait.getByLabel("Texto alternativo").fill("Retrato de prueba");
  await portrait.getByRole("button", { name: "Subir retrato" }).click();
  check("Rechaza GIF", await portrait.getByText("Formato no permitido. Usa JPG, PNG o WebP.").isVisible());
  // Sin consentimiento.
  await portrait.locator('input[type="file"]').setInputFiles({ name: "retrato.jpg", mimeType: "image/jpeg", buffer: await photoWithExif() });
  await portrait.getByRole("button", { name: "Subir retrato" }).click();
  await portrait.getByText("Confirma que en las fotos no aparecen pacientes").waitFor();
  check("Exige la casilla de consentimiento", true);
  // Correcta.
  await portrait.getByLabel("Confirmo que en las fotos no aparecen pacientes").check();
  await portrait.getByRole("button", { name: "Subir retrato" }).click();
  await toast(admin.page, "Retrato guardado sin metadatos");
  check("Sube el retrato", true);

  await admin.page.getByRole("button", { name: "Publicar", exact: true }).click();
  await toast(admin.page, "Perfil publicado");
  check("Publica el perfil", true);
  await admin.page.screenshot({ path: `${OUT}perfil-publico-editor.png`, fullPage: true });

  // --- API publicada ---------------------------------------------------------
  const res = await api();
  const list = await res.json();
  check("API: 200 con Cache-Control privado y ETag", res.status === 200 && res.headers.get("cache-control") === "private, max-age=60" && Boolean(res.headers.get("etag")));
  check("API: 304 con If-None-Match", (await fetch(API, { headers: { authorization: `Bearer ${TOKEN}`, "if-none-match": res.headers.get("etag") } })).status === 304);
  const ana = list.professionals[0];
  check("API: entrega el perfil publicado", list.professionals.length === 1 && ana?.slug === "ana-ruiz-demo" && ana.isDemo === false);
  const img = await fetch(ana.photo.src);
  const bytes = Buffer.from(await img.arrayBuffer());
  const meta = await sharp(bytes).metadata();
  check("Foto pública servida por el origen de medios", img.status === 200 && img.headers.get("content-type") === "image/webp", ana.photo.src);
  check("Foto pública sin EXIF ni datos de autor, máx. 1600 px", !meta.exif && !bytes.includes(Buffer.from("Persona de prueba")) && meta.width === 1600 && meta.width === ana.photo.width && meta.height === ana.photo.height);

  await admin.page.getByRole("link", { name: "Vista previa" }).click();
  await admin.page.getByText("Ver los datos exactos que entregará la API (JSON)").waitFor();
  check("Vista previa con el JSON de la API", true);
  await admin.page.screenshot({ path: `${OUT}perfil-publico-vista-previa.png`, fullPage: true });

  await admin.page.goto(`${BASE}/perfil-publico/sedes`);
  await admin.page.getByRole("link", { name: /Clínica Arboleda/ }).click();
  await admin.page.locator(".leaflet-container").waitFor();
  check("Sede con mapa y pin", await admin.page.locator(".leaflet-marker-icon").isVisible());
  check("Sin errores de JavaScript (Administración)", admin.errors.length === 0, admin.errors.join(" | "));

  // --- Recepción -------------------------------------------------------------
  const reception = await ctxAs("mario");
  await reception.page.goto(`${BASE}/inicio`);
  check("Recepción no ve «Perfil público» en el menú", (await reception.page.getByRole("link", { name: "Perfil público" }).count()) === 0);
  // Con streaming (loading.tsx) el código HTTP ya salió como 200; se muestra la página «No encontramos…», como en el resto de la app.
  await reception.page.goto(`${BASE}/perfil-publico`);
  check(
    "Recepción: acceso directo → «No encontramos esta página», sin contenido de la sección",
    (await reception.page.getByRole("heading", { name: "No encontramos esta página" }).isVisible()) && (await reception.page.getByText("Perfiles de tus profesionales").count()) === 0,
  );

  // --- Profesional -----------------------------------------------------------
  const pro = await ctxAs("ana", { width: 390, height: 844 });
  await pro.page.goto(`${BASE}/perfil-publico`);
  await pro.page.waitForURL(`**/perfil-publico/${ANA_PROFESSIONAL}`);
  check("El profesional entra directo a su perfil", true);
  check("Los datos de Administración están deshabilitados", await pro.page.getByLabel("Apellidos").isDisabled());
  check("Teléfono: sin desplazamiento horizontal", await pro.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await pro.page.screenshot({ path: `${OUT}perfil-publico-profesional-movil.png`, fullPage: true });
  await pro.page.getByRole("button", { name: "Retirar del directorio" }).click();
  await pro.page.getByRole("dialog").getByRole("button", { name: "Retirar" }).click();
  await toast(pro.page, "Perfil retirado");
  check("El profesional retira su perfil", true);
  check("Retirado: la API ya no lo entrega", (await (await api()).json()).professionals.length === 0 && (await api("/ana-ruiz-demo")).status === 404);
  check("Retirado: la foto deja de estar disponible", (await fetch(ana.photo.src)).status === 404);
  check("Sin errores de JavaScript (Profesional)", pro.errors.length === 0, pro.errors.join(" | "));
} catch (error) {
  check("Recorrido completo", false, error instanceof Error ? error.message : String(error));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verificaciones correctas. Capturas en ${OUT}`);
process.exit(failed ? 1 : 0);
