"use client";

import { ArrowDown, ArrowUp, CalendarClock, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/field";
import type { DirectoryLocationRow, DirectoryOfficeHoursRow, DirectoryProfileLocationRow, DirectoryProfileServiceRow } from "@/lib/database.types";
import { WEEKDAYS } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { saveOfficeHours, saveProfileLocations, saveProfileServices } from "../actions";
import { useRunAction } from "./use-action";

function swap<T>(list: T[], index: number, delta: number): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[to]] = [copy[to], copy[index]];
  return copy;
}

function OrderButtons({ label, index, count, onMove, disabled }: { label: string; index: number; count: number; onMove: (delta: number) => void; disabled?: boolean }) {
  return (
    <span className="flex">
      <Button size="sm" variant="ghost" aria-label={`Subir ${label}`} disabled={disabled || index === 0} onClick={() => onMove(-1)}>
        <ArrowUp className="size-4" aria-hidden />
      </Button>
      <Button size="sm" variant="ghost" aria-label={`Bajar ${label}`} disabled={disabled || index === count - 1} onClick={() => onMove(1)}>
        <ArrowDown className="size-4" aria-hidden />
      </Button>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Sedes del perfil
// ---------------------------------------------------------------------------
export function ProfileLocationsEditor({
  organizationId,
  profileId,
  locations,
  links,
  readOnly,
}: {
  organizationId: string;
  profileId: string;
  locations: DirectoryLocationRow[];
  links: DirectoryProfileLocationRow[];
  readOnly: boolean;
}) {
  const { pending, error, run } = useRunAction();
  const [selected, setSelected] = useState(links.map((l) => ({ locationId: l.location_id, showHours: l.show_hours })));
  const name = (id: string) => locations.find((l) => l.id === id)?.name ?? "Sede";
  const unselected = locations.filter((l) => !selected.some((s) => s.locationId === l.id));

  if (locations.length === 0) {
    return (
      <p className="text-sm text-muted">
        Aún no hay sedes registradas.{" "}
        {readOnly ? (
          "Pide a Administración que registre la sede donde atiendes."
        ) : (
          <Link href="/perfil-publico/sedes/nueva" className="font-medium text-brand-700 hover:underline">
            Registrar una sede
          </Link>
        )}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {selected.length ? (
        <ol className="divide-y divide-line rounded-xl border border-line">
          {selected.map((s, i) => (
            <li key={s.locationId} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <span className="w-5 text-right text-sm text-muted">{i + 1}.</span>
              <span className="min-w-0 flex-1 font-medium">{name(s.locationId)}</span>
              <Checkbox
                label="Mostrar horario"
                checked={s.showHours}
                disabled={readOnly}
                onChange={(e) => setSelected((all) => all.map((x) => (x.locationId === s.locationId ? { ...x, showHours: e.target.checked } : x)))}
              />
              {readOnly ? null : (
                <>
                  <OrderButtons label={name(s.locationId)} index={i} count={selected.length} onMove={(d) => setSelected((all) => swap(all, i, d))} />
                  <Button size="sm" variant="ghost" onClick={() => setSelected((all) => all.filter((x) => x.locationId !== s.locationId))}>
                    Quitar
                  </Button>
                </>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-amber-800">El perfil no muestra ninguna sede. Se necesita al menos una para publicar.</p>
      )}
      {!readOnly && unselected.length ? (
        <div className="flex flex-wrap gap-2">
          {unselected.map((l) => (
            <Button key={l.id} size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setSelected((all) => [...all, { locationId: l.id, showHours: true }])}>
              {l.name}
            </Button>
          ))}
        </div>
      ) : null}
      {readOnly ? null : (
        <Button pending={pending} onClick={() => run(() => saveProfileLocations(organizationId, profileId, selected))}>
          Guardar sedes
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Servicios del perfil
// ---------------------------------------------------------------------------
type ServiceOption = { id: string; name: string; duration_minutes: number; price: number; description: string | null; active: boolean };

export function ProfileServicesEditor({
  organizationId,
  profileId,
  services,
  profileServices,
  profileLocations,
  readOnly,
}: {
  organizationId: string;
  profileId: string;
  services: ServiceOption[];
  profileServices: DirectoryProfileServiceRow[];
  profileLocations: { id: string; name: string }[];
  readOnly: boolean;
}) {
  const { pending, error, run } = useRunAction();
  const [items, setItems] = useState(
    profileServices.filter((ps) => services.some((s) => s.id === ps.service_id)).map((ps) => ({ serviceId: ps.service_id, showPrice: ps.show_price, locationIds: ps.location_ids })),
  );
  const service = (id: string) => services.find((s) => s.id === id);
  const update = (id: string, patch: Partial<(typeof items)[number]>) => setItems((all) => all.map((x) => (x.serviceId === id ? { ...x, ...patch } : x)));
  const hidden = services.filter((s) => !items.some((i) => i.serviceId === s.id));

  if (services.length === 0) return <p className="text-sm text-muted">El profesional no tiene servicios asignados. Asígnalos en Profesionales o Servicios.</p>;

  return (
    <div className="space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {items.length ? (
        <ol className="space-y-3">
          {items.map((item, i) => {
            const s = service(item.serviceId)!;
            const allLocations = item.locationIds.length === 0;
            return (
              <li key={item.serviceId} className="space-y-3 rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-5 text-right text-sm text-muted">{i + 1}.</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{s.name}</span>
                    <span className="block text-xs text-muted">
                      {s.duration_minutes} min · {formatMoney(s.price)}
                      {s.active ? "" : " · Servicio desactivado: no se publica"}
                    </span>
                  </span>
                  {readOnly ? null : (
                    <>
                      <OrderButtons label={s.name} index={i} count={items.length} onMove={(d) => setItems((all) => swap(all, i, d))} />
                      <Button size="sm" variant="ghost" onClick={() => setItems((all) => all.filter((x) => x.serviceId !== item.serviceId))}>
                        Quitar
                      </Button>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2 pl-7">
                  <Checkbox label={`Publicar precio (${formatMoney(s.price)})`} checked={item.showPrice} disabled={readOnly} onChange={(e) => update(item.serviceId, { showPrice: e.target.checked })} />
                  {profileLocations.length > 1 ? (
                    <fieldset className="space-y-1">
                      <legend className="text-sm font-medium">Sedes donde se ofrece</legend>
                      <Checkbox label="Todas las sedes del perfil" checked={allLocations} disabled={readOnly} onChange={(e) => update(item.serviceId, { locationIds: e.target.checked ? [] : [profileLocations[0].id] })} />
                      {allLocations
                        ? null
                        : profileLocations.map((l) => (
                            <Checkbox
                              key={l.id}
                              label={l.name}
                              checked={item.locationIds.includes(l.id)}
                              disabled={readOnly}
                              onChange={(e) =>
                                update(item.serviceId, {
                                  locationIds: e.target.checked ? [...item.locationIds, l.id] : item.locationIds.filter((x) => x !== l.id),
                                })
                              }
                            />
                          ))}
                    </fieldset>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-muted">El perfil no muestra servicios.</p>
      )}
      {!readOnly && hidden.length ? (
        <div className="flex flex-wrap gap-2">
          {hidden.map((s) => (
            <Button key={s.id} size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setItems((all) => [...all, { serviceId: s.id, showPrice: false, locationIds: [] }])}>
              {s.name}
            </Button>
          ))}
        </div>
      ) : null}
      {readOnly ? null : (
        <Button pending={pending} onClick={() => run(() => saveProfileServices(organizationId, profileId, items))}>
          Guardar servicios
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Horario de atención (informativo, por sede)
// ---------------------------------------------------------------------------
type HourRow = { key: string; locationId: string; weekday: number; opens: string; closes: string };
let rowKey = 0;
const nextKey = () => `h${++rowKey}`;

export function OfficeHoursEditor({
  organizationId,
  profileId,
  profileLocations,
  hours,
  agendaRules,
  readOnly,
}: {
  organizationId: string;
  profileId: string;
  profileLocations: { id: string; name: string; showHours: boolean }[];
  hours: DirectoryOfficeHoursRow[];
  agendaRules: { weekday: number; start_time: string; end_time: string }[];
  readOnly: boolean;
}) {
  const { pending, error, run } = useRunAction();
  const [rows, setRows] = useState<HourRow[]>(() =>
    hours
      .map((h) => ({ key: nextKey(), locationId: h.location_id, weekday: h.weekday, opens: h.opens.slice(0, 5), closes: h.closes.slice(0, 5) }))
      .sort((a, b) => a.weekday - b.weekday || a.opens.localeCompare(b.opens)),
  );
  const patch = (key: string, value: Partial<HourRow>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...value } : r)));

  if (profileLocations.length === 0) return <p className="text-sm text-muted">Elige primero las sedes del perfil.</p>;

  const propose = (locationId: string) =>
    setRows((all) => [
      ...all.filter((r) => r.locationId !== locationId),
      ...[...agendaRules]
        .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time))
        .map((r) => ({
          key: nextKey(),
          locationId,
          weekday: r.weekday,
          opens: r.start_time.slice(0, 5),
          closes: r.end_time.slice(0, 5) === "24:00" ? "23:59" : r.end_time.slice(0, 5),
        })),
    ]);

  return (
    <div className="space-y-6">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <p className="text-sm text-muted">
        Es el horario informativo que verán los pacientes, no la disponibilidad de la agenda. Puedes partir del horario de agenda y ajustarlo.
      </p>
      {profileLocations.map((loc) => {
        const list = rows.filter((r) => r.locationId === loc.id).sort((a, b) => a.weekday - b.weekday || a.opens.localeCompare(b.opens));
        return (
          <section key={loc.id} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {loc.name}
                {loc.showHours ? "" : <span className="font-normal text-muted"> · el horario de esta sede no se muestra</span>}
              </h3>
              {readOnly ? null : (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={<CalendarClock className="size-4" aria-hidden />} disabled={agendaRules.length === 0} onClick={() => propose(loc.id)}>
                    Proponer desde horario de agenda
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Plus className="size-4" aria-hidden />}
                    onClick={() => setRows((all) => [...all, { key: nextKey(), locationId: loc.id, weekday: 1, opens: "09:00", closes: "14:00" }])}
                  >
                    Agregar bloque
                  </Button>
                </div>
              )}
            </div>
            {list.length ? (
              <ul className="space-y-2">
                {list.map((r) => (
                  <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-line pb-2 last:border-0 sm:grid-cols-[10rem_9rem_auto_9rem_auto] sm:justify-start sm:border-0 sm:pb-0">
                    <Select aria-label="Día" className="col-span-4 sm:col-span-1" value={r.weekday} disabled={readOnly} onChange={(e) => patch(r.key, { weekday: Number(e.target.value) })}>
                      {WEEKDAYS.map((d) => (
                        <option key={d.iso} value={d.iso}>
                          {d.label}
                        </option>
                      ))}
                    </Select>
                    <Input aria-label="Abre" type="time" value={r.opens} disabled={readOnly} onChange={(e) => patch(r.key, { opens: e.target.value })} />
                    <span aria-hidden>–</span>
                    <Input aria-label="Cierra" type="time" value={r.closes} disabled={readOnly} onChange={(e) => patch(r.key, { closes: e.target.value })} />
                    {readOnly ? (
                      <span />
                    ) : (
                      <Button size="sm" variant="ghost" aria-label="Quitar bloque" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Sin horario en esta sede.</p>
            )}
          </section>
        );
      })}
      {readOnly ? null : (
        <Button
          pending={pending}
          onClick={() =>
            run(() =>
              saveOfficeHours(
                organizationId,
                profileId,
                rows.map(({ locationId, weekday, opens, closes }) => ({ locationId, weekday, opens, closes })),
              ),
            )
          }
        >
          Guardar horario de atención
        </Button>
      )}
    </div>
  );
}
