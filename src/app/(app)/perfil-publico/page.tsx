import { ChevronRight, Globe, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { LinkButton } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { DirectoryStatusBadge } from "@/features/directory/components/status-badge";
import { directoryPlanError, loadDirectoryList, sectionAccess } from "@/features/directory/queries";
import { getAppContext } from "@/lib/session";

export const metadata: Metadata = { title: "Perfil público" };

export default async function DirectoryPage() {
  const ctx = await getAppContext();
  const access = sectionAccess(ctx);
  if (access === "none") notFound();
  // El profesional va directo a su propio perfil.
  if (access === "own") redirect(`/perfil-publico/${ctx.ownProfessionalId}`);

  const [{ rows, locationsCount }, planError] = await Promise.all([loadDirectoryList(ctx), directoryPlanError()]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Perfil público"
        description="Perfiles de tus profesionales en el directorio público de Wattalis, donde los pacientes buscan por especialidad y ubicación. Solo se muestra lo que publiques."
        actions={
          <LinkButton href="/perfil-publico/sedes" variant="secondary" icon={<MapPin className="size-4" aria-hidden />}>
            Sedes
          </LinkButton>
        }
      />
      {planError ? <Alert tone="warning">{planError}</Alert> : null}
      {locationsCount === 0 ? (
        <Alert
          tone="info"
          title="Registra primero tus sedes"
          action={
            <LinkButton href="/perfil-publico/sedes/nueva" size="sm" variant="secondary">
              Registrar sede
            </LinkButton>
          }
        >
          Cada perfil necesita al menos una sede (dirección, contacto y ubicación en el mapa) para publicarse.
        </Alert>
      ) : null}
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface">
          <EmptyState icon={<Globe className="size-6" aria-hidden />} title="Aún no hay profesionales">
            Registra profesionales para crear sus perfiles públicos.
          </EmptyState>
        </div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {rows.map(({ professional: p, typeLabel, profile, hasChanges }) => (
            <li key={p.id}>
              <Link href={`/perfil-publico/${p.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-sunken">
                <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: p.color }} />
                <span className="min-w-0 flex-1">
                  <span className={`block font-semibold ${p.active ? "" : "text-muted"}`}>
                    {p.display_name}
                    {p.active ? "" : " · Inactivo"}
                  </span>
                  <span className="block truncate text-sm text-muted">
                    {typeLabel}
                    {profile ? ` · /${profile.slug}` : ""}
                  </span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  {profile ? <DirectoryStatusBadge status={profile.status} /> : <span className="text-xs text-muted">Sin perfil</span>}
                  {hasChanges ? <span className="text-xs font-medium text-sky-800">Cambios sin publicar</span> : null}
                </span>
                <ChevronRight className="size-4 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
