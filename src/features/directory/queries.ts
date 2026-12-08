import "server-only";
import { featureError } from "@/features/billing/server";
import type {
  DirectoryLocationRow,
  DirectoryOfficeHoursRow,
  DirectoryPhotoRow,
  DirectoryProfileLocationRow,
  DirectoryProfileRow,
  DirectoryProfileServiceRow,
  ProfessionalRow,
} from "@/lib/database.types";
import { directoryAccess } from "@/lib/permissions";
import type { AppContext } from "@/lib/session";
import { getMediaStore, mediaBaseUrl } from "./media/store";
import { mediaOutOfSync } from "./media/sync";

export type ProfileCheck = { snapshot: Record<string, unknown>; problems: string[]; has_changes: boolean };

/** Acceso a la sección para la cuenta en el espacio activo. */
export function sectionAccess(ctx: AppContext) {
  return directoryAccess(ctx.role, Boolean(ctx.ownProfessionalId));
}

/** ¿El plan incluye el perfil público? (null = sí; si no, el mensaje). */
export async function directoryPlanError() {
  return featureError("directory.profile", { write: true });
}

export async function loadDirectoryList(ctx: AppContext) {
  const { supabase, workspace } = ctx;
  const [{ data: professionals }, { data: profiles }, { data: types }, { data: locations }] = await Promise.all([
    supabase.from("professionals").select("id, display_name, professional_type, active, color").eq("organization_id", workspace.id).order("display_name"),
    supabase.from("directory_profiles").select("id, professional_id, slug, status, published_at").eq("organization_id", workspace.id),
    supabase.from("professional_types").select("code, label"),
    supabase.from("directory_locations").select("id").eq("organization_id", workspace.id),
  ]);
  const byProfessional = new Map((profiles ?? []).map((p) => [p.professional_id, p]));
  // Cambios sin publicar: solo para los publicados (compara la copia de trabajo con la foto fija).
  const changes = new Map<string, boolean>();
  await Promise.all(
    (profiles ?? [])
      .filter((p) => p.status === "published")
      .map(async (p) => {
        const { data } = await supabase.rpc("directory_profile_check", { p_profile_id: p.id });
        changes.set(p.id, Boolean((data as ProfileCheck | null)?.has_changes));
      }),
  );
  const typeLabel = Object.fromEntries((types ?? []).map((t) => [t.code, t.label]));
  return {
    locationsCount: locations?.length ?? 0,
    rows: (professionals ?? []).map((p) => {
      const profile = byProfessional.get(p.id) ?? null;
      return {
        professional: p,
        typeLabel: typeLabel[p.professional_type] ?? p.professional_type,
        profile,
        hasChanges: profile ? (changes.get(profile.id) ?? false) : false,
      };
    }),
  };
}

export type EditorData = Awaited<ReturnType<typeof loadProfileEditor>>;

export async function loadProfileEditor(ctx: AppContext, professionalId: string) {
  const { supabase, workspace } = ctx;
  const { data: professional } = await supabase
    .from("professionals")
    .select("*")
    .eq("id", professionalId)
    .eq("organization_id", workspace.id)
    .maybeSingle();
  if (!professional) return null;
  const isAdmin = ctx.role === "admin";
  const isOwn = professional.id === ctx.ownProfessionalId;
  if (!isAdmin && !isOwn) return null;

  const { data: profile } = await supabase.from("directory_profiles").select("*").eq("professional_id", professionalId).maybeSingle();
  const base = { professional: professional as ProfessionalRow, isAdmin, isOwn, mediaReady: Boolean(getMediaStore() && mediaBaseUrl()) };
  if (!profile) return { ...base, profile: null };

  const [{ data: locations }, { data: links }, { data: offered }, { data: profileServices }, { data: hours }, { data: photos }, { data: rules }, { data: check }, outOfSync] =
    await Promise.all([
      supabase.from("directory_locations").select("*").eq("organization_id", workspace.id).order("name"),
      supabase.from("directory_profile_locations").select("*").eq("profile_id", profile.id).order("sort_order"),
      supabase.from("professional_services").select("service_id").eq("professional_id", professionalId),
      supabase.from("directory_profile_services").select("*").eq("profile_id", profile.id).order("sort_order"),
      supabase.from("directory_office_hours").select("*").eq("profile_id", profile.id),
      supabase.from("directory_photos").select("*").eq("organization_id", workspace.id),
      supabase.from("availability_rules").select("weekday, start_time, end_time").eq("professional_id", professionalId),
      supabase.rpc("directory_profile_check", { p_profile_id: profile.id }),
      profile.status === "published" ? mediaOutOfSync(supabase, workspace.id) : Promise.resolve(false),
    ]);
  const serviceIds = (offered ?? []).map((o) => o.service_id);
  const { data: services } = serviceIds.length
    ? await supabase.from("services").select("id, name, duration_minutes, price, description, active").in("id", serviceIds).order("name")
    : { data: [] };

  const allPhotos = (photos ?? []) as DirectoryPhotoRow[];
  return {
    ...base,
    profile: profile as DirectoryProfileRow,
    locations: (locations ?? []) as DirectoryLocationRow[],
    links: (links ?? []) as DirectoryProfileLocationRow[],
    services: services ?? [],
    profileServices: (profileServices ?? []) as DirectoryProfileServiceRow[],
    hours: (hours ?? []) as DirectoryOfficeHoursRow[],
    portrait: allPhotos.find((p) => p.id === profile.portrait_photo_id) ?? null,
    locationPhotoCount: Object.fromEntries((locations ?? []).map((l) => [l.id, allPhotos.filter((p) => p.location_id === l.id).length])),
    rules: rules ?? [],
    check: (check as ProfileCheck | null) ?? { snapshot: {}, problems: [], has_changes: false },
    outOfSync,
  };
}

export async function loadLocations(ctx: AppContext) {
  const { supabase, workspace } = ctx;
  const [{ data: locations }, { data: links }, { data: photos }] = await Promise.all([
    supabase.from("directory_locations").select("*").eq("organization_id", workspace.id).order("name"),
    supabase.from("directory_profile_locations").select("location_id").eq("organization_id", workspace.id),
    supabase.from("directory_photos").select("location_id").eq("organization_id", workspace.id).not("location_id", "is", null),
  ]);
  return (locations ?? []).map((l) => ({
    location: l as DirectoryLocationRow,
    profiles: (links ?? []).filter((x) => x.location_id === l.id).length,
    photos: (photos ?? []).filter((x) => x.location_id === l.id).length,
  }));
}

export async function loadLocation(ctx: AppContext, id: string) {
  const { supabase, workspace } = ctx;
  const [{ data: location }, { data: photos }] = await Promise.all([
    supabase.from("directory_locations").select("*").eq("id", id).eq("organization_id", workspace.id).maybeSingle(),
    supabase.from("directory_photos").select("*").eq("location_id", id).order("sort_order").order("created_at"),
  ]);
  if (!location) return null;
  return { location: location as DirectoryLocationRow, photos: (photos ?? []) as DirectoryPhotoRow[] };
}
