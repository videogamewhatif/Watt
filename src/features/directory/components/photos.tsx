"use client";

import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, TextField } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { DirectoryPhotoRow } from "@/lib/database.types";
import { deleteDirectoryPhoto, moveDirectoryPhoto, updateDirectoryPhoto, uploadDirectoryPhoto } from "../actions";
import { MAX_LOCATION_PHOTOS } from "../catalog";
import { useRunAction } from "./use-action";

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp";

/** Imagen de la app (original procesado, sin metadatos) para quien tiene acceso. */
export function DirectoryImage({ photo, className = "" }: { photo: Pick<DirectoryPhotoRow, "id" | "alt" | "width" | "height">; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- imagen privada servida por la app; next/image no aporta aquí.
    <img src={`/perfil-publico/foto/${photo.id}`} alt={photo.alt} width={photo.width} height={photo.height} className={className} loading="lazy" />
  );
}

/**
 * Subida de una foto: JPG, PNG o WebP de hasta 5 MB. El servidor la reescala a
 * 1600 px de ancho y elimina sus metadatos (EXIF, incluida la ubicación GPS).
 */
export function PhotoUploadForm({
  organizationId,
  target,
  ownerId,
  submitLabel,
}: {
  organizationId: string;
  target: "portrait" | "location";
  ownerId: string;
  submitLabel: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const { pending, error, fieldErrors, run, setError } = useRunAction();
  const [fileError, setFileError] = useState<string | null>(null);

  return (
    <form
      ref={form}
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const file = data.get("file");
        if (!(file instanceof File) || file.size === 0) return setFileError("Elige una foto.");
        if (file.size > MAX_BYTES) return setFileError("La foto pesa más de 5 MB. Elige una más ligera.");
        if (file.type && !ACCEPT.split(",").includes(file.type)) return setFileError("Formato no permitido. Usa JPG, PNG o WebP.");
        setFileError(null);
        setError(null);
        run(() => uploadDirectoryPhoto(data), () => form.current?.reset());
      }}
    >
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="target" value={target} />
      <input type="hidden" name="ownerId" value={ownerId} />
      {error && !Object.keys(fieldErrors).length ? <Alert tone="error">{error}</Alert> : null}
      <Field label="Foto" required hint="JPG, PNG o WebP, hasta 5 MB. Se quitan los metadatos (incluida la ubicación GPS)." error={fileError ?? fieldErrors.file}>
        {({ id, describedBy, invalid }) => (
          <input
            id={id}
            name="file"
            type="file"
            accept={ACCEPT}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line-strong file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium"
          />
        )}
      </Field>
      <TextField
        name="alt"
        label="Texto alternativo"
        required
        error={fieldErrors.alt}
        hint="Describe lo que se ve, para personas que usan lector de pantalla."
        placeholder={target === "portrait" ? "Ej. Retrato de Ana Lucía Ríos Peralta" : "Ej. Recepción con mostrador y área de registro"}
      />
      {target === "location" ? <TextField name="caption" label="Pie de foto (opcional)" error={fieldErrors.caption} placeholder="Ej. Sala de espera" maxLength={80} /> : null}
      <div>
        <Checkbox name="consent" label="Confirmo que en las fotos no aparecen pacientes ni personas sin su consentimiento." required />
        {fieldErrors.consent ? <p className="mt-1 text-sm font-medium text-red-700">{fieldErrors.consent}</p> : null}
      </div>
      <Button type="submit" pending={pending} icon={<ImagePlus className="size-4" aria-hidden />}>
        {submitLabel}
      </Button>
    </form>
  );
}

function PhotoDetailsForm({ organizationId, photo, withCaption }: { organizationId: string; photo: DirectoryPhotoRow; withCaption: boolean }) {
  const { pending, error, fieldErrors, run } = useRunAction();
  const [alt, setAlt] = useState(photo.alt);
  const [caption, setCaption] = useState(photo.caption ?? "");
  const dirty = alt !== photo.alt || caption !== (photo.caption ?? "");
  return (
    <form
      noValidate
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateDirectoryPhoto(organizationId, photo.id, { alt, caption }));
      }}
    >
      {error && !Object.keys(fieldErrors).length ? <Alert tone="error">{error}</Alert> : null}
      <TextField label="Texto alternativo" required value={alt} onChange={(e) => setAlt(e.target.value)} error={fieldErrors.alt} />
      {withCaption ? <TextField label="Pie de foto" value={caption} onChange={(e) => setCaption(e.target.value)} error={fieldErrors.caption} maxLength={80} /> : null}
      {dirty ? (
        <Button type="submit" size="sm" variant="secondary" pending={pending}>
          Guardar texto
        </Button>
      ) : null}
    </form>
  );
}

