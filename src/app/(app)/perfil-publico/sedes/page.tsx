import { ChevronRight, MapPin, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LinkButton } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { loadLocations } from "@/features/directory/queries";
import { getAppContext } from "@/lib/session";

export const metadata: Metadata = { title: "Sedes del perfil público" };

export default async function LocationsPage() {
  const ctx = await getAppContext();
  if (!ctx.can.manageDirectory) notFound();
  const rows = await loadLocations(ctx);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link href="/perfil-publico" className="text-sm font-medium text-brand-700 hover:underline">
          ← Perfil público
        </Link>
      </div>
      <PageHeader
        title="Sedes"
        description="Datos públicos de cada consultorio: dirección, contacto, accesibilidad, ubicación en el mapa y fotos de las instalaciones. No cambian la agenda."
        actions={
          <LinkButton href="/perfil-publico/sedes/nueva" icon={<Plus className="size-4" aria-hidden />}>
            Nueva sede
          </LinkButton>
        }
      />
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface">
          <EmptyState icon={<MapPin className="size-6" aria-hidden />} title="Aún no hay sedes" action={<LinkButton href="/perfil-publico/sedes/nueva">Registrar la primera sede</LinkButton>}>
            Registra el consultorio donde atienden tus profesionales para poder publicar sus perfiles.
          </EmptyState>
        </div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {rows.map(({ location: l, profiles, photos }) => (
            <li key={l.id}>
              <Link href={`/perfil-publico/sedes/${l.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-sunken">
                <MapPin className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{l.name}</span>
                  <span className="block truncate text-sm text-muted">{[l.street, l.neighborhood, l.municipality, l.state].filter(Boolean).join(", ")}</span>
                </span>
                <span className="hidden text-right text-xs text-muted sm:block">
                  {profiles === 1 ? "1 perfil" : `${profiles} perfiles`}
                  <span className="block">{photos === 1 ? "1 foto" : `${photos} fotos`}</span>
                  {l.latitude === null ? <span className="block font-medium text-amber-800">Sin ubicación en el mapa</span> : null}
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
