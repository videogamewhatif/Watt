"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, fail, fieldErrorsFrom, ok } from "@/lib/action-result";
import type { DirectoryProfileUpdate } from "@/lib/database.types";
import { errorMessage, logError } from "@/lib/errors";
import { requireWorkspace, WORKSPACE_MISMATCH } from "@/lib/session";
import { PROBLEM_MESSAGES } from "./catalog";
import { draftKey, fileToken, publicKey, publicPath } from "./ids";
import { ACCEPTED_MIME, ImageRejectedError, MAX_UPLOAD_BYTES, processImage } from "./image";
import { getMediaStore, MEDIA_NOT_CONFIGURED, mediaBaseUrl } from "./media/store";
import { syncPublicMedia } from "./media/sync";
import { directoryPlanError, type ProfileCheck } from "./queries";
import { snapshotPhotoPaths } from "./snapshot";
import {
  locationSchema,
  officeHoursSchema,
  photoFieldsSchema,
  profileDetailsSchema,
  profileLocationsSchema,
  profileServicesSchema,
  uploadSchema,
} from "./validation";

const uuid = z.uuid();

function refresh() {
  revalidatePath("/perfil-publico", "layout");
}

function problemsMessage(problems: string[]) {
  return `Para publicar falta: ${problems.map((p) => PROBLEM_MESSAGES[p] ?? p).join(" ")}`;
}

// ---------------------------------------------------------------------------
// Perfil
// ---------------------------------------------------------------------------
export async function createDirectoryProfile(organizationId: string, professionalId: string): Promise<ActionResult<{ id: string }>> {
  if (!uuid.safeParse(professionalId).success) return fail("Profesional no válido.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { data, error } = await ctx.supabase.rpc("directory_create_profile", { p_professional_id: professionalId });
  if (error || !data) {
    logError("directory_create_profile", error);
    return fail(errorMessage(error));
  }
  refresh();
  return ok({ id: data }, "Perfil público creado como borrador.");
}

export async function saveProfileDetails(input: z.input<typeof profileDetailsSchema>): Promise<ActionResult> {
  const parsed = profileDetailsSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[issue.path.length - 1] ?? "_");
      fieldErrors[key] ??= issue.message;
    }
    return fail("Revisa los campos marcados.", { fieldErrors });
  }
  const v = parsed.data;
  const { ctx, mismatch } = await requireWorkspace(v.organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);

  const { data: profile } = await ctx.supabase.from("directory_profiles").select("id, slug, published_at, organization_id").eq("id", v.profileId).maybeSingle();
  if (!profile || profile.organization_id !== ctx.workspace.id) return fail("No encontramos el perfil o no tienes acceso a él.");

  const values: DirectoryProfileUpdate = {
    bio: v.professional.bio,
    education: v.professional.education,
    experience: v.professional.experience,
    languages: v.professional.languages,
  };
  // Los datos de Administración solo se envían si quien guarda es Administración
  // (la base lo vuelve a exigir: el profesional no puede cambiarlos).
  if (ctx.role === "admin" && v.admin) {
    const a = v.admin;
    Object.assign(values, {
      given_names: a.givenNames,
      family_names: a.familyNames,
      professional_title: a.professionalTitle,
      specialty_slugs: a.specialtySlugs,
      summary: a.summary,
      license_number: a.licenseNumber,
      modalities: a.modalities,
      payment_methods: a.paymentMethods,
      issues_invoice: a.issuesInvoice,
      insurers: a.insurers,
    } satisfies DirectoryProfileUpdate);
    if (a.slug && a.slug !== profile.slug) {
      if (profile.published_at) return fail("La dirección del perfil (slug) no cambia después de la primera publicación.");
      values.slug = a.slug;
    }
  }

  const { data, error } = await ctx.supabase.from("directory_profiles").update(values).eq("id", v.profileId).select("id");
  if (error || !data?.length) {
    logError("save_directory_profile", error);
    if (error?.code === "23505") return fail("Esa dirección (slug) ya la usa otro perfil.", { fieldErrors: { slug: "Ya está en uso." } });
    return fail(error ? errorMessage(error) : "No tienes permiso para editar este perfil.");
  }
  refresh();
  return ok(undefined, "Cambios guardados como borrador. Publica el perfil para que lleguen al directorio.");
}

