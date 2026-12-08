import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { PROBLEM_MESSAGES } from "@/features/directory/catalog";
import { ProfilePreview } from "@/features/directory/components/profile-preview";
import { toPublicProfessional } from "@/features/directory/contract";
import { mediaBaseUrl } from "@/features/directory/media/store";
import { type ProfileCheck, sectionAccess } from "@/features/directory/queries";
import { getAppContext } from "@/lib/session";

export const metadata: Metadata = { title: "Vista previa del perfil público" };

/** Origen ficticio para armar la vista previa si aún no hay origen de medios configurado. */
const PREVIEW_ORIGIN = "https://vista-previa.invalid";

export default async function DirectoryPreviewPage({ params }: PageProps<"/perfil-publico/vista-previa/[profileId]">) {
  const { profileId } = await params;
  const ctx = await getAppContext();
  if (sectionAccess(ctx) === "none" || !/^[0-9a-f-]{36}$/i.test(profileId)) notFound();
  const { data: profile } = await ctx.supabase.from("directory_profiles").select("id, professional_id, organization_id").eq("id", profileId).maybeSingle();
  if (!profile || profile.organization_id !== ctx.workspace.id) notFound();

  const [{ data: checkData }, { data: photos }] = await Promise.all([
    ctx.supabase.rpc("directory_profile_check", { p_profile_id: profileId }),
    ctx.supabase.from("directory_photos").select("id, public_path").eq("organization_id", ctx.workspace.id),
  ]);
  if (!checkData) notFound();
  const check = checkData as ProfileCheck;
  const origin = mediaBaseUrl() ?? PREVIEW_ORIGIN;
  const preview = toPublicProfessional(check.snapshot, origin);
  const byUrl = new Map((photos ?? []).map((p) => [`${origin}/publico/${p.public_path}`, `/perfil-publico/foto/${p.id}`]));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-2">
        <Link href={`/perfil-publico/${profile.professional_id}`} className="text-sm font-medium text-brand-700 hover:underline">
          ← Volver al perfil
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Vista previa</h1>
        <p className="text-sm text-muted">
          Así se publicaría con lo guardado hasta ahora. El diseño final lo pone el sitio público; aquí se muestran exactamente los datos que recibirá.
        </p>
      </div>
      {check.problems.length ? (
        <Alert tone="warning" title="Aún no se puede publicar:">
          <ul className="list-disc pl-5">
            {check.problems.map((p) => (
              <li key={p}>{PROBLEM_MESSAGES[p] ?? p}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {preview ? (
        <>
          <ProfilePreview profile={preview} photoSrc={(photo) => byUrl.get(photo.src) ?? null} />
          <details className="rounded-2xl border border-line bg-surface p-4">
            <summary className="cursor-pointer text-sm font-medium">Ver los datos exactos que entregará la API (JSON)</summary>
            <pre className="mt-3 max-h-[32rem] overflow-auto rounded-lg bg-sunken p-3 text-xs">{JSON.stringify(preview, null, 2)}</pre>
          </details>
        </>
      ) : (
        <Alert tone="info">Completa el nombre, el área y al menos una sede para ver la vista previa.</Alert>
      )}
    </div>
  );
}
