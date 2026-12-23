-- Additive migration matching Supabase base 2 (version 20261223053312: editorial_notes_and_structure).
-- Implements the editorial notes schema, source classification, quotes/figures tables,
-- RLS policies, and the hard publication guard trigger on public.informes (estado = 'published').

alter table public.informes
  add column if not exists formato text check (formato in ('informe', 'nota_breve')),
  add column if not exists bajada text,
  add column if not exists aprobado_por text,
  add column if not exists aprobado_en timestamptz;

create table if not exists public.notas_editor (
  id uuid primary key default gen_random_uuid(),
  informe_id uuid not null references public.informes(id) on delete cascade,
  formato text not null check (formato in ('informe', 'nota_breve')),
  observaciones text[] not null,
  que_falta text not null,
  editor text not null,
  creada_en timestamptz not null default now(),
  constraint observaciones_3_a_8 check (cardinality(observaciones) between 3 and 8)
);

create table if not exists public.fuentes_informe (
  id uuid primary key default gen_random_uuid(),
  informe_id uuid not null references public.informes(id) on delete cascade,
  url text not null,
  clase text not null check (clase in ('fuente_primaria', 'cobertura_analizada', 'contexto')),
  titulo_corto text not null,
  organismo_o_medio text not null,
  fecha_documento date,
  revisada_por text,
  revisada_en timestamptz
);

create table if not exists public.citas_informe (
  id uuid primary key default gen_random_uuid(),
  informe_id uuid not null references public.informes(id) on delete cascade,
  texto text not null,
  url text not null,
  constraint cita_max_15_palabras
    check (cardinality(regexp_split_to_array(trim(texto), '\s+')) <= 15)
);

create table if not exists public.cifras_informe (
  id uuid primary key default gen_random_uuid(),
  informe_id uuid not null references public.informes(id) on delete cascade,
  valor text not null,
  unidad text not null,
  periodo text not null,
  base_comparativa text,
  url text not null
);

alter table public.notas_editor enable row level security;
alter table public.fuentes_informe enable row level security;
alter table public.citas_informe enable row level security;
alter table public.cifras_informe enable row level security;

drop policy if exists notas_editor_admin_read on public.notas_editor;
create policy notas_editor_admin_read on public.notas_editor
  for select to authenticated
  using (public.is_editorial_admin());

drop policy if exists fuentes_informe_admin_read on public.fuentes_informe;
create policy fuentes_informe_admin_read on public.fuentes_informe
  for select to authenticated
  using (public.is_editorial_admin());

drop policy if exists fuentes_informe_published_read on public.fuentes_informe;
create policy fuentes_informe_published_read on public.fuentes_informe
  for select to anon, authenticated
  using (exists (
    select 1 from public.informes i
    where i.id = fuentes_informe.informe_id and i.estado = 'published'
  ));

drop policy if exists citas_informe_admin_read on public.citas_informe;
create policy citas_informe_admin_read on public.citas_informe
  for select to authenticated
  using (public.is_editorial_admin());

drop policy if exists citas_informe_published_read on public.citas_informe;
create policy citas_informe_published_read on public.citas_informe
  for select to anon, authenticated
  using (exists (
    select 1 from public.informes i
    where i.id = citas_informe.informe_id and i.estado = 'published'
  ));

drop policy if exists cifras_informe_admin_read on public.cifras_informe;
create policy cifras_informe_admin_read on public.cifras_informe
  for select to authenticated
  using (public.is_editorial_admin());

drop policy if exists cifras_informe_published_read on public.cifras_informe;
create policy cifras_informe_published_read on public.cifras_informe
  for select to anon, authenticated
  using (exists (
    select 1 from public.informes i
    where i.id = cifras_informe.informe_id and i.estado = 'published'
  ));

revoke all on public.notas_editor, public.fuentes_informe, public.citas_informe, public.cifras_informe
  from public, anon, authenticated;
grant select on public.fuentes_informe, public.citas_informe, public.cifras_informe to anon, authenticated;
grant select on public.notas_editor to authenticated;
grant select, insert, update, delete on public.notas_editor, public.fuentes_informe, public.citas_informe, public.cifras_informe
  to service_role;

-- Hard guard: no report can be published without recorded human approval, editor notes, and a reviewed primary source.
create or replace function public.exigir_requisitos_de_publicacion()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  if new.estado = 'published' then
    if new.aprobado_por is null or length(trim(new.aprobado_por)) < 2 or new.aprobado_en is null then
      raise exception 'No se puede publicar sin aprobación humana registrada';
    end if;
    if not exists (
      select 1 from public.notas_editor where informe_id = new.id
    ) then
      raise exception 'No se puede publicar sin notas del editor';
    end if;
    if not exists (
      select 1
        from public.fuentes_informe
       where informe_id = new.id
         and clase = 'fuente_primaria'
         and revisada_por is not null
         and length(trim(revisada_por)) >= 2
    ) then
      raise exception 'No se puede publicar sin una fuente primaria revisada por una persona';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_requisitos_publicacion on public.informes;
create trigger trg_requisitos_publicacion
  before insert or update on public.informes
  for each row execute function public.exigir_requisitos_de_publicacion();
