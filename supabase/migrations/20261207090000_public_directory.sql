-- =============================================================================
-- Wattalis · Directorio público
-- Perfiles públicos de los profesionales, sedes, horario de atención y fotos.
-- El sitio público SOLO lee, mediante public.directory_published_profiles(),
-- la «foto fija» (published_snapshot) que se guarda al publicar. Nada de lo que
-- se edite después llega al sitio hasta volver a publicar.
--
-- Reglas:
--   · Administración edita todo, publica y retira.
--   · El propio profesional (cuenta vinculada) edita su biografía, formación,
--     trayectoria, idiomas y retrato, y puede publicar o retirar SU perfil.
--   · Recepción no tiene acceso.
--   · La foto fija nunca incluye pacientes, citas, cobros, notas internas,
--     horarios de agenda, usuarios ni correos de acceso.
-- =============================================================================

create type public.directory_status as enum ('draft', 'published', 'withdrawn');

-- -----------------------------------------------------------------------------
-- Catálogo de especialidades (idéntico al del sitio público; solo se muestra lo
-- que coincida). Agregar una especialidad aquí exige agregarla antes allá.
-- -----------------------------------------------------------------------------
create table public.directory_specialties (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  area_id text not null check (area_id in ('atencion-medica', 'nutricion', 'psicologia', 'odontologia', 'optica')),
  label text not null,
  sort_order smallint not null default 100
);
comment on table public.directory_specialties is 'Especialidades del catálogo del sitio público. No agregar sin coordinarlo con el sitio.';

insert into public.directory_specialties (slug, area_id, label, sort_order) values
  ('medicina-general', 'atencion-medica', 'Medicina general', 10),
  ('pediatria', 'atencion-medica', 'Pediatría', 20),
  ('dermatologia', 'atencion-medica', 'Dermatología', 30),
  ('nutricion-clinica', 'nutricion', 'Nutrición clínica', 10),
  ('nutricion-deportiva', 'nutricion', 'Nutrición deportiva', 20),
  ('psicologia-clinica', 'psicologia', 'Psicología clínica', 10),
  ('psicologia-infantil', 'psicologia', 'Psicología infantil', 20),
  ('terapia-de-pareja', 'psicologia', 'Terapia de pareja', 30),
  ('odontologia-general', 'odontologia', 'Odontología general', 10),
  ('odontopediatria', 'odontologia', 'Odontopediatría', 20),
  ('ortodoncia', 'odontologia', 'Ortodoncia', 30),
  ('optometria', 'optica', 'Optometría', 10),
  ('lentes-de-contacto', 'optica', 'Lentes de contacto', 20);

-- -----------------------------------------------------------------------------
-- Utilidades
-- -----------------------------------------------------------------------------

