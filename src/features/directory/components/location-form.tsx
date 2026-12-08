"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Select, TextField } from "@/components/ui/field";
import type { DirectoryLocationRow } from "@/lib/database.types";
import { deleteLocation, saveLocation } from "../actions";
import { MEXICAN_STATES } from "../validation";
import { MapPicker } from "./map-picker";
import { useRunAction } from "./use-action";

const triState = (v: boolean | null) => (v === null ? "unset" : v ? "yes" : "no");

export function LocationForm({ organizationId, location }: { organizationId: string; location?: DirectoryLocationRow }) {
  const router = useRouter();
  const { pending, error, fieldErrors, run } = useRunAction();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [v, setV] = useState({
    name: location?.name ?? "",
    street: location?.street ?? "",
    neighborhood: location?.neighborhood ?? "",
    municipality: location?.municipality ?? "",
    city: location?.city ?? "",
    state: location?.state ?? "",
    postalCode: location?.postal_code ?? "",
    reference: location?.reference ?? "",
    phone: location?.phone ?? "",
    email: location?.email ?? "",
    latitude: location?.latitude != null ? String(location.latitude) : "",
    longitude: location?.longitude != null ? String(location.longitude) : "",
    wheelchairAccessible: triState(location?.wheelchair_accessible ?? null) as "yes" | "no" | "unset",
    parking: triState(location?.parking ?? null) as "yes" | "no" | "unset",
  });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [key]: e.target.value }));
  const num = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveLocation({ organizationId, id: location?.id ?? null, ...v }),
          (data) => {
            if (!location) router.push(`/perfil-publico/sedes/${data.id}`);
          },
        );
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Nombre de la sede" required value={v.name} onChange={set("name")} error={fieldErrors.name} placeholder="Ej. Consultorio Roma" className="sm:col-span-2" />
        <TextField label="Calle y número" value={v.street} onChange={set("street")} error={fieldErrors.street} placeholder="Ej. Calle Ejemplo 101, interior 3" />
        <TextField label="Colonia" value={v.neighborhood} onChange={set("neighborhood")} error={fieldErrors.neighborhood} />
        <TextField label="Municipio o alcaldía" required value={v.municipality} onChange={set("municipality")} error={fieldErrors.municipality} />
        <TextField label="Ciudad" required value={v.city} onChange={set("city")} error={fieldErrors.city} />
        <Field label="Estado" required error={fieldErrors.state}>
          {({ id, describedBy, invalid }) => (
            <Select id={id} aria-describedby={describedBy} invalid={invalid} value={v.state} onChange={set("state")}>
              <option value="">Elige el estado</option>
              {MEXICAN_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <TextField label="Código postal" inputMode="numeric" maxLength={5} value={v.postalCode} onChange={set("postalCode")} error={fieldErrors.postalCode} />
        <TextField label="Referencia para llegar" value={v.reference} onChange={set("reference")} error={fieldErrors.reference} placeholder="Ej. Frente al parque" className="sm:col-span-2" />
        <TextField label="Teléfono público" type="tel" inputMode="tel" value={v.phone} onChange={set("phone")} error={fieldErrors.phone} hint="10 dígitos." />
        <TextField label="Correo público" type="email" value={v.email} onChange={set("email")} error={fieldErrors.email} hint="No uses correos de acceso a la app." />
        <Field label="Acceso para silla de ruedas">
          {({ id }) => (
            <Select id={id} value={v.wheelchairAccessible} onChange={set("wheelchairAccessible")}>
              <option value="unset">No indicar</option>
              <option value="yes">Sí</option>
              <option value="no">No</option>
            </Select>
          )}
        </Field>
        <Field label="Estacionamiento">
          {({ id }) => (
            <Select id={id} value={v.parking} onChange={set("parking")}>
              <option value="unset">No indicar</option>
              <option value="yes">Sí</option>
              <option value="no">No</option>
            </Select>
          )}
        </Field>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Ubicación en el mapa</legend>
        <p className="text-sm text-muted">Haz clic en el mapa o arrastra el pin hasta la entrada de la sede. Se usa para «cerca de mí».</p>
        <MapPicker latitude={num(v.latitude)} longitude={num(v.longitude)} onChange={(lat, lng) => setV((s) => ({ ...s, latitude: String(lat), longitude: String(lng) }))} />
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Latitud" inputMode="decimal" value={v.latitude} onChange={set("latitude")} error={fieldErrors.latitude} className="w-40" />
          <TextField label="Longitud" inputMode="decimal" value={v.longitude} onChange={set("longitude")} error={fieldErrors.longitude} className="w-40" />
          {v.latitude || v.longitude ? (
            <Button variant="ghost" onClick={() => setV((s) => ({ ...s, latitude: "", longitude: "" }))}>
              Quitar ubicación
            </Button>
          ) : null}
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" pending={pending}>
          {location ? "Guardar sede" : "Registrar sede"}
        </Button>
        {location ? (
          <Button variant="ghost" icon={<Trash2 className="size-4" aria-hidden />} disabled={pending} onClick={() => setConfirmDelete(true)}>
            Borrar sede
          </Button>
        ) : null}
      </div>

      {location ? (
        <ConfirmDialog
          open={confirmDelete}
          title={`¿Borrar «${location.name}»?`}
          confirmLabel="Borrar sede"
          pending={pending}
          onClose={() => setConfirmDelete(false)}
          onConfirm={() =>
            run(
              () => deleteLocation(organizationId, location.id),
              () => router.push("/perfil-publico/sedes"),
            )
          }
        >
          <p>Se borran también sus fotos y su horario de atención en los perfiles. No afecta la agenda.</p>
          <p>Si aparece en un perfil publicado, primero quítala del perfil y vuelve a publicarlo.</p>
        </ConfirmDialog>
      ) : null}
    </form>
  );
}