/** Retrato actual y formulario para subir uno nuevo (lo reemplaza). */
export function PortraitManager({ organizationId, profileId, portrait }: { organizationId: string; profileId: string; portrait: DirectoryPhotoRow | null }) {
  return (
    <div className="grid gap-6 md:grid-cols-[12rem_1fr]">
      <div className="space-y-3">
        {portrait ? (
          <DirectoryImage photo={portrait} className="aspect-square w-48 rounded-xl border border-line object-cover" />
        ) : (
          <div className="flex aspect-square w-48 items-center justify-center rounded-xl border border-dashed border-line-strong bg-sunken p-4 text-center text-sm text-muted">
            Sin retrato. Es obligatorio para publicar.
          </div>
        )}
        {portrait ? <PhotoDetailsForm organizationId={organizationId} photo={portrait} withCaption={false} /> : null}
      </div>
      <div>
        <h3 className="mb-3 text-sm font-semibold">{portrait ? "Reemplazar retrato" : "Subir retrato"}</h3>
        <PhotoUploadForm organizationId={organizationId} target="portrait" ownerId={profileId} submitLabel={portrait ? "Reemplazar retrato" : "Subir retrato"} />
      </div>
    </div>
  );
}

/** Fotos de las instalaciones de una sede: hasta 8, ordenables, con pie opcional. */
export function GalleryManager({ organizationId, locationId, photos }: { organizationId: string; locationId: string; photos: DirectoryPhotoRow[] }) {
  const { pending, error, run } = useRunAction();
  const [toDelete, setToDelete] = useState<DirectoryPhotoRow | null>(null);
  return (
    <div className="space-y-6">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {photos.length ? (
        <ol className="grid gap-4 sm:grid-cols-2">
          {photos.map((photo, i) => (
            <li key={photo.id} className="space-y-3 rounded-xl border border-line p-3">
              <DirectoryImage photo={photo} className="aspect-[4/3] w-full rounded-lg object-cover" />
              <div className="flex items-center gap-1">
                <span className="mr-auto text-xs text-muted">
                  Foto {i + 1} de {photos.length} · {photo.width}×{photo.height} px
                </span>
                <Button size="sm" variant="ghost" aria-label={`Mover antes la foto ${i + 1}`} disabled={pending || i === 0} onClick={() => run(() => moveDirectoryPhoto(organizationId, photo.id, -1))}>
                  <ArrowUp className="size-4" aria-hidden />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Mover después la foto ${i + 1}`}
                  disabled={pending || i === photos.length - 1}
                  onClick={() => run(() => moveDirectoryPhoto(organizationId, photo.id, 1))}
                >
                  <ArrowDown className="size-4" aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" aria-label={`Borrar la foto ${i + 1}`} disabled={pending} onClick={() => setToDelete(photo)}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
              <PhotoDetailsForm organizationId={organizationId} photo={photo} withCaption />
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">Aún no hay fotos de esta sede.</p>
      )}
      {photos.length < MAX_LOCATION_PHOTOS ? (
        <div className="rounded-xl border border-line bg-sunken/50 p-4">
          <h3 className="mb-3 text-sm font-semibold">Agregar foto ({photos.length} de {MAX_LOCATION_PHOTOS})</h3>
          <PhotoUploadForm organizationId={organizationId} target="location" ownerId={locationId} submitLabel="Subir foto" />
        </div>
      ) : (
        <p className="text-sm text-muted">Ya hay {MAX_LOCATION_PHOTOS} fotos, el máximo por sede.</p>
      )}
      <ConfirmDialog
        open={Boolean(toDelete)}
        title="¿Borrar esta foto?"
        confirmLabel="Borrar foto"
        pending={pending}
        onClose={() => setToDelete(null)}
        onConfirm={() => toDelete && run(() => deleteDirectoryPhoto(organizationId, toDelete.id), () => setToDelete(null))}
      >
        <p>Deja de estar disponible públicamente de inmediato, también en los perfiles ya publicados.</p>
      </ConfirmDialog>
    </div>
  );
}