-- Área del sitio público según el tipo de profesional de la aplicación.
create function private.directory_area_id(p_professional_type text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case p_professional_type
    when 'medico' then 'atencion-medica'
    when 'nutriologo' then 'nutricion'
    when 'psicologo' then 'psicologia'
    when 'dentista' then 'odontologia'
    when 'optica' then 'optica'
  end;
$$;

-- Identificador público estable que no revela el UUID interno (p. ej. prof_3f9a…).
create function private.directory_public_id(p_prefix text, p_id uuid)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select p_prefix || '_' || left(encode(extensions.digest('wattalis-directorio:' || p_prefix || ':' || p_id::text, 'sha256'), 'hex'), 12);
$$;

-- Lista de textos: sin vacíos, sin espacios sobrantes y con tope de elementos y largo.
create function private.directory_text_list_ok(p_items text[], p_max_items integer, p_max_length integer)
returns boolean
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(cardinality(p_items), 0) <= p_max_items
    and not exists (
      select 1 from unnest(coalesce(p_items, '{}'::text[])) t
      where t is null or t = '' or t <> btrim(t) or char_length(t) > p_max_length
    );
$$;

-- Slug legible: minúsculas, sin acentos, palabras separadas por guion y sin
-- tratamientos al inicio (Dr., Dra., Lic., Mtro., …).
create function private.directory_slug_base(p_value text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select trim(both '-' from left(trim(both '-' from regexp_replace(
    regexp_replace(private.unaccent_lower(coalesce(p_value, '')), '[^a-z0-9]+', '-', 'g'),
    '^-*(dra|dr|lic|lcda|lcdo|mtra|mtro|psic|nut|ing|c-d|cd|qfb|opt)-', '')), 70));
$$;

create function private.directory_unique_slug(p_base text, p_exclude uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_base text := trim(both '-' from coalesce(p_base, ''));
  v_slug text;
  v_n integer := 1;
begin
  if char_length(v_base) < 3 then
    v_base := trim(both '-' from 'perfil-' || v_base);
  end if;
  v_slug := v_base;
  while exists (select 1 from public.directory_profiles d where d.slug = v_slug and d.id is distinct from p_exclude) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;
  return v_slug;
end;
$$;

-- Ordena y quita duplicados según un orden canónico.
create function private.directory_canonical(p_items text[], p_order text[])
returns text[]
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(array_agg(x order by array_position(p_order, x)), '{}'::text[])
  from (select distinct unnest(coalesce(p_items, '{}'::text[])) as x) s;
$$;

-- -----------------------------------------------------------------------------
-- Sedes (datos públicos de cada consultorio de la organización)
-- -----------------------------------------------------------------------------
create table public.directory_locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  street text check (char_length(street) between 1 and 200),
  neighborhood text check (char_length(neighborhood) between 1 and 120),
  municipality text not null check (char_length(btrim(municipality)) between 2 and 120),
  city text not null check (char_length(btrim(city)) between 2 and 120),
  state text not null check (char_length(btrim(state)) between 2 and 80),
  postal_code text check (postal_code ~ '^[0-9]{5}$'),
  reference text check (char_length(reference) between 1 and 200),
  phone text check (phone ~ '^[0-9]{10}$'),
  email text check (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  latitude numeric(9, 6) check (latitude between -90 and 90),
  longitude numeric(9, 6) check (longitude between -180 and 180),
  wheelchair_accessible boolean,
  parking boolean,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  check ((latitude is null) = (longitude is null))
);
comment on table public.directory_locations is 'Sede: datos públicos de un consultorio (dirección, contacto, accesibilidad, ubicación). No afecta la agenda.';
create index directory_locations_org_idx on public.directory_locations (organization_id);

-- -----------------------------------------------------------------------------
-- Perfiles públicos (uno por profesional)
-- -----------------------------------------------------------------------------
create table public.directory_profiles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  professional_id uuid not null unique,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 80),
  status public.directory_status not null default 'draft',
  given_names text not null default '' check (char_length(given_names) <= 80 and given_names = btrim(given_names)),
  family_names text not null default '' check (char_length(family_names) <= 80 and family_names = btrim(family_names)),
  professional_title text check (char_length(btrim(professional_title)) between 2 and 80),
  specialty_slugs text[] not null default '{}' check (cardinality(specialty_slugs) <= 10),
  summary text check (char_length(btrim(summary)) between 1 and 160),
  bio text check (char_length(btrim(bio)) between 1 and 2000),
  education text[] not null default '{}' check (private.directory_text_list_ok(education, 15, 200)),
  experience text[] not null default '{}' check (private.directory_text_list_ok(experience, 15, 200)),
  languages text[] not null default '{}' check (private.directory_text_list_ok(languages, 10, 40)),
  license_number text check (license_number ~ '^[A-Za-z0-9-]{4,20}$'),
  modalities text[] not null default '{}' check (modalities <@ array['presencial', 'en-linea']),
  payment_methods text[] not null default '{}' check (payment_methods <@ array['efectivo', 'tarjeta', 'transferencia']),
  issues_invoice boolean,
  insurers text[] not null default '{}' check (private.directory_text_list_ok(insurers, 20, 80)),
  portrait_photo_id uuid,
  published_snapshot jsonb,
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  withdrawn_at timestamptz,
  withdrawn_by uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  -- Solo un perfil publicado tiene foto fija; retirar la borra.
  check ((status = 'published') = (published_snapshot is not null)),
  constraint directory_profiles_professional_fk foreign key (professional_id, organization_id)
    references public.professionals (id, organization_id) on delete cascade
);
comment on table public.directory_profiles is 'Perfil público de un profesional. La copia de trabajo se edita aquí; el sitio solo lee published_snapshot.';
comment on column public.directory_profiles.published_snapshot is 'JSON con el formato del contrato PublicProfessional, armado por la base al publicar. Las fotos llevan la ruta relativa al origen de medios.';
comment on column public.directory_profiles.slug is 'Único y estable. Se genera al crear el perfil y solo Administración lo cambia, y solo antes de la primera publicación.';
create index directory_profiles_org_idx on public.directory_profiles (organization_id);
create index directory_profiles_published_idx on public.directory_profiles (status) where status = 'published';

-- -----------------------------------------------------------------------------
-- Fotos: retrato (profile_id) o instalaciones de una sede (location_id).
-- storage_key: original procesado (privado). public_path: copia pública bajo
-- «publico/» en el origen de medios, que existe solo mientras una foto fija la use.
-- -----------------------------------------------------------------------------
create table public.directory_photos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  profile_id uuid,
  location_id uuid,
  storage_key text not null unique,
  public_path text not null unique check (public_path ~ '^(p|s)/[a-z]+_[0-9a-f]{12}/[0-9a-f]{32}\.webp$'),
  alt text not null check (char_length(btrim(alt)) between 5 and 200),
  caption text check (char_length(btrim(caption)) between 1 and 80),
  width integer not null check (width between 1 and 1600),
  height integer not null check (height between 1 and 10000),
  bytes integer not null check (bytes between 1 and 5242880),
  sort_order smallint not null default 0,
  consent_confirmed boolean not null check (consent_confirmed),
  public_copy boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((profile_id is null) <> (location_id is null)),
  constraint directory_photos_profile_fk foreign key (profile_id, organization_id)
    references public.directory_profiles (id, organization_id) on delete cascade,
  constraint directory_photos_location_fk foreign key (location_id, organization_id)
    references public.directory_locations (id, organization_id) on delete cascade
);
comment on column public.directory_photos.consent_confirmed is 'Casilla obligatoria: en la foto no aparecen pacientes ni personas sin su consentimiento.';
comment on column public.directory_photos.public_copy is 'La copia pública existe en el origen de medios. Solo la cambia la sincronización del servidor.';
create index directory_photos_profile_idx on public.directory_photos (profile_id) where profile_id is not null;
create index directory_photos_location_idx on public.directory_photos (location_id, sort_order) where location_id is not null;
create index directory_photos_org_idx on public.directory_photos (organization_id);

alter table public.directory_profiles
  add constraint directory_profiles_portrait_fk foreign key (portrait_photo_id)
  references public.directory_photos (id) on delete set null;

-- -----------------------------------------------------------------------------
-- Qué se muestra en cada perfil: sedes, servicios y horario de atención.
-- -----------------------------------------------------------------------------
create table public.directory_profile_locations (
  organization_id uuid not null,
  profile_id uuid not null,
  location_id uuid not null,
  sort_order smallint not null default 0,
  show_hours boolean not null default true,
  primary key (profile_id, location_id),
  constraint directory_profile_locations_profile_fk foreign key (profile_id, organization_id)
    references public.directory_profiles (id, organization_id) on delete cascade,
  constraint directory_profile_locations_location_fk foreign key (location_id, organization_id)
    references public.directory_locations (id, organization_id) on delete cascade
);
create index directory_profile_locations_location_idx on public.directory_profile_locations (location_id);

