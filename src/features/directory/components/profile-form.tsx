"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select, Textarea, TextField } from "@/components/ui/field";
import type { DirectoryProfileRow } from "@/lib/database.types";
import { saveProfileDetails } from "../actions";
import { AREA_LABEL, type AreaId, MODALITIES, PAYMENT_METHODS, SPECIALTY_LABEL, specialtiesFor } from "../catalog";
import { useRunAction } from "./use-action";

const toLines = (items: string[]) => items.join("\n");
const triState = (v: boolean | null) => (v === null ? "unset" : v ? "yes" : "no");

export function ProfileForm({
  organizationId,
  profile,
  areaId,
  isAdmin,
  displayName,
}: {
  organizationId: string;
  profile: DirectoryProfileRow;
  areaId: AreaId | null;
  isAdmin: boolean;
  displayName: string;
}) {
  const { pending, error, fieldErrors, run } = useRunAction();
  const [v, setV] = useState({
    slug: profile.slug,
    givenNames: profile.given_names,
    familyNames: profile.family_names,
    professionalTitle: profile.professional_title ?? "",
    specialtySlugs: profile.specialty_slugs,
    summary: profile.summary ?? "",
    licenseNumber: profile.license_number ?? "",
    modalities: profile.modalities,
    paymentMethods: profile.payment_methods,
    issuesInvoice: triState(profile.issues_invoice) as "yes" | "no" | "unset",
    insurers: toLines(profile.insurers),
    bio: profile.bio ?? "",
    education: toLines(profile.education),
    experience: toLines(profile.experience),
    languages: toLines(profile.languages),
  });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [key]: e.target.value }));
  const toggle = (key: "modalities" | "paymentMethods" | "specialtySlugs", value: string) =>
    setV((s) => ({ ...s, [key]: s[key].includes(value) ? s[key].filter((x) => x !== value) : [...s[key], value] }));
  const move = (index: number, delta: number) =>
    setV((s) => {
      const list = [...s.specialtySlugs];
      const to = index + delta;
      if (to < 0 || to >= list.length) return s;
      [list[index], list[to]] = [list[to], list[index]];
      return { ...s, specialtySlugs: list };
    });

  const slugLocked = Boolean(profile.published_at);
  const available = specialtiesFor(areaId);
  const adminDisabled = !isAdmin;

  return (
    <form
      noValidate
      className="space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          saveProfileDetails({
            organizationId,
            profileId: profile.id,
            professional: { bio: v.bio, education: v.education, experience: v.experience, languages: v.languages },
            admin: isAdmin
              ? {
                  slug: slugLocked ? undefined : v.slug,
                  givenNames: v.givenNames,
                  familyNames: v.familyNames,
                  professionalTitle: v.professionalTitle,
                  specialtySlugs: v.specialtySlugs,
                  summary: v.summary,
                  licenseNumber: v.licenseNumber,
                  modalities: v.modalities,
                  paymentMethods: v.paymentMethods,
                  issuesInvoice: v.issuesInvoice,
                  insurers: v.insurers,
                }
              : null,
          }),
        );
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}

      <fieldset className="space-y-4" disabled={adminDisabled}>
        <legend className="mb-1 text-sm font-semibold text-ink">
          Datos del perfil {adminDisabled ? <span className="font-normal text-muted">· los edita Administración</span> : null}
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Nombre(s) público(s)"
            value={v.givenNames}
            onChange={set("givenNames")}
            error={fieldErrors.givenNames}
            placeholder="Ej. Ana Lucía"
            hint={`En la agenda: ${displayName}`}
          />
          <TextField
            label="Apellidos"
            value={v.familyNames}
            onChange={set("familyNames")}
            error={fieldErrors.familyNames}
            placeholder="Ej. Ríos Peralta"
            hint="El directorio ordena por apellidos."
          />
          <TextField
            label="Título profesional declarado"
            value={v.professionalTitle}
            onChange={set("professionalTitle")}
            error={fieldErrors.professionalTitle}
            placeholder="Ej. Psicóloga"
          />
          <TextField
            label="Dirección del perfil (slug)"
            value={v.slug}
            onChange={set("slug")}
            error={fieldErrors.slug}
            disabled={adminDisabled || slugLocked}
            hint={slugLocked ? "Fija: no cambia después de la primera publicación." : "Se fija al publicar por primera vez. Cambiar el nombre no la cambia."}
          />
        </div>
        <TextField
          label="Resumen de una línea"
          value={v.summary}
          onChange={set("summary")}
          error={fieldErrors.summary}
          maxLength={160}
          hint={`${v.summary.length}/160`}
          placeholder="Ej. Acompañamiento psicológico para personas adultas y parejas."
        />

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">
            Especialidades{areaId ? ` · ${AREA_LABEL[areaId]}` : ""} <span className="font-normal text-muted">(en orden de relevancia)</span>
          </legend>
          {areaId ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                {available.map((s) => (
                  <Checkbox key={s.slug} label={s.label} checked={v.specialtySlugs.includes(s.slug)} onChange={() => toggle("specialtySlugs", s.slug)} />
                ))}
              </div>
              {v.specialtySlugs.length > 1 ? (
                <ol className="space-y-1 rounded-lg bg-sunken p-2 text-sm">
                  {v.specialtySlugs.map((slug, i) => (
                    <li key={slug} className="flex items-center gap-2">
                      <span className="w-5 text-right text-muted">{i + 1}.</span>
                      <span className="flex-1">{SPECIALTY_LABEL[slug] ?? slug}</span>
                      <Button size="sm" variant="ghost" aria-label={`Subir ${SPECIALTY_LABEL[slug]}`} disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp className="size-4" aria-hidden />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Bajar ${SPECIALTY_LABEL[slug]}`}
                        disabled={i === v.specialtySlugs.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown className="size-4" aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-amber-800">Este tipo de profesional no tiene área en el directorio.</p>
          )}
          {fieldErrors.specialtySlugs ? <p className="mt-1 text-sm font-medium text-red-700">{fieldErrors.specialtySlugs}</p> : null}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Modalidades</legend>
            <div className="space-y-2">
              {MODALITIES.map((m) => (
                <Checkbox key={m.value} label={m.label} checked={v.modalities.includes(m.value)} onChange={() => toggle("modalities", m.value)} />
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Formas de pago</legend>
            <div className="space-y-2">
              {PAYMENT_METHODS.map((m) => (
                <Checkbox key={m.value} label={m.label} checked={v.paymentMethods.includes(m.value)} onChange={() => toggle("paymentMethods", m.value)} />
              ))}
            </div>
          </fieldset>
          <Field label="¿Emite factura (CFDI)?">
            {({ id }) => (
              <Select id={id} value={v.issuesInvoice} onChange={set("issuesInvoice")}>
                <option value="unset">No indicar</option>
                <option value="yes">Sí</option>
                <option value="no">No</option>
              </Select>
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Cédula profesional (voluntaria)"
            value={v.licenseNumber}
            onChange={set("licenseNumber")}
            error={fieldErrors.licenseNumber}
            hint="Publicarla no activa ningún distintivo de «verificado»."
          />
          <Field label="Aseguradoras" hint="Una por renglón." error={fieldErrors.insurers}>
            {({ id, describedBy, invalid }) => (
              <Textarea id={id} aria-describedby={describedBy} invalid={invalid} rows={3} value={v.insurers} onChange={set("insurers")} />
            )}
          </Field>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-1 text-sm font-semibold text-ink">
          Trayectoria <span className="font-normal text-muted">· también la edita el propio profesional</span>
        </legend>
        <Field label="Biografía" hint={`${v.bio.length}/2000`} error={fieldErrors.bio}>
          {({ id, describedBy, invalid }) => (
            <Textarea id={id} aria-describedby={describedBy} invalid={invalid} rows={6} maxLength={2000} value={v.bio} onChange={set("bio")} />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Formación" hint="Una por renglón." error={fieldErrors.education}>
            {({ id, describedBy, invalid }) => (
              <Textarea id={id} aria-describedby={describedBy} invalid={invalid} rows={5} value={v.education} onChange={set("education")} />
            )}
          </Field>
          <Field label="Trayectoria" hint="Una por renglón." error={fieldErrors.experience}>
            {({ id, describedBy, invalid }) => (
              <Textarea id={id} aria-describedby={describedBy} invalid={invalid} rows={5} value={v.experience} onChange={set("experience")} />
            )}
          </Field>
          <Field label="Idiomas" hint="Uno por renglón." error={fieldErrors.languages}>
            {({ id, describedBy, invalid }) => (
              <Textarea id={id} aria-describedby={describedBy} invalid={invalid} rows={5} value={v.languages} onChange={set("languages")} />
            )}
          </Field>
        </div>
      </fieldset>

      <Button type="submit" pending={pending}>
        Guardar borrador
      </Button>
    </form>
  );
}
