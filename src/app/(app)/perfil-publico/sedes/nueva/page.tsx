import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui/layout";
import { LocationForm } from "@/features/directory/components/location-form";
import { getAppContext } from "@/lib/session";

export const metadata: Metadata = { title: "Nueva sede" };

export default async function NewLocationPage() {
  const ctx = await getAppContext();
  if (!ctx.can.manageDirectory) notFound();
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-2">
        <Link href="/perfil-publico/sedes" className="text-sm font-medium text-brand-700 hover:underline">
          ← Sedes
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Nueva sede</h1>
      </div>
      <Card>
        <div className="p-5">
          <LocationForm organizationId={ctx.workspace.id} />
        </div>
      </Card>
    </div>
  );
}