create table public.directory_profile_services (
  organization_id uuid not null,
  profile_id uuid not null,
  service_id uuid not null,
  sort_order smallint not null default 0,
  show_price boolean not null default false,
  -- Sedes donde se ofrece. Vacío = todas las sedes del perfil.
  location_ids uuid[] not null default '{}',
  primary key (profile_id, service_id),
  constraint directory_profile_services_profile_fk foreign key (profile_id, organization_id)
    references public.directory_profiles (id, organization_id) on delete cascade,
  constraint directory_profile_services_service_fk foreign key (service_id, organization_id)
    references public.services (id, organization_id) on delete cascade
);
create index directory_profile_services_service_idx on public.directory_profile_services (service_id);

-- Horario INFORMATIVO de atención por sede. No es la disponibilidad de la agenda.
create table public.directory_office_hours (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  profile_id uuid not null,
  location_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7), -- ISO: 1 = lunes … 7 = domingo
  opens time not null,
  closes time not null check (closes <= '23:59'),
  check (closes > opens),
  constraint directory_office_hours_link_fk foreign key (profile_id, location_id)
    references public.directory_profile_locations (profile_id, location_id) on delete cascade,
  constraint directory_office_hours_profile_fk foreign key (profile_id, organization_id)
    references public.directory_profiles (id, organization_id) on delete cascade,
  constraint directory_office_hours_no_overlap exclude using gist (
    profile_id with =,
    location_id with =,
    weekday with =,
    tsrange('2000-01-03'::date + opens, '2000-01-03'::date + closes, '[)') with &&
  )
);
create index directory_office_hours_profile_idx on public.directory_office_hours (profile_id);

-- -----------------------------------------------------------------------------
-- Tokens del sitio público (solo su hash). Se registran con el script
-- `npm run directory:token`; el token en claro vive en WATTALIS_DIRECTORY_TOKEN.
-- -----------------------------------------------------------------------------
create table private.directory_api_tokens (
  id bigint generated always as identity primary key,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  label text not null default 'sitio público',
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
comment on table private.directory_api_tokens is 'SHA-256 de los tokens que puede usar el sitio público para leer perfiles publicados.';

-- -----------------------------------------------------------------------------
-- Funciones de acceso
-- -----------------------------------------------------------------------------
create function private.own_professional_org_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select p.organization_id from public.professionals p where p.user_id = (select auth.uid());
$$;

-- Espacios donde la cuenta trabaja en el directorio: administración o profesional vinculado.
create function private.directory_org_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select organization_id from private.admin_org_ids() as organization_id
  union
  select organization_id from private.own_professional_org_ids() as organization_id;
$$;

create function private.directory_own_profile_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select d.id from public.directory_profiles d
  join public.professionals p on p.id = d.professional_id
  where p.user_id = (select auth.uid());
$$;

-- ¿La cuenta puede editar (y publicar) este perfil? Administración del espacio o el propio profesional.
create function private.directory_can_manage(p_profile_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.directory_profiles d
    join public.professionals p on p.id = d.professional_id
    where d.id = p_profile_id
      and (private.is_admin_of(d.organization_id) or p.user_id = (select auth.uid()))
  );
$$;

-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------
create trigger directory_locations_updated_at before update on public.directory_locations
  for each row execute function private.tg_set_updated_at();
create trigger directory_locations_keep_org before update on public.directory_locations
  for each row execute function private.tg_keep_organization();

-- Normaliza textos vacíos de la sede.
create function private.tg_directory_locations_normalize()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := btrim(new.name);
  new.street := nullif(btrim(new.street), '');
  new.neighborhood := nullif(btrim(new.neighborhood), '');
  new.municipality := btrim(new.municipality);
  new.city := btrim(new.city);
  new.state := btrim(new.state);
  new.postal_code := nullif(btrim(new.postal_code), '');
  new.reference := nullif(btrim(new.reference), '');
  new.phone := private.phone_digits(new.phone);
  new.email := nullif(lower(btrim(new.email)), '');
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
create trigger directory_locations_normalize before insert or update on public.directory_locations
  for each row execute function private.tg_directory_locations_normalize();

-- Una sede que aparece en un perfil publicado no se borra: primero se quita del
-- perfil y se vuelve a publicar (o se retira el perfil).
create function private.tg_directory_locations_before_delete()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.directory_profiles d
    where d.organization_id = old.organization_id and d.status = 'published'
      and jsonb_path_exists(d.published_snapshot, '$.locations[*] ? (@.id == $id)',
            jsonb_build_object('id', private.directory_public_id('sede', old.id)))
  ) then
    raise exception using errcode = 'P0001', message = 'directory_location_in_use',
      detail = 'La sede aparece en un perfil publicado.';
  end if;
  return old;
end;
$$;
create trigger directory_locations_before_delete before delete on public.directory_locations
  for each row execute function private.tg_directory_locations_before_delete();

