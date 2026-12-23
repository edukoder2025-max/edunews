-- Phase 1 schema for the new El Irónico editorial website.
-- Additive only: creates new editorial tables and functions; it does not alter,
-- read, migrate, or delete historic editorial tables or the private app schema.
-- Apply only to the separately approved website Supabase project after review.

begin;

create table public.medios (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  nombre text not null check (length(trim(nombre)) between 1 and 120),
  pais char(2) not null check (pais ~ '^[A-Z]{2}$'),
  url text not null check (url ~ '^https://'),
  feed_url text check (feed_url is null or feed_url ~ '^https://'),
  activo boolean not null default false,
  verificacion_nota text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table public.titulares (
  id uuid primary key default gen_random_uuid(),
  medio_id uuid not null references public.medios(id) on delete restrict,
  url_source text not null unique check (url_source ~ '^https?://'),
  titulo text not null check (length(trim(titulo)) between 1 and 500),
  titulo_normalizado text not null check (length(trim(titulo_normalizado)) between 1 and 500),
  titulo_sha256 text not null check (titulo_sha256 ~ '^[0-9a-f]{64}$'),
  publicado_en timestamptz,
  estado text not null default 'draft' check (estado in ('draft', 'pending', 'approved', 'rejected', 'published')),
  primera_lectura_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table public.puntajes (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null references public.titulares(id) on delete restrict,
  criterio text not null check (length(trim(criterio)) between 1 and 80),
  puntaje numeric(5,2) not null check (puntaje between 0 and 100),
  fundamento text check (fundamento is null or length(fundamento) <= 2000),
  calculado_en timestamptz not null default now(),
  unique (titular_id, criterio)
);

create table public.cambios_titular (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null references public.titulares(id) on delete restrict,
  titulo_anterior text not null check (length(trim(titulo_anterior)) between 1 and 500),
  titulo_nuevo text not null check (length(trim(titulo_nuevo)) between 1 and 500),
  hash_anterior text not null check (hash_anterior ~ '^[0-9a-f]{64}$'),
  hash_nuevo text not null check (hash_nuevo ~ '^[0-9a-f]{64}$'),
  estado text not null default 'draft' check (estado in ('draft', 'pending', 'approved', 'rejected', 'published')),
  detectado_en timestamptz not null default now(),
  revisado_en timestamptz
);

create table public.grupos (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  titulo text not null check (length(trim(titulo)) between 1 and 240),
  analisis text not null check (length(trim(analisis)) between 1 and 20000),
  estado text not null default 'draft' check (estado in ('draft', 'pending', 'approved', 'rejected', 'published')),
  publicado_en timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table public.grupo_titulares (
  grupo_id uuid not null references public.grupos(id) on delete restrict,
  titular_id uuid not null references public.titulares(id) on delete restrict,
  agregado_en timestamptz not null default now(),
  primary key (grupo_id, titular_id)
);

create table public.informes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  titulo text not null check (length(trim(titulo)) between 1 and 240),
  analisis text not null check (length(trim(analisis)) between 1 and 30000),
  estado text not null default 'draft' check (estado in ('draft', 'pending', 'approved', 'rejected', 'published')),
  publicado_en timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table public.correcciones (
  id uuid primary key default gen_random_uuid(),
  informe_id uuid not null references public.informes(id) on delete restrict,
  nota text not null check (length(trim(nota)) between 1 and 4000),
  estado text not null default 'draft' check (estado in ('draft', 'pending', 'approved', 'rejected', 'published')),
  publicado_en timestamptz,
  creado_en timestamptz not null default now()
);

create table public.revisiones (
  id uuid primary key default gen_random_uuid(),
  entidad text not null check (entidad in ('titular', 'cambio_titular', 'grupo', 'informe', 'correccion')),
  entidad_id uuid not null,
  decision text not null check (decision in ('approve', 'reject', 'changes_requested')),
  admin_email text not null,
  nota text check (nota is null or length(nota) <= 4000),
  creado_en timestamptz not null default now()
);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  admin_email text not null,
  endpoint text not null unique check (endpoint ~ '^https://'),
  p256dh text not null,
  auth_secret text not null,
  activa boolean not null default true,
  creado_en timestamptz not null default now(),
  ultimo_uso_en timestamptz
);

create table public.config (
  clave text primary key check (length(trim(clave)) between 1 and 100),
  valor jsonb not null,
  descripcion text not null check (length(trim(descripcion)) between 1 and 300),
  actualizado_en timestamptz not null default now()
);

create table public.api_usage (
  id uuid primary key default gen_random_uuid(),
  servicio text not null check (length(trim(servicio)) between 1 and 80),
  ruta text not null check (length(trim(ruta)) between 1 and 240),
  llamadas integer not null default 1 check (llamadas > 0),
  costo_estimado numeric(12,6) not null default 0 check (costo_estimado >= 0),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  registrado_en timestamptz not null default now()
);

create index titulares_estado_publicado_idx on public.titulares (estado, publicado_en desc);
create index titulares_medio_fecha_idx on public.titulares (medio_id, publicado_en desc);
create index puntajes_titular_idx on public.puntajes (titular_id, calculado_en desc);
create index cambios_titular_estado_idx on public.cambios_titular (estado, detectado_en desc);
create index grupos_estado_publicado_idx on public.grupos (estado, publicado_en desc);
create index informes_estado_publicado_idx on public.informes (estado, publicado_en desc);
create index correcciones_informe_estado_idx on public.correcciones (informe_id, estado, creado_en desc);
create index revisiones_entidad_idx on public.revisiones (entidad, entidad_id, creado_en desc);
create index api_usage_registrado_idx on public.api_usage (registrado_en desc);

insert into public.config (clave, valor, descripcion) values
  ('admin_email', 'null'::jsonb, 'Email exacto del único administrador; configurar con ADMIN_EMAIL antes de habilitar acceso administrativo.'),
  ('ingesta_habilitada', 'false'::jsonb, 'Interruptor inicial de ingesta; permanece desactivado hasta completar revisión y autorización.'),
  ('max_items_por_feed', '50'::jsonb, 'Límite de titulares parseados por fuente en cada ejecución.'),
  ('max_rss_bytes', '1000000'::jsonb, 'Tamaño máximo de un documento RSS en bytes.'),
  ('max_quote_words', '15'::jsonb, 'Máximo de palabras para una cita breve en contenido editorial futuro.'),
  ('timezone', '"America/Argentina/Buenos_Aires"'::jsonb, 'Zona horaria operativa del proyecto.')
on conflict (clave) do nothing;

create or replace function public.is_editorial_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select coalesce(
    pg_catalog.lower(auth.jwt() ->> 'email') = pg_catalog.lower((
      select c.valor #>> '{}' from public.config as c where c.clave = 'admin_email'
    )),
    false
  );
$$;

comment on function public.is_editorial_admin() is
  'Checks the authenticated JWT email against the single ADMIN_EMAIL value in public.config; unset configuration fails closed.';

-- Atomic URL deduplication and headline-change audit. Only the server service role
-- can execute this function. No feed description, summary, or story body is accepted.
create or replace function public.registrar_titular_rss(
  p_medio_id uuid,
  p_url_source text,
  p_titulo text,
  p_titulo_normalizado text,
  p_titulo_sha256 text,
  p_publicado_en timestamptz default null
)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  inserted_id uuid;
  existing public.titulares%rowtype;
begin
  if p_titulo is null or pg_catalog.length(pg_catalog.btrim(p_titulo)) not between 1 and 500 then
    raise exception 'invalid headline';
  end if;
  if p_titulo_normalizado is null or pg_catalog.length(pg_catalog.btrim(p_titulo_normalizado)) not between 1 and 500 then
    raise exception 'invalid normalized headline';
  end if;
  if p_titulo_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid headline hash';
  end if;
  if p_url_source !~ '^https?://' then
    raise exception 'invalid source URL';
  end if;

  insert into public.titulares (
    medio_id, url_source, titulo, titulo_normalizado, titulo_sha256, publicado_en, estado
  ) values (
    p_medio_id, p_url_source, p_titulo, p_titulo_normalizado, p_titulo_sha256, p_publicado_en, 'draft'
  ) on conflict (url_source) do nothing
  returning id into inserted_id;

  if inserted_id is not null then
    return 'inserted';
  end if;

  select * into existing
    from public.titulares
   where url_source = p_url_source
   for update;
  if not found then
    raise exception 'headline URL conflict could not be resolved';
  end if;

  if existing.titulo_sha256 = p_titulo_sha256 then
    return 'unchanged';
  end if;

  update public.titulares
     set titulo = p_titulo,
         titulo_normalizado = p_titulo_normalizado,
         titulo_sha256 = p_titulo_sha256,
         publicado_en = coalesce(p_publicado_en, existing.publicado_en),
         estado = 'draft',
         actualizado_en = now()
   where id = existing.id;

  insert into public.cambios_titular (
    titular_id, titulo_anterior, titulo_nuevo, hash_anterior, hash_nuevo, estado
  ) values (
    existing.id, existing.titulo, p_titulo, existing.titulo_sha256, p_titulo_sha256, 'draft'
  );

  return 'changed';
end;
$$;

revoke all on function public.is_editorial_admin() from public;
grant execute on function public.is_editorial_admin() to anon, authenticated, service_role;
revoke all on function public.registrar_titular_rss(uuid, text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.registrar_titular_rss(uuid, text, text, text, text, timestamptz) to service_role;

alter table public.medios enable row level security;
alter table public.titulares enable row level security;
alter table public.puntajes enable row level security;
alter table public.cambios_titular enable row level security;
alter table public.grupos enable row level security;
alter table public.grupo_titulares enable row level security;
alter table public.informes enable row level security;
alter table public.correcciones enable row level security;
alter table public.revisiones enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.config enable row level security;
alter table public.api_usage enable row level security;

create policy medios_published_read on public.medios
  for select to anon, authenticated
  using (activo and exists (
    select 1 from public.titulares t where t.medio_id = medios.id and t.estado = 'published'
  ));
create policy medios_admin_read on public.medios
  for select to authenticated using (public.is_editorial_admin());

create policy titulares_published_read on public.titulares
  for select to anon, authenticated using (estado = 'published');
create policy titulares_admin_read on public.titulares
  for select to authenticated using (public.is_editorial_admin());

create policy puntajes_published_read on public.puntajes
  for select to anon, authenticated using (exists (
    select 1 from public.titulares t where t.id = puntajes.titular_id and t.estado = 'published'
  ));
create policy puntajes_admin_read on public.puntajes
  for select to authenticated using (public.is_editorial_admin());

create policy cambios_published_read on public.cambios_titular
  for select to anon, authenticated using (estado = 'published' and exists (
    select 1 from public.titulares t where t.id = cambios_titular.titular_id and t.estado = 'published'
  ));
create policy cambios_admin_read on public.cambios_titular
  for select to authenticated using (public.is_editorial_admin());

create policy grupos_published_read on public.grupos
  for select to anon, authenticated using (estado = 'published');
create policy grupos_admin_read on public.grupos
  for select to authenticated using (public.is_editorial_admin());

create policy grupo_titulares_published_read on public.grupo_titulares
  for select to anon, authenticated using (
    exists (select 1 from public.grupos g where g.id = grupo_titulares.grupo_id and g.estado = 'published')
    and exists (select 1 from public.titulares t where t.id = grupo_titulares.titular_id and t.estado = 'published')
  );
create policy grupo_titulares_admin_read on public.grupo_titulares
  for select to authenticated using (public.is_editorial_admin());

create policy informes_published_read on public.informes
  for select to anon, authenticated using (estado = 'published');
create policy informes_admin_read on public.informes
  for select to authenticated using (public.is_editorial_admin());

create policy correcciones_published_read on public.correcciones
  for select to anon, authenticated using (estado = 'published' and exists (
    select 1 from public.informes i where i.id = correcciones.informe_id and i.estado = 'published'
  ));
create policy correcciones_admin_read on public.correcciones
  for select to authenticated using (public.is_editorial_admin());

create policy revisiones_admin_read on public.revisiones
  for select to authenticated using (public.is_editorial_admin());
create policy push_subscriptions_admin_read on public.push_subscriptions
  for select to authenticated using (public.is_editorial_admin());
create policy config_admin_read on public.config
  for select to authenticated using (public.is_editorial_admin());
create policy api_usage_admin_read on public.api_usage
  for select to authenticated using (public.is_editorial_admin());

-- Clients can read through RLS only; all INSERT/UPDATE/DELETE operations are server-side.
revoke all on public.medios, public.titulares, public.puntajes, public.cambios_titular,
  public.grupos, public.grupo_titulares, public.informes, public.correcciones,
  public.revisiones, public.push_subscriptions, public.config, public.api_usage
  from public, anon, authenticated;

grant select on public.medios, public.titulares, public.puntajes, public.cambios_titular,
  public.grupos, public.grupo_titulares, public.informes, public.correcciones,
  public.revisiones, public.push_subscriptions, public.config, public.api_usage
  to anon, authenticated;

grant select, insert, update, delete on public.medios, public.titulares, public.puntajes,
  public.cambios_titular, public.grupos, public.grupo_titulares, public.informes,
  public.correcciones, public.revisiones, public.push_subscriptions, public.config,
  public.api_usage to service_role;

commit;
