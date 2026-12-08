"use client";

import { Eye, RefreshCw, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { publishProfile, syncDirectoryMedia, withdrawProfile } from "../actions";
import { type DirectoryStatus, PROBLEM_MESSAGES, STATUS_INFO } from "../catalog";
import { DirectoryStatusBadge } from "./status-badge";
import { useRunAction } from "./use-action";

export function PublishPanel({
  organizationId,
  profileId,
  status,
  slug,
  publishedAt,
  problems,
  hasChanges,
  outOfSync,
  planError,
  mediaReady,
  timezone,
}: {
  organizationId: string;
  profileId: string;
  status: DirectoryStatus;
  slug: string;
  publishedAt: string | null;
  problems: string[];
  hasChanges: boolean;
  outOfSync: boolean;
  planError: string | null;
  mediaReady: boolean;
  timezone: string;
}) {
  const { pending, error, run } = useRunAction();
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const published = status === "published";
  const ready = problems.length === 0 && !planError && mediaReady;
  const when = publishedAt
    ? new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(publishedAt))
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <DirectoryStatusBadge status={status} />
        <span className="text-sm text-muted">{STATUS_INFO[status].description}</span>
        {published && hasChanges ? (
          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-900 ring-1 ring-sky-300 ring-inset">Hay cambios sin publicar</span>
        ) : null}
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="inline text-muted">Dirección (slug): </dt>
          <dd className="inline font-mono">{slug}</dd>
        </div>
        {when ? (
          <div>
            <dt className="inline text-muted">Última publicación: </dt>
            <dd className="inline">{when}</dd>
          </div>
        ) : null}
      </dl>

      {planError ? <Alert tone="warning">{planError}</Alert> : null}
      {!mediaReady ? <Alert tone="warning">El almacenamiento de fotos no está configurado; no se puede publicar.</Alert> : null}
      {problems.length ? (
        <Alert tone="warning" title="Para publicar falta:">
          <ul className="list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{PROBLEM_MESSAGES[p] ?? p}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {outOfSync ? (
        <Alert
          tone="warning"
          title="Fotos pendientes de sincronizar"
          action={
            <Button size="sm" variant="secondary" pending={pending} icon={<RefreshCw className="size-4" aria-hidden />} onClick={() => run(() => syncDirectoryMedia(organizationId))}>
              Sincronizar fotos
            </Button>
          }
        >
          Algunas fotos publicadas o retiradas no coinciden con el origen de medios.
        </Alert>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        <Link href={`/perfil-publico/vista-previa/${profileId}`} className={buttonClass("secondary")}>
          <Eye className="size-4" aria-hidden /> Vista previa
        </Link>
        <Button
          icon={<Send className="size-4" aria-hidden />}
          pending={pending}
          disabled={!ready || (published && !hasChanges)}
          onClick={() => run(() => publishProfile(organizationId, profileId))}
        >
          {published ? "Publicar cambios" : "Publicar"}
        </Button>
        {published ? (
          <Button variant="danger" icon={<Undo2 className="size-4" aria-hidden />} disabled={pending} onClick={() => setConfirmWithdraw(true)}>
            Retirar del directorio
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted">
        Publicar envía al directorio una copia fija de lo que ves en la vista previa. Lo que edites después queda como borrador hasta volver a publicar. El
        directorio se actualiza cada pocos minutos.
      </p>

      <ConfirmDialog
        open={confirmWithdraw}
        title="¿Retirar el perfil del directorio?"
        confirmLabel="Retirar"
        pending={pending}
        onClose={() => setConfirmWithdraw(false)}
        onConfirm={() => run(() => withdrawProfile(organizationId, profileId), () => setConfirmWithdraw(false))}
      >
        <p>El perfil deja de aparecer en la API del directorio de inmediato y sus fotos dejan de estar disponibles públicamente.</p>
        <p>La información no se borra: puedes volver a publicarlo cuando quieras (con la misma dirección).</p>
      </ConfirmDialog>
    </div>
  );
}
