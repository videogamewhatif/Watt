import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Card, CardHeader } from "@/components/ui/layout";
import { areaIdFor } from "@/features/directory/catalog";
import { CreateProfileButton } from "@/features/directory/components/create-profile-button";
import { PortraitManager } from "@/features/directory/components/photos";
import { ProfileForm } from "@/features/directory/components/profile-form";
import { OfficeHoursEditor, ProfileLocationsEditor, ProfileServicesEditor } from "@/features/directory/components/profile-links";
import { PublishPanel } from "@/features/directory/components/publish-panel";
import { directoryPlanError, loadProfileEditor, sectionAccess } from "@/features/directory/queries";
import { getAppContext } from "@/lib/session";

export const metadata: Metadata = { title: "Perfil público" };

export default async function DirectoryProfilePage({ params }: PageProps<"/perfil-publico/[id]">) {
  const { id } = await params;
  const ctx = await getAppContext();
  if (sectionAccess(ctx) === "none" || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [data, planError] = await Promise.all([loadProfileEditor(ctx, id), directoryPlanError()]);
  // RLS: un profesional de otro espacio, o el perfil de otra persona, no existe para esta cuenta.
  if (!data) notFound();
  const { professional, isAdmin } = data;
  const orgId = ctx.workspace.id;

  const header = (
    <div className="space-y-2">
      {isAdmin ? (
        <Link href="/perfil-publico" className="text-sm font-medium text-brand-700 hover:underline">
          ← Perfil público
        </Link>
      ) : null}
      <h1 className="text-2xl font-semibold tracking-tight">Perfil público · {professional.display_name}</h1>
    </div>
  );

  if (!data.profile) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        {header}
        <Card>
          <CardHeader title="Aún no tiene perfil público" description="El perfil se crea como borrador: nada aparece en el directorio hasta publicarlo." />
          <div className="p-5">
            <CreateProfileButton organizationId={orgId} professionalId={professional.id} />
          </div>
        </Card>
      </div>
    );
  }

  const { profile, check } = data;
  const linkedLocations = data.links
    .map((l) => ({ link: l, location: data.locations.find((x) => x.id === l.location_id) }))
    .filter((x): x is { link: (typeof data.links)[number]; location: (typeof data.locations)[number] } => Boolean(x.location));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {header}
      {!isAdmin ? (
        <Alert tone="info">
          Puedes editar tu biografía, formación, trayectoria, idiomas y retrato, y publicar o retirar tu perfil. Los demás datos los edita Administración.
        </Alert>
      ) : null}
      {ctx.workspace.timezone !== "America/Mexico_City" ? (
        <Alert tone="warning">
          Este espacio usa la zona horaria {ctx.workspace.timezone.replace("_", " ")}. El directorio interpreta los horarios de atención como hora del centro de México.
        </Alert>
      ) : null}

      <Card>
        <CardHeader title="Publicación" />
        <div className="p-5">
          <PublishPanel
            organizationId={orgId}
            profileId={profile.id}
            status={profile.status}
            slug={profile.slug}
            publishedAt={profile.published_at}
            problems={check.problems}
            hasChanges={check.has_changes}
            outOfSync={data.outOfSync}
            planError={planError}
            mediaReady={data.mediaReady}
            timezone={ctx.workspace.timezone}
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Retrato" description="Obligatorio. Una foto del profesional, sin otras personas." />
        <div className="p-5">
          {data.mediaReady ? (
            <PortraitManager organizationId={orgId} profileId={profile.id} portrait={data.portrait} />
          ) : (
            <Alert tone="warning">El almacenamiento de fotos no está configurado.</Alert>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Datos del perfil" description="Los campos vacíos simplemente no se publican." />
        <div className="p-5">
          <ProfileForm organizationId={orgId} profile={profile} areaId={areaIdFor(professional.professional_type)} isAdmin={isAdmin} displayName={professional.display_name} />
        </div>
      </Card>

      <Card>
        <CardHeader title="Sedes" description="Dónde atiende, en orden. Los datos de cada sede se editan en Perfil público → Sedes." />
        <div className="p-5">
          <ProfileLocationsEditor organizationId={orgId} profileId={profile.id} locations={data.locations} links={data.links} readOnly={!isAdmin} />
        </div>
      </Card>

      <Card>
        <CardHeader title="Servicios" description="Del catálogo de servicios asignados al profesional. Publicar el precio es opcional." />
        <div className="p-5">
          <ProfileServicesEditor
            organizationId={orgId}
            profileId={profile.id}
            services={data.services}
            profileServices={data.profileServices}
            profileLocations={linkedLocations.map((x) => ({ id: x.location.id, name: x.location.name }))}
            readOnly={!isAdmin}
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Horario de atención" description="Horario informativo por sede. No cambia la agenda." />
        <div className="p-5">
          <OfficeHoursEditor
            organizationId={orgId}
            profileId={profile.id}
            profileLocations={linkedLocations.map((x) => ({ id: x.location.id, name: x.location.name, showHours: x.link.show_hours }))}
            hours={data.hours}
            agendaRules={data.rules}
            readOnly={!isAdmin}
          />
        </div>
      </Card>
    </div>
  );
}