-- Perfiles: valida y protege los campos que solo Administración puede cambiar.
create function private.tg_directory_profiles_before_write()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean;
begin
  new.professional_title := nullif(btrim(new.professional_title), '');
  new.summary := nullif(btrim(new.summary), '');
  new.bio := nullif(btrim(new.bio), '');
  new.license_number := nullif(btrim(new.license_number), '');
  new.modalities := private.directory_canonical(new.modalities, array['presencial', 'en-linea']);
  new.payment_methods := private.directory_canonical(new.payment_methods, array['efectivo', 'tarjeta', 'transferencia']);

  if cardinality(new.specialty_slugs) <> (select count(distinct s) from unnest(new.specialty_slugs) s)
     or exists (select 1 from unnest(new.specialty_slugs) s where s not in (select c.slug from public.directory_specialties c)) then
    raise exception using errcode = 'P0001', message = 'directory_invalid_specialty';
  end if;

  if new.portrait_photo_id is not null and (tg_op = 'INSERT' or new.portrait_photo_id is distinct from old.portrait_photo_id) then
    if not exists (select 1 from public.directory_photos ph where ph.id = new.portrait_photo_id and ph.profile_id = new.id) then
      raise exception using errcode = 'P0001', message = 'directory_photo_invalid';
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.published_snapshot := null;
    new.published_at := null;
    new.published_by := null;
    new.withdrawn_at := null;
    new.withdrawn_by := null;
    new.created_by := coalesce(v_uid, new.created_by);
    new.updated_by := new.created_by;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.organization_id <> old.organization_id or new.professional_id <> old.professional_id then
    raise exception using errcode = 'P0001', message = 'organization_immutable';
  end if;

  if new.slug is distinct from old.slug and old.published_at is not null then
    raise exception using errcode = 'P0001', message = 'directory_slug_locked',
      detail = 'El slug no cambia después de la primera publicación.';
  end if;

  if v_uid is not null then
    v_is_admin := private.is_admin_of(old.organization_id);
    -- El profesional solo cambia biografía, formación, trayectoria, idiomas y retrato.
    if not v_is_admin and (
      new.slug is distinct from old.slug
      or new.given_names is distinct from old.given_names
      or new.family_names is distinct from old.family_names
      or new.professional_title is distinct from old.professional_title
      or new.specialty_slugs is distinct from old.specialty_slugs
      or new.summary is distinct from old.summary
      or new.license_number is distinct from old.license_number
      or new.modalities is distinct from old.modalities
      or new.payment_methods is distinct from old.payment_methods
      or new.issues_invoice is distinct from old.issues_invoice
      or new.insurers is distinct from old.insurers
    ) then
      raise exception using errcode = '42501', message = 'directory_field_forbidden',
        detail = 'Ese dato del perfil solo lo cambia Administración.';
    end if;
  end if;

  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_by := coalesce(v_uid, new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;
create trigger directory_profiles_before_write before insert or update on public.directory_profiles
  for each row execute function private.tg_directory_profiles_before_write();

-- Fotos: dueño, rutas y tope de 8 por sede.
create function private.tg_directory_photos_before_write()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_owner_public_id text;
  v_count integer;
begin
  if tg_op = 'UPDATE' then
    if new.organization_id <> old.organization_id
      or new.profile_id is distinct from old.profile_id
      or new.location_id is distinct from old.location_id
      or new.storage_key <> old.storage_key
      or new.public_path <> old.public_path
      or new.width <> old.width or new.height <> old.height or new.bytes <> old.bytes
      or new.consent_confirmed <> old.consent_confirmed then
      raise exception using errcode = 'P0001', message = 'directory_photo_immutable';
    end if;
    new.alt := btrim(new.alt);
    new.caption := nullif(btrim(new.caption), '');
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_at := now();
    return new;
  end if;

  new.alt := btrim(new.alt);
  new.caption := nullif(btrim(new.caption), '');
  new.public_copy := false;
  new.created_by := coalesce((select auth.uid()), new.created_by);
  new.created_at := now();
  new.updated_at := now();

  if new.storage_key !~ ('^borradores/' || new.organization_id::text || '/[0-9a-f]{32}\.webp$') then
    raise exception using errcode = 'P0001', message = 'directory_photo_invalid';
  end if;

  if new.profile_id is not null then
    v_owner_public_id := private.directory_public_id('prof', new.profile_id);
    if new.public_path !~ ('^p/' || v_owner_public_id || '/') or new.caption is not null then
      raise exception using errcode = 'P0001', message = 'directory_photo_invalid';
    end if;
  else
    v_owner_public_id := private.directory_public_id('sede', new.location_id);
    if new.public_path !~ ('^s/' || v_owner_public_id || '/') then
      raise exception using errcode = 'P0001', message = 'directory_photo_invalid';
    end if;
    -- Serializa altas simultáneas en la misma sede.
    perform 1 from public.directory_locations l where l.id = new.location_id for update;
    select count(*) into v_count from public.directory_photos ph where ph.location_id = new.location_id;
    if v_count >= 8 then
      raise exception using errcode = 'P0001', message = 'directory_photo_limit',
        detail = 'Hasta 8 fotos por sede.';
    end if;
    if new.sort_order = 0 then
      new.sort_order := v_count;
    end if;
  end if;
  return new;
end;
$$;
create trigger directory_photos_before_write before insert or update on public.directory_photos
  for each row execute function private.tg_directory_photos_before_write();

-- Quita una foto de las fotos fijas publicadas (deja de estar disponible al borrarla).
create function private.directory_strip_photo(p_snapshot jsonb, p_path text)
returns jsonb
language sql immutable
set search_path = ''
as $$
  select jsonb_set(
    case when p_snapshot -> 'photo' ->> 'src' = p_path then p_snapshot - 'photo' else p_snapshot end,
    '{locations}',
    coalesce((
      select jsonb_agg(
        case
          when not (loc ? 'photos') then loc
          when (select count(*) from jsonb_array_elements(loc -> 'photos') ph where ph ->> 'src' <> p_path) = 0 then loc - 'photos'
          else jsonb_set(loc, '{photos}', (
            select jsonb_agg(ph order by ord) from jsonb_array_elements(loc -> 'photos') with ordinality as x(ph, ord)
            where ph ->> 'src' <> p_path))
        end
        order by lord)
      from jsonb_array_elements(p_snapshot -> 'locations') with ordinality as l(loc, lord)
    ), '[]'::jsonb)
  );
$$;

create function private.tg_directory_photos_before_delete()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- El retrato es obligatorio: el de un perfil publicado se reemplaza, no se quita.
  if exists (select 1 from public.directory_profiles d where d.portrait_photo_id = old.id and d.status = 'published') then
    raise exception using errcode = 'P0001', message = 'directory_portrait_required',
      detail = 'Sube otro retrato para reemplazarlo o retira el perfil.';
  end if;
  update public.directory_profiles d
  set published_snapshot = private.directory_strip_photo(d.published_snapshot, old.public_path)
  where d.organization_id = old.organization_id
    and d.status = 'published'
    and jsonb_path_exists(d.published_snapshot, '$.** ? (@ == $p)', jsonb_build_object('p', old.public_path));
  return old;
end;
$$;
create trigger directory_photos_before_delete before delete on public.directory_photos
  for each row execute function private.tg_directory_photos_before_delete();

-- -----------------------------------------------------------------------------
-- Foto fija: el JSON exacto del contrato PublicProfessional. Los campos
-- opcionales vacíos o no aprobados se omiten (nunca se envían como null).
-- -----------------------------------------------------------------------------
create function private.directory_json_list(p_items text[])
returns jsonb
language sql immutable parallel safe
set search_path = ''
as $$
  select case when coalesce(cardinality(p_items), 0) = 0 then null else to_jsonb(p_items) end;
$$;

create function private.directory_build_snapshot(p_profile_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with prof as (
    select d.*, private.directory_area_id(p.professional_type) as area_id
    from public.directory_profiles d
    join public.professionals p on p.id = d.professional_id
    where d.id = p_profile_id
  ),
  locs as (
    select l.*, pl.sort_order as link_order, pl.show_hours, private.directory_public_id('sede', l.id) as public_id
    from prof
    join public.directory_profile_locations pl on pl.profile_id = prof.id
    join public.directory_locations l on l.id = pl.location_id
  ),
  srv as (
    select ps.sort_order, s.name, s.id, s.description, s.duration_minutes, s.price, ps.show_price,
      (select jsonb_agg(l.public_id order by l.link_order, l.name, l.id) from locs l
        where cardinality(ps.location_ids) = 0 or l.id = any (ps.location_ids)) as location_ids
    from prof
    join public.directory_profile_services ps on ps.profile_id = prof.id
    join public.services s on s.id = ps.service_id and s.active
    join public.professional_services x on x.professional_id = prof.professional_id and x.service_id = s.id
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'id', private.directory_public_id('prof', prof.id),
    'slug', prof.slug,
    'status', 'published',
    'isDemo', false,
    'publicName', btrim(prof.given_names || ' ' || prof.family_names),
    'sortName', case when prof.given_names = '' then prof.family_names
                     when prof.family_names = '' then prof.given_names
                     else prof.family_names || ', ' || prof.given_names end,
    'professionalTitle', prof.professional_title,
    'areaId', prof.area_id,
    'specialtySlugs', (
      select coalesce(jsonb_agg(s.slug order by s.ord), '[]'::jsonb)
      from unnest(prof.specialty_slugs) with ordinality as s(slug, ord)
      join public.directory_specialties c on c.slug = s.slug and c.area_id = prof.area_id),
    'summary', prof.summary,
    'bio', prof.bio,
    'experience', private.directory_json_list(prof.experience),
    'education', private.directory_json_list(prof.education),
    'languages', private.directory_json_list(prof.languages),
    'licenseNumber', prof.license_number,
    'photo', (
      select jsonb_build_object('src', ph.public_path, 'alt', ph.alt, 'width', ph.width, 'height', ph.height, 'illustrative', false)
      from public.directory_photos ph where ph.id = prof.portrait_photo_id),
    'modalities', private.directory_json_list(prof.modalities),
    'paymentMethods', private.directory_json_list(prof.payment_methods),
    'issuesInvoice', prof.issues_invoice,
    'insurers', private.directory_json_list(prof.insurers),
    'locations', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', l.public_id,
        'name', l.name,
        'street', l.street,
        'neighborhood', l.neighborhood,
        'municipality', l.municipality,
        'city', l.city,
        'state', l.state,
        'postalCode', l.postal_code,
        'reference', l.reference,
        'phone', l.phone,
        'email', l.email,
        'latitude', trim_scale(l.latitude),
        'longitude', trim_scale(l.longitude),
        'wheelchairAccessible', l.wheelchair_accessible,
        'parking', l.parking,
        'photos', (
          select jsonb_agg(jsonb_build_object('src', ph.public_path, 'alt', ph.alt, 'caption', ph.caption,
                   'width', ph.width, 'height', ph.height, 'illustrative', false) order by ph.sort_order, ph.created_at, ph.id)
          from public.directory_photos ph where ph.location_id = l.id)
      ) order by l.link_order, l.name, l.id), '[]'::jsonb)
      from locs l),
    'services', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', private.directory_public_id('srv', s.id),
        'name', s.name,
        'description', nullif(btrim(s.description), ''),
        'durationMinutes', s.duration_minutes,
        'priceMXN', case when s.show_price then trim_scale(s.price) end,
        'locationIds', s.location_ids
      ) order by s.sort_order, s.name, s.id), '[]'::jsonb)
      from srv s where s.location_ids is not null),
    'officeHours', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'locationId', l.public_id, 'day', h.weekday, 'opens', to_char(h.opens, 'HH24:MI'), 'closes', to_char(h.closes, 'HH24:MI')
      ) order by l.link_order, l.name, l.id, h.weekday, h.opens), '[]'::jsonb)
      from public.directory_office_hours h
      join locs l on l.id = h.location_id and l.show_hours
      where h.profile_id = prof.id)
  ))
  from prof;