export async function saveProfileLocations(organizationId: string, profileId: string, items: z.input<typeof profileLocationsSchema>): Promise<ActionResult> {
  const parsed = profileLocationsSchema.safeParse(items);
  if (!parsed.success || !uuid.safeParse(profileId).success) return fail("Revisa las sedes elegidas.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { error } = await ctx.supabase.rpc("directory_set_profile_locations", {
    p_profile_id: profileId,
    p_items: parsed.data.map((i) => ({ location_id: i.locationId, show_hours: i.showHours })),
  });
  if (error) {
    logError("directory_set_profile_locations", error);
    return fail(errorMessage(error));
  }
  refresh();
  return ok(undefined, "Sedes del perfil guardadas.");
}

export async function saveProfileServices(organizationId: string, profileId: string, items: z.input<typeof profileServicesSchema>): Promise<ActionResult> {
  const parsed = profileServicesSchema.safeParse(items);
  if (!parsed.success || !uuid.safeParse(profileId).success) return fail("Revisa los servicios elegidos.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { error } = await ctx.supabase.rpc("directory_set_profile_services", {
    p_profile_id: profileId,
    p_items: parsed.data.map((i) => ({ service_id: i.serviceId, show_price: i.showPrice, location_ids: i.locationIds })),
  });
  if (error) {
    logError("directory_set_profile_services", error);
    return fail(errorMessage(error));
  }
  refresh();
  return ok(undefined, "Servicios del perfil guardados.");
}

export async function saveOfficeHours(organizationId: string, profileId: string, hours: z.input<typeof officeHoursSchema>): Promise<ActionResult> {
  const parsed = officeHoursSchema.safeParse(hours);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Revisa el horario.");
  if (!uuid.safeParse(profileId).success) return fail("Perfil no válido.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { error } = await ctx.supabase.rpc("directory_set_office_hours", {
    p_profile_id: profileId,
    p_hours: parsed.data.map((h) => ({ location_id: h.locationId, weekday: h.weekday, opens: h.opens, closes: h.closes })),
  });
  if (error) {
    logError("directory_set_office_hours", error);
    return fail(errorMessage(error));
  }
  refresh();
  return ok(undefined, "Horario de atención guardado.");
}

