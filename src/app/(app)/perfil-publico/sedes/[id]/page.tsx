import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Card, CardHeader } from "@/components/ui/layout";
import { LocationForm } from "@/features/directory/components/location-form";
import { GalleryManager } from "@/features/directory/components/photos";
import { getMediaStore, mediaBaseUrl } from "@/features/directory/media/store";
import { loadLocation } from "@/features/directory/queries";
import { getAppContext } from "@/lib/session";

export const metadata: Metadata = { title: "Sede" };

export default async function LocationPage({ params }: PageProps<"/perfil-publico/sedes/[id]">) {
  const { id } = await params;
  const ctx = await getAppContext();
  if (!ctx.can.manageDirectory || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await loadLocation(ctx, id);
  if (!data) notFound();
  const mediaReady = Boolean(getMediaStore() && mediaBaseUrl());
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-2">
        <Link href="/perfil-publico/sedes" className="text-sm font-medium text-brand-700 hover:underline">
          ← Sedes
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{data.location.name}</h1>
        <p className="text-sm text-muted">Los cambios llegan al directorio cuando se vuelven a publicar los perfiles que muestran esta sede.</p>
      </div>
      <Card>
        <CardHeader title="Datos de la sede" />
        <div className="p-5">
          <LocationForm organizationId={ctx.workspace.id} location={data.location} />
        </div>
      </Card>
      <Card>
        <CardHeader title="Fotos de las instalaciones" description="Hasta 8, en el orden en que se mostrarán. Sin pacientes ni personas sin su consentimiento." />
        <div className="p-5">
          {mediaReady ? (
            <GalleryManager organizationId={ctx.workspace.id} locationId={data.location.id} photos={data.photos} />
          ) : (
            <Alert tone="warning">El almacenamiento de fotos no está configurado.</Alert>
          )}
        </div>
      </Card>
    </div>
  );
}