$$;

-- Requisitos para publicar (códigos que la aplicación traduce).
create function private.directory_problems(p_profile_id uuid)
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select array_remove(array[
    case when d.given_names = '' or d.family_names = '' then 'missing_names' end,
    case when private.directory_area_id(p.professional_type) is null then 'unsupported_area' end,
    case when not p.active then 'professional_inactive' end,
    case when d.portrait_photo_id is null then 'missing_portrait' end,
    case when not exists (select 1 from public.directory_profile_locations pl where pl.profile_id = d.id) then 'missing_location' end
  ], null)
  from public.directory_profiles d
  join public.professionals p on p.id = d.professional_id
  where d.id = p_profile_id;
$$;

-- -----------------------------------------------------------------------------
-- RPC para la aplicación
-- -----------------------------------------------------------------------------

-- Crea el perfil (borrador) de un profesional con un slug único. Idempotente.
create function public.directory_create_profile(p_professional_id uuid)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_prof public.professionals;
  v_id uuid;
begin
  select * into v_prof from public.professionals p where p.id = p_professional_id;
  -- Ojo con NULL: un profesional sin cuenta (user_id NULL) no debe dar «permitido».
  if v_prof.id is null
     or not (private.is_admin_of(v_prof.organization_id)
             or (v_prof.user_id is not null and v_prof.user_id = (select auth.uid()))) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  select d.id into v_id from public.directory_profiles d where d.professional_id = p_professional_id;
  if v_id is not null then
    return v_id;
  end if;
  insert into public.directory_profiles (organization_id, professional_id, slug)
  values (v_prof.organization_id, v_prof.id, private.directory_unique_slug(private.directory_slug_base(v_prof.display_name), null))
  returning id into v_id;
  return v_id;