// ---------------------------------------------------------------------------
// Publicación
// ---------------------------------------------------------------------------
export async function publishProfile(organizationId: string, profileId: string): Promise<ActionResult> {
  if (!uuid.safeParse(profileId).success) return fail("Perfil no válido.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const planError = await directoryPlanError();
  if (planError) return fail(planError);
  const store = getMediaStore();
  if (!store || !mediaBaseUrl()) return fail(MEDIA_NOT_CONFIGURED);

  const { data: checkData, error: checkError } = await ctx.supabase.rpc("directory_profile_check", { p_profile_id: profileId });
  if (checkError || !checkData) {
    logError("directory_profile_check", checkError);
    return fail(errorMessage(checkError));
  }
  const check = checkData as ProfileCheck;
  if (check.problems.length) return fail(problemsMessage(check.problems));

  // Primero las copias públicas: el perfil nunca se publica con fotos que no existan.
  const prepared = await syncPublicMedia(ctx.supabase, store, ctx.workspace.id, { onlyCopy: new Set(snapshotPhotoPaths(check.snapshot)) });
  if (!prepared.ok) return fail("No se pudieron preparar las fotos públicas. Intenta de nuevo en un momento.");

  const { error } = await ctx.supabase.rpc("directory_publish", { p_profile_id: profileId });
  if (error) {
    logError("directory_publish", error);
    if (error.message === "directory_not_ready" && error.details) return fail(problemsMessage(error.details.split(",")));
    return fail(errorMessage(error));
  }
  const cleanup = await syncPublicMedia(ctx.supabase, store, ctx.workspace.id);
  refresh();
  return ok(
    undefined,
    cleanup.ok
      ? "Perfil publicado. El directorio lo mostrará en su siguiente actualización (unos minutos)."
      : "Perfil publicado, pero algunas fotos antiguas no se pudieron retirar del origen de medios. Usa «Sincronizar fotos».",
  );
}

export async function withdrawProfile(organizationId: string, profileId: string): Promise<ActionResult> {
  if (!uuid.safeParse(profileId).success) return fail("Perfil no válido.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { error } = await ctx.supabase.rpc("directory_withdraw", { p_profile_id: profileId });
  if (error) {
    logError("directory_withdraw", error);
    return fail(errorMessage(error));
  }
  const store = getMediaStore();
  const cleanup = store ? await syncPublicMedia(ctx.supabase, store, ctx.workspace.id) : { ok: true };
  refresh();
  return ok(
    undefined,
    cleanup.ok
      ? "Perfil retirado: ya no aparece en la API del directorio y sus fotos dejaron de estar disponibles."
      : "Perfil retirado de la API. Algunas fotos no se pudieron retirar del origen de medios: usa «Sincronizar fotos».",
  );
}

export async function syncDirectoryMedia(organizationId: string): Promise<ActionResult> {
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const store = getMediaStore();
  if (!store) return fail(MEDIA_NOT_CONFIGURED);
  const result = await syncPublicMedia(ctx.supabase, store, ctx.workspace.id);
  refresh();
  return result.ok ? ok(undefined, "Fotos sincronizadas con el origen de medios.") : fail("No se pudieron sincronizar todas las fotos. Intenta de nuevo.");
}

// ---------------------------------------------------------------------------
// Fotos
// ---------------------------------------------------------------------------
export async function uploadDirectoryPhoto(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const parsed = uploadSchema.safeParse({
    organizationId: formData.get("organizationId"),
    target: formData.get("target"),
    ownerId: formData.get("ownerId"),
    alt: formData.get("alt") ?? "",
    caption: formData.get("caption") ?? "",
    consent: formData.get("consent") === "on" || formData.get("consent") === "true",
  });
  if (!parsed.success) return fail("Revisa los campos marcados.", { fieldErrors: fieldErrorsFrom(parsed.error.issues) });
  const v = parsed.data;
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Elige una foto.", { fieldErrors: { file: "Elige una foto." } });
  if (file.size > MAX_UPLOAD_BYTES) return fail("La foto pesa más de 5 MB.", { fieldErrors: { file: "Máximo 5 MB." } });
  if (file.type && !(ACCEPTED_MIME as readonly string[]).includes(file.type)) {
    return fail("Formato no permitido. Usa JPG, PNG o WebP.", { fieldErrors: { file: "Solo JPG, PNG o WebP." } });
  }

  const { ctx, mismatch } = await requireWorkspace(v.organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const store = getMediaStore();
  if (!store) return fail(MEDIA_NOT_CONFIGURED);

  // El dueño de la foto debe existir para esta cuenta (RLS) y ser del espacio activo.
  const owner =
    v.target === "portrait"
      ? (await ctx.supabase.from("directory_profiles").select("id, organization_id").eq("id", v.ownerId).maybeSingle()).data
      : (await ctx.supabase.from("directory_locations").select("id, organization_id").eq("id", v.ownerId).maybeSingle()).data;
  if (!owner || owner.organization_id !== ctx.workspace.id) return fail("No encontramos el perfil o la sede, o no tienes acceso.");

  let image;
  try {
    image = await processImage(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    if (e instanceof ImageRejectedError) return fail(e.message, { fieldErrors: { file: e.message } });
    throw e;
  }

  const token = fileToken();
  const ownerRef = v.target === "portrait" ? { profileId: v.ownerId } : { locationId: v.ownerId };
  const { data: row, error } = await ctx.supabase
    .from("directory_photos")
    .insert({
      organization_id: ctx.workspace.id,
      profile_id: v.target === "portrait" ? v.ownerId : null,
      location_id: v.target === "location" ? v.ownerId : null,
      storage_key: draftKey(ctx.workspace.id, token),
      public_path: publicPath(ownerRef, token),
      alt: v.alt,
      caption: v.target === "location" ? v.caption : null,
      width: image.width,
      height: image.height,
      bytes: image.bytes,
      consent_confirmed: true,
    })
    .select("id, storage_key")
    .single();
  if (error || !row) {
    logError("directory_photo_insert", error);
    return fail(errorMessage(error, "No tienes permiso para subir esta foto."));
  }

  try {
    await store.put(row.storage_key, image.data, image.contentType);
  } catch (e) {
    await ctx.supabase.from("directory_photos").delete().eq("id", row.id);
    logError("directory_photo_put", { message: e instanceof Error ? e.message : "error", code: "media" });
    return fail("No se pudo guardar la foto. Intenta de nuevo.");
  }

  if (v.target === "portrait") {
    const { error: linkError } = await ctx.supabase.from("directory_profiles").update({ portrait_photo_id: row.id }).eq("id", v.ownerId);
    if (linkError) {
      await ctx.supabase.from("directory_photos").delete().eq("id", row.id);
      await store.remove([row.storage_key]).catch(() => {});
      logError("directory_portrait_link", linkError);
      return fail(errorMessage(linkError));
    }
    // El retrato anterior se borra si ninguna foto fija publicada lo usa.
    await syncPublicMedia(ctx.supabase, store, ctx.workspace.id);
  }
  refresh();
  return ok(
    { id: row.id },
    v.target === "portrait" ? "Retrato guardado sin metadatos. Publica el perfil para que llegue al directorio." : "Foto guardada sin metadatos.",
  );
}

export async function updateDirectoryPhoto(organizationId: string, photoId: string, fields: z.input<typeof photoFieldsSchema>): Promise<ActionResult> {
  const parsed = photoFieldsSchema.safeParse(fields);
  if (!parsed.success) return fail("Revisa los campos marcados.", { fieldErrors: fieldErrorsFrom(parsed.error.issues) });
  if (!uuid.safeParse(photoId).success) return fail("Foto no válida.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { data: photo } = await ctx.supabase.from("directory_photos").select("location_id").eq("id", photoId).maybeSingle();
  const { data, error } = await ctx.supabase
    .from("directory_photos")
    .update({ alt: parsed.data.alt, caption: photo?.location_id ? parsed.data.caption : null })
    .eq("id", photoId)
    .select("id");
  if (error || !data?.length) {
    logError("directory_photo_update", error);
    return fail(error ? errorMessage(error) : "No tienes permiso para editar esta foto.");
  }
  refresh();
  return ok(undefined, "Foto actualizada. Publica de nuevo los perfiles para que el cambio llegue al directorio.");
}

export async function moveDirectoryPhoto(organizationId: string, photoId: string, direction: -1 | 1): Promise<ActionResult> {
  if (!uuid.safeParse(photoId).success) return fail("Foto no válida.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { data: photo } = await ctx.supabase.from("directory_photos").select("location_id").eq("id", photoId).maybeSingle();
  if (!photo?.location_id) return fail("No encontramos la foto.");
  const { data: photos } = await ctx.supabase
    .from("directory_photos")
    .select("id")
    .eq("location_id", photo.location_id)
    .order("sort_order")
    .order("created_at");
  const ids = (photos ?? []).map((p) => p.id);
  const from = ids.indexOf(photoId);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return ok(undefined);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  for (const [index, id] of ids.entries()) {
    const { error } = await ctx.supabase.from("directory_photos").update({ sort_order: index }).eq("id", id);
    if (error) {
      logError("directory_photo_order", error);
      return fail(errorMessage(error));
    }
  }
  refresh();
  return ok(undefined, "Orden actualizado.");
}

export async function deleteDirectoryPhoto(organizationId: string, photoId: string): Promise<ActionResult> {
  if (!uuid.safeParse(photoId).success) return fail("Foto no válida.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { data: photo } = await ctx.supabase.from("directory_photos").select("storage_key, public_path, public_copy").eq("id", photoId).maybeSingle();
  if (!photo) return fail("No encontramos la foto o no tienes acceso a ella.");
  // La base la quita también de las fotos fijas publicadas.
  const { data, error } = await ctx.supabase.from("directory_photos").delete().eq("id", photoId).select("id");
  if (error || !data?.length) {
    logError("directory_photo_delete", error);
    return fail(error ? errorMessage(error) : "No tienes permiso para borrar esta foto.");
  }
  const store = getMediaStore();
  if (store) {
    const pub = publicKey(photo.public_path);
    try {
      await store.remove([photo.storage_key, pub]);
      if (photo.public_copy) await store.invalidate([pub]);
    } catch (e) {
      logError("directory_photo_remove", { message: e instanceof Error ? e.message : "error", code: "media" });
    }
  }
  refresh();
  return ok(undefined, "Foto borrada. Ya no está disponible públicamente.");
}

// ---------------------------------------------------------------------------
// Sedes
// ---------------------------------------------------------------------------
export async function saveLocation(input: z.input<typeof locationSchema>): Promise<ActionResult<{ id: string }>> {
  const parsed = locationSchema.safeParse(input);
  if (!parsed.success) return fail("Revisa los campos marcados.", { fieldErrors: fieldErrorsFrom(parsed.error.issues) });
  const v = parsed.data;
  const { ctx, mismatch } = await requireWorkspace(v.organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const values = {
    name: v.name,
    street: v.street,
    neighborhood: v.neighborhood,
    municipality: v.municipality,
    city: v.city,
    state: v.state,
    postal_code: v.postalCode,
    reference: v.reference,
    phone: v.phone,
    email: v.email,
    latitude: v.latitude,
    longitude: v.longitude,
    wheelchair_accessible: v.wheelchairAccessible,
    parking: v.parking,
  };
  const { data, error } = v.id
    ? await ctx.supabase.from("directory_locations").update(values).eq("id", v.id).select("id")
    : await ctx.supabase.from("directory_locations").insert({ ...values, organization_id: ctx.workspace.id }).select("id");
  if (error || !data?.length) {
    logError("save_directory_location", error);
    return fail(error ? errorMessage(error) : "No tienes permiso para editar esta sede.");
  }
  refresh();
  return ok({ id: data[0].id }, v.id ? "Sede actualizada. Publica de nuevo los perfiles que la muestran." : "Sede registrada.");
}

export async function deleteLocation(organizationId: string, locationId: string): Promise<ActionResult> {
  if (!uuid.safeParse(locationId).success) return fail("Sede no válida.");
  const { ctx, mismatch } = await requireWorkspace(organizationId);
  if (mismatch) return fail(WORKSPACE_MISMATCH);
  const { data: photos } = await ctx.supabase.from("directory_photos").select("storage_key, public_path, public_copy").eq("location_id", locationId);
  const { data, error } = await ctx.supabase.from("directory_locations").delete().eq("id", locationId).select("id");
  if (error || !data?.length) {
    logError("delete_directory_location", error);
    return fail(error ? errorMessage(error) : "No tienes permiso para borrar esta sede.");
  }
  const store = getMediaStore();
  if (store && photos?.length) {
    try {
      await store.remove(photos.flatMap((p) => [p.storage_key, publicKey(p.public_path)]));
      const published = photos.filter((p) => p.public_copy).map((p) => publicKey(p.public_path));
      if (published.length) await store.invalidate(published);
    } catch (e) {
      logError("directory_location_media", { message: e instanceof Error ? e.message : "error", code: "media" });
    }
  }
  refresh();
  return ok(undefined, "Sede borrada.");
}
