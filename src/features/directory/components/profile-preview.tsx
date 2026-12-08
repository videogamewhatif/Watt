import { Accessibility, CarFront, Mail, MapPin, Phone } from "lucide-react";
import { WEEKDAYS } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { AREA_LABEL, MODALITIES, PAYMENT_METHODS, SPECIALTY_LABEL } from "../catalog";
import type { PublicPhoto, PublicProfessional } from "../contract";

const label = (list: readonly { value: string; label: string }[], value: string) => list.find((x) => x.value === value)?.label ?? value;

/**
 * Vista previa con los MISMOS datos que entregará la API (ya pasados por el
 * contrato). `photoSrc` traduce la URL pública a la imagen privada de la app,
 * porque antes de publicar la copia pública aún no existe.
 */
export function ProfilePreview({ profile, photoSrc }: { profile: PublicProfessional; photoSrc: (photo: PublicPhoto) => string | null }) {
  const portrait = profile.photo ? photoSrc(profile.photo) : null;
  const locationName = Object.fromEntries(profile.locations.map((l) => [l.id, l.name]));

  return (
    <article className="space-y-8 rounded-2xl border border-line bg-surface p-5 sm:p-8">
      <header className="flex flex-wrap items-start gap-5">
        {portrait && profile.photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- imagen privada de la app
          <img src={portrait} alt={profile.photo.alt} width={profile.photo.width} height={profile.photo.height} className="size-32 rounded-2xl object-cover" />
        ) : (
          <div className="flex size-32 items-center justify-center rounded-2xl bg-sunken text-center text-xs text-muted">Sin retrato</div>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="text-2xl font-semibold tracking-tight">{profile.publicName}</h2>
          <p className="text-muted">
            {[profile.professionalTitle, AREA_LABEL[profile.areaId]].filter(Boolean).join(" · ")}
            {profile.licenseNumber ? ` · Cédula ${profile.licenseNumber}` : ""}
          </p>
          {profile.specialtySlugs.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {profile.specialtySlugs.map((s) => (
                <li key={s} className="rounded-full bg-brand-50 px-2.5 py-0.5 text-sm text-brand-800">
                  {SPECIALTY_LABEL[s] ?? s}
                </li>
              ))}
            </ul>
          ) : null}
          {profile.summary ? <p className="text-ink-soft">{profile.summary}</p> : null}
        </div>
      </header>

      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {profile.modalities ? (
          <div>
            <dt className="font-medium">Modalidades</dt>
            <dd className="text-muted">{profile.modalities.map((m) => label(MODALITIES, m)).join(", ")}</dd>
          </div>
        ) : null}
        {profile.paymentMethods ? (
          <div>
            <dt className="font-medium">Formas de pago</dt>
            <dd className="text-muted">{profile.paymentMethods.map((m) => label(PAYMENT_METHODS, m)).join(", ")}</dd>
          </div>
        ) : null}
        {profile.issuesInvoice !== undefined ? (
          <div>
            <dt className="font-medium">Factura (CFDI)</dt>
            <dd className="text-muted">{profile.issuesInvoice ? "Sí emite" : "No emite"}</dd>
          </div>
        ) : null}
        {profile.insurers ? (
          <div>
            <dt className="font-medium">Aseguradoras</dt>
            <dd className="text-muted">{profile.insurers.join(", ")}</dd>
          </div>
        ) : null}
        {profile.languages ? (
          <div>
            <dt className="font-medium">Idiomas</dt>
            <dd className="text-muted">{profile.languages.join(", ")}</dd>
          </div>
        ) : null}
      </dl>

      {profile.bio || profile.education || profile.experience ? (
        <section className="grid gap-6 md:grid-cols-3">
          {profile.bio ? (
            <div className="md:col-span-3">
              <h3 className="mb-1 font-semibold">Biografía</h3>
              <p className="whitespace-pre-line text-ink-soft">{profile.bio}</p>
            </div>
          ) : null}
          {profile.education ? (
            <div>
              <h3 className="mb-1 font-semibold">Formación</h3>
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-ink-soft">
                {profile.education.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {profile.experience ? (
            <div>
              <h3 className="mb-1 font-semibold">Trayectoria</h3>
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-ink-soft">
                {profile.experience.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {profile.services.length ? (
        <section>
          <h3 className="mb-2 font-semibold">Servicios</h3>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {profile.services.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{s.name}</span>
                  {s.description ? <span className="block text-sm text-muted">{s.description}</span> : null}
                  {profile.locations.length > 1 ? <span className="block text-xs text-muted">{s.locationIds.map((id) => locationName[id]).join(", ")}</span> : null}
                </span>
                <span className="text-sm text-muted">{s.durationMinutes ? `${s.durationMinutes} min` : ""}</span>
                <span className="text-sm font-medium">{s.priceMXN !== undefined ? formatMoney(s.priceMXN) : "Precio a consultar"}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-6">
        <h3 className="font-semibold">{profile.locations.length === 1 ? "Consultorio" : "Consultorios"}</h3>
        {profile.locations.map((l) => {
          const hours = profile.officeHours.filter((h) => h.locationId === l.id);
          return (
            <div key={l.id} className="space-y-3 rounded-xl border border-line p-4">
              <p className="font-medium">{l.name}</p>
              <p className="flex gap-2 text-sm text-ink-soft">
                <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  {[l.street, l.neighborhood, l.municipality, l.city, l.state, l.postalCode && `C.P. ${l.postalCode}`].filter(Boolean).join(", ")}
                  {l.reference ? <span className="block text-muted">{l.reference}</span> : null}
                  {l.latitude !== undefined && l.longitude !== undefined ? (
                    <a
                      className="block text-brand-700 hover:underline"
                      href={`https://www.openstreetmap.org/?mlat=${l.latitude}&mlon=${l.longitude}#map=17/${l.latitude}/${l.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Ver en el mapa
                    </a>
                  ) : null}
                </span>
              </p>
              <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
                {l.phone ? (
                  <li className="flex items-center gap-1.5">
                    <Phone className="size-4" aria-hidden /> {l.phone}
                  </li>
                ) : null}
                {l.email ? (
                  <li className="flex items-center gap-1.5">
                    <Mail className="size-4" aria-hidden /> {l.email}
                  </li>
                ) : null}
                {l.wheelchairAccessible !== undefined ? (
                  <li className="flex items-center gap-1.5">
                    <Accessibility className="size-4" aria-hidden /> {l.wheelchairAccessible ? "Acceso para silla de ruedas" : "Sin acceso para silla de ruedas"}
                  </li>
                ) : null}
                {l.parking !== undefined ? (
                  <li className="flex items-center gap-1.5">
                    <CarFront className="size-4" aria-hidden /> {l.parking ? "Con estacionamiento" : "Sin estacionamiento"}
                  </li>
                ) : null}
              </ul>
              {hours.length ? (
                <table className="text-sm">
                  <caption className="sr-only">Horario de atención de {l.name}</caption>
                  <tbody>
                    {WEEKDAYS.filter((d) => hours.some((h) => h.day === d.iso)).map((d) => (
                      <tr key={d.iso}>
                        <th scope="row" className="pr-4 text-left font-normal text-muted">
                          {d.label}
                        </th>
                        <td>
                          {hours
                            .filter((h) => h.day === d.iso)
                            .map((h) => `${h.opens}–${h.closes}`)
                            .join(", ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {l.photos ? (
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {l.photos.map((p) => {
                    const src = photoSrc(p);
                    return (
                      <li key={p.src}>
                        <figure>
                          {/* eslint-disable-next-line @next/next/no-img-element -- imagen privada de la app */}
                          {src ? <img src={src} alt={p.alt} width={p.width} height={p.height} className="aspect-[4/3] w-full rounded-lg object-cover" /> : null}
                          {p.caption ? <figcaption className="mt-1 text-xs text-muted">{p.caption}</figcaption> : null}
                        </figure>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          );
        })}
      </section>
    </article>
  );
}