end;
$$;

-- Slug sugerido a partir de un nombre (no reserva nada).
create function public.directory_suggest_slug(p_profile_id uuid, p_name text)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.directory_can_manage(p_profile_id) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  return private.directory_unique_slug(private.directory_slug_base(p_name), p_profile_id);
end;
$$;

-- Vista previa: la foto fija que se publicaría, lo que falta y si hay cambios sin publicar.
create function public.directory_profile_check(p_profile_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_snapshot jsonb;
  v_profile public.directory_profiles;
begin
  if not private.directory_can_manage(p_profile_id) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  select * into v_profile from public.directory_profiles d where d.id = p_profile_id;
  v_snapshot := private.directory_build_snapshot(p_profile_id);
  return jsonb_build_object(
    'snapshot', v_snapshot,
    'problems', to_jsonb(private.directory_problems(p_profile_id)),
    'has_changes', v_profile.status = 'published' and v_profile.published_snapshot is distinct from v_snapshot
  );
end;
$$;

create function public.directory_publish(p_profile_id uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_profile public.directory_profiles;
  v_problems text[];
  v_snapshot jsonb;
begin
  if not private.directory_can_manage(p_profile_id) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  select * into v_profile from public.directory_profiles d where d.id = p_profile_id for update;
  v_problems := private.directory_problems(p_profile_id);
  if cardinality(v_problems) > 0 then
    raise exception using errcode = 'P0001', message = 'directory_not_ready', detail = array_to_string(v_problems, ',');
  end if;
  v_snapshot := private.directory_build_snapshot(p_profile_id);
  update public.directory_profiles d
  set status = 'published',
      published_snapshot = v_snapshot,
      published_at = now(),
      published_by = (select auth.uid()),
      withdrawn_at = null,
      withdrawn_by = null
  where d.id = p_profile_id;
  return v_snapshot;
end;
$$;

-- Retirar lo saca de inmediato de la lectura pública y borra la foto fija.
create function public.directory_withdraw(p_profile_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not private.directory_can_manage(p_profile_id) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  update public.directory_profiles d
  set status = 'withdrawn',
      published_snapshot = null,
      withdrawn_at = now(),
      withdrawn_by = (select auth.uid())
  where d.id = p_profile_id and d.status = 'published';
end;
$$;

-- Sedes que muestra el perfil, en orden: [{ "location_id": uuid, "show_hours": bool }].
create function public.directory_set_profile_locations(p_profile_id uuid, p_items jsonb)
returns void
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select d.organization_id into v_org from public.directory_profiles d where d.id = p_profile_id;
  if v_org is null or not private.is_admin_of(v_org) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_input';
  end if;
  delete from public.directory_profile_locations pl
  where pl.profile_id = p_profile_id
    and pl.location_id not in (select (i ->> 'location_id')::uuid from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i);
  insert into public.directory_profile_locations (organization_id, profile_id, location_id, sort_order, show_hours)
  select v_org, p_profile_id, (i ->> 'location_id')::uuid, (ord - 1)::smallint, coalesce((i ->> 'show_hours')::boolean, true)
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as x(i, ord)
  on conflict (profile_id, location_id) do update set sort_order = excluded.sort_order, show_hours = excluded.show_hours;
end;
$$;

-- Servicios que muestra el perfil, en orden:
-- [{ "service_id": uuid, "show_price": bool, "location_ids": [uuid] }].
create function public.directory_set_profile_services(p_profile_id uuid, p_items jsonb)
returns void
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  v_profile public.directory_profiles;
begin
  select * into v_profile from public.directory_profiles d where d.id = p_profile_id;
  if v_profile.id is null or not private.is_admin_of(v_profile.organization_id) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_input';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i
    where not exists (
      select 1 from public.professional_services x
      where x.professional_id = v_profile.professional_id and x.service_id = (i ->> 'service_id')::uuid)
  ) then
    raise exception using errcode = 'P0001', message = 'service_not_offered';
  end if;
  delete from public.directory_profile_services ps where ps.profile_id = p_profile_id;
  insert into public.directory_profile_services (organization_id, profile_id, service_id, sort_order, show_price, location_ids)
  select v_profile.organization_id, p_profile_id, (i ->> 'service_id')::uuid, (ord - 1)::smallint,
         coalesce((i ->> 'show_price')::boolean, false),
         coalesce((select array_agg(value::uuid) from jsonb_array_elements_text(i -> 'location_ids')), '{}'::uuid[])
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as x(i, ord);
end;
$$;

-- Horario de atención: [{ "location_id": uuid, "weekday": 1-7, "opens": "09:00", "closes": "14:00" }].
create function public.directory_set_office_hours(p_profile_id uuid, p_hours jsonb)
returns void
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select d.organization_id into v_org from public.directory_profiles d where d.id = p_profile_id;
  if v_org is null or not private.is_admin_of(v_org) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if jsonb_typeof(coalesce(p_hours, '[]'::jsonb)) <> 'array' then
    raise exception using errcode = 'P0001', message = 'invalid_input';
  end if;
  delete from public.directory_office_hours h where h.profile_id = p_profile_id;
  insert into public.directory_office_hours (organization_id, profile_id, location_id, weekday, opens, closes)
  select v_org, p_profile_id, (h ->> 'location_id')::uuid, (h ->> 'weekday')::smallint, (h ->> 'opens')::time, (h ->> 'closes')::time
  from jsonb_array_elements(coalesce(p_hours, '[]'::jsonb)) h;
end;
$$;

-- Estado de las fotos del espacio para sincronizar el origen de medios:
--   wanted: alguna foto fija publicada la usa (debe existir la copia pública).
--   orphan: retrato reemplazado que ya nadie usa (se puede borrar por completo).
create function public.directory_media_state(p_organization_id uuid)
returns table (id uuid, storage_key text, public_path text, public_copy boolean, wanted boolean, orphan boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if p_organization_id not in (select private.directory_org_ids()) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  return query
  with ph as (
    select x.*, exists (
      select 1 from public.directory_profiles d
      where d.organization_id = x.organization_id and d.status = 'published'
        and jsonb_path_exists(d.published_snapshot, '$.** ? (@ == $p)', jsonb_build_object('p', x.public_path))
    ) as is_wanted
    from public.directory_photos x
    where x.organization_id = p_organization_id
  )
  select ph.id, ph.storage_key, ph.public_path, ph.public_copy, ph.is_wanted,
    (ph.profile_id is not null and not ph.is_wanted
      and not exists (select 1 from public.directory_profiles d where d.portrait_photo_id = ph.id))
  from ph;
end;
$$;

-- Registra el resultado de la sincronización. Solo acepta cambios coherentes
-- con el estado: quitar la copia de algo que se usa o borrar algo vigente se ignora.
create function public.directory_media_mark(p_organization_id uuid, p_copied uuid[], p_removed uuid[], p_deleted uuid[])
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if p_organization_id not in (select private.directory_org_ids()) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  update public.directory_photos ph set public_copy = true
  where ph.organization_id = p_organization_id and ph.id = any (coalesce(p_copied, '{}'));
  update public.directory_photos ph set public_copy = false
  where ph.organization_id = p_organization_id and ph.id = any (coalesce(p_removed, '{}'))
    and ph.id in (select s.id from public.directory_media_state(p_organization_id) s where not s.wanted);
  delete from public.directory_photos ph
  where ph.organization_id = p_organization_id and ph.id = any (coalesce(p_deleted, '{}'))
    and ph.id in (select s.id from public.directory_media_state(p_organization_id) s where s.orphan);
end;
$$;

-- -----------------------------------------------------------------------------
-- Lectura pública (servidor del sitio público, con token)
-- -----------------------------------------------------------------------------
create function public.directory_published_profiles(p_token text, p_slug text default null)
returns table (organization_id uuid, profile jsonb, published_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from private.directory_api_tokens t
    where t.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and t.revoked_at is null
  ) then
    raise exception using errcode = '28000', message = 'directory_token_invalid';
  end if;
  return query
  select d.organization_id, d.published_snapshot, d.published_at
  from public.directory_profiles d
  join public.professionals p on p.id = d.professional_id
  where d.status = 'published'
    and d.published_snapshot is not null
    and p.active
    and (p_slug is null or d.slug = p_slug)
  order by d.published_snapshot ->> 'sortName', d.slug;
end;
$$;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.directory_specialties enable row level security;
alter table public.directory_locations enable row level security;
alter table public.directory_profiles enable row level security;
alter table public.directory_photos enable row level security;
alter table public.directory_profile_locations enable row level security;
alter table public.directory_profile_services enable row level security;
alter table public.directory_office_hours enable row level security;
alter table private.directory_api_tokens enable row level security;

create policy directory_specialties_select on public.directory_specialties for select to authenticated using (true);

-- Sedes: Administración las gestiona; el profesional vinculado las consulta. Recepción no.
create policy directory_locations_select on public.directory_locations for select to authenticated
  using (organization_id in (select private.directory_org_ids()));
create policy directory_locations_insert on public.directory_locations for insert to authenticated
  with check (organization_id in (select private.admin_org_ids()));
create policy directory_locations_update on public.directory_locations for update to authenticated
  using (organization_id in (select private.admin_org_ids()))
  with check (organization_id in (select private.admin_org_ids()));
create policy directory_locations_delete on public.directory_locations for delete to authenticated
  using (organization_id in (select private.admin_org_ids()));

-- Perfiles: Administración del espacio o el propio profesional. Se crean con directory_create_profile().
create policy directory_profiles_select on public.directory_profiles for select to authenticated
  using (organization_id in (select private.admin_org_ids()) or id in (select private.directory_own_profile_ids()));
create policy directory_profiles_update on public.directory_profiles for update to authenticated
  using (organization_id in (select private.admin_org_ids()) or id in (select private.directory_own_profile_ids()))
  with check (organization_id in (select private.admin_org_ids()) or id in (select private.directory_own_profile_ids()));

-- Fotos: las de sedes las gestiona Administración; el retrato, también el propio profesional.
create policy directory_photos_select on public.directory_photos for select to authenticated
  using (
    organization_id in (select private.admin_org_ids())
    or (location_id is not null and organization_id in (select private.own_professional_org_ids()))
    or profile_id in (select private.directory_own_profile_ids())
  );
create policy directory_photos_insert on public.directory_photos for insert to authenticated
  with check (
    organization_id in (select private.admin_org_ids())
    or profile_id in (select private.directory_own_profile_ids())
  );
create policy directory_photos_update on public.directory_photos for update to authenticated
  using (organization_id in (select private.admin_org_ids()) or profile_id in (select private.directory_own_profile_ids()))
  with check (organization_id in (select private.admin_org_ids()) or profile_id in (select private.directory_own_profile_ids()));
create policy directory_photos_delete on public.directory_photos for delete to authenticated
  using (organization_id in (select private.admin_org_ids()) or profile_id in (select private.directory_own_profile_ids()));

-- Qué muestra el perfil: lo ven quienes ven el perfil; lo cambia Administración.
create policy directory_profile_locations_select on public.directory_profile_locations for select to authenticated
  using (organization_id in (select private.admin_org_ids()) or profile_id in (select private.directory_own_profile_ids()));
create policy directory_profile_locations_write on public.directory_profile_locations for all to authenticated
  using (organization_id in (select private.admin_org_ids()))
  with check (organization_id in (select private.admin_org_ids()));

create policy directory_profile_services_select on public.directory_profile_services for select to authenticated
  using (organization_id in (select private.admin_org_ids()) or profile_id in (select private.directory_own_profile_ids()));
create policy directory_profile_services_write on public.directory_profile_services for all to authenticated
  using (organization_id in (select private.admin_org_ids()))
  with check (organization_id in (select private.admin_org_ids()));

create policy directory_office_hours_select on public.directory_office_hours for select to authenticated
  using (organization_id in (select private.admin_org_ids()) or profile_id in (select private.directory_own_profile_ids()));
create policy directory_office_hours_write on public.directory_office_hours for all to authenticated
  using (organization_id in (select private.admin_org_ids()))
  with check (organization_id in (select private.admin_org_ids()));

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on
  public.directory_specialties, public.directory_locations, public.directory_profiles, public.directory_photos,
  public.directory_profile_locations, public.directory_profile_services, public.directory_office_hours
from anon, authenticated;
revoke all on private.directory_api_tokens from public, anon, authenticated;

grant select on
  public.directory_specialties, public.directory_locations, public.directory_profiles, public.directory_photos,
  public.directory_profile_locations, public.directory_profile_services, public.directory_office_hours
to authenticated;

grant insert (organization_id, name, street, neighborhood, municipality, city, state, postal_code, reference, phone, email,
              latitude, longitude, wheelchair_accessible, parking)
  on public.directory_locations to authenticated;
grant update (name, street, neighborhood, municipality, city, state, postal_code, reference, phone, email,
              latitude, longitude, wheelchair_accessible, parking)
  on public.directory_locations to authenticated;
grant delete on public.directory_locations to authenticated;

-- El estado, la foto fija y las fechas de publicación solo cambian con las RPC.
grant update (slug, given_names, family_names, professional_title, specialty_slugs, summary, bio, education, experience,
              languages, license_number, modalities, payment_methods, issues_invoice, insurers, portrait_photo_id)
  on public.directory_profiles to authenticated;

grant insert (organization_id, profile_id, location_id, storage_key, public_path, alt, caption, width, height, bytes, sort_order, consent_confirmed)
  on public.directory_photos to authenticated;
grant update (alt, caption, sort_order) on public.directory_photos to authenticated;
grant delete on public.directory_photos to authenticated;

grant insert (organization_id, profile_id, location_id, sort_order, show_hours), delete on public.directory_profile_locations to authenticated;
grant update (sort_order, show_hours) on public.directory_profile_locations to authenticated;
grant insert (organization_id, profile_id, service_id, sort_order, show_price, location_ids), delete on public.directory_profile_services to authenticated;
grant insert (organization_id, profile_id, location_id, weekday, opens, closes), delete on public.directory_office_hours to authenticated;

-- Funciones
revoke execute on function
  public.directory_create_profile(uuid), public.directory_suggest_slug(uuid, text), public.directory_profile_check(uuid),
  public.directory_publish(uuid), public.directory_withdraw(uuid), public.directory_set_profile_locations(uuid, jsonb),
  public.directory_set_profile_services(uuid, jsonb), public.directory_set_office_hours(uuid, jsonb),
  public.directory_media_state(uuid), public.directory_media_mark(uuid, uuid[], uuid[], uuid[]),
  public.directory_published_profiles(text, text)
from public, anon;
grant execute on function
  public.directory_create_profile(uuid), public.directory_suggest_slug(uuid, text), public.directory_profile_check(uuid),
  public.directory_publish(uuid), public.directory_withdraw(uuid), public.directory_set_profile_locations(uuid, jsonb),
  public.directory_set_profile_services(uuid, jsonb), public.directory_set_office_hours(uuid, jsonb),
  public.directory_media_state(uuid), public.directory_media_mark(uuid, uuid[], uuid[], uuid[])
to authenticated, service_role;
-- La lectura pública la valida el propio token (sin sesión de usuario).
grant execute on function public.directory_published_profiles(text, text) to anon, authenticated, service_role;

revoke execute on function
  private.directory_area_id(text), private.directory_public_id(text, uuid), private.directory_text_list_ok(text[], integer, integer),
  private.directory_slug_base(text), private.directory_unique_slug(text, uuid), private.directory_canonical(text[], text[]),
  private.own_professional_org_ids(), private.directory_org_ids(), private.directory_own_profile_ids(), private.directory_can_manage(uuid),
  private.tg_directory_locations_normalize(), private.tg_directory_locations_before_delete(), private.tg_directory_profiles_before_write(),
  private.tg_directory_photos_before_write(), private.directory_strip_photo(jsonb, text), private.tg_directory_photos_before_delete(),
  private.directory_json_list(text[]), private.directory_build_snapshot(uuid), private.directory_problems(uuid)
from public, anon;
grant execute on function
  private.directory_area_id(text), private.directory_public_id(text, uuid), private.directory_text_list_ok(text[], integer, integer),
  private.directory_slug_base(text), private.directory_canonical(text[], text[]),
  private.own_professional_org_ids(), private.directory_org_ids(), private.directory_own_profile_ids(), private.directory_can_manage(uuid),
  private.tg_directory_locations_normalize(), private.tg_directory_locations_before_delete(), private.tg_directory_profiles_before_write(),
  private.tg_directory_photos_before_write(), private.directory_strip_photo(jsonb, text), private.tg_directory_photos_before_delete(),
  private.directory_json_list(text[])
to authenticated, service_role;
-- El armado de la foto fija y el generador de slugs solo se usan desde las RPC.
revoke execute on function private.directory_build_snapshot(uuid), private.directory_problems(uuid), private.directory_unique_slug(text, uuid)
  from authenticated;
grant execute on function private.directory_build_snapshot(uuid), private.directory_problems(uuid), private.directory_unique_slug(text, uuid)
  to service_role;

-- -----------------------------------------------------------------------------
-- Plan: el perfil público se incluye en todos los planes (editable después en
-- el panel de la plataforma).
-- -----------------------------------------------------------------------------
insert into public.plan_entitlements (plan_id, feature_code, enabled, usage_limit)
select p.id, 'directory.profile', true, null
from public.subscription_plans p
on conflict (plan_id, feature_code) do nothing;
