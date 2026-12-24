-- Additive alignment with El Irónico Master Instructions (Sections 3, 6, 7, 8):
-- - Adds candidata, aprobada_por_humano, borrador, fuente_no_localizada pipeline states
-- - Adds fuente_declarativa source class (keeps primary source requirement strict in publish trigger)
-- - Adds radar scoring, version_vista, hipotesis_neutral, riesgos, derecho_a_replica, meta_descripcion columns
-- - Adds editorial_operaciones table for Tasks 1 (discarded log), 3, 4, 5 and 6 in /admin
-- Additive only: preserves all historic and published rows.

begin;

-- 1. Extend pipeline_ejecuciones states without removing legacy/intermediate states.
alter table public.pipeline_ejecuciones
  drop constraint if exists pipeline_ejecuciones_estado_check;
alter table public.pipeline_ejecuciones
  add constraint pipeline_ejecuciones_estado_check
  check (
    estado in (
      'candidata',
      'aprobada_por_humano',
      'tema_cargado',
      'preflight_ok',
      'analizado',
      'verificado',
      'borrador',
      'redactado',
      'auditado',
      'pendiente_humano',
      'publicado',
      'sin_base',
      'fuente_no_localizada',
      'sin_hallazgos',
      'descartado_por_genero',
      'necesita_humano',
      'descartado'
    )
  );

-- 2. Extend source classification with fuente_declarativa (press releases / statements).
-- Publish trigger continues requiring clase = 'fuente_primaria' reviewed by a real human.
alter table public.pipeline_fuentes
  drop constraint if exists pipeline_fuentes_clase_check;
alter table public.pipeline_fuentes
  add constraint pipeline_fuentes_clase_check
  check (clase in ('fuente_primaria', 'fuente_declarativa', 'cobertura_analizada', 'contexto'));

alter table public.fuentes_informe
  drop constraint if exists fuentes_informe_clase_check;
alter table public.fuentes_informe
  add constraint fuentes_informe_clase_check
  check (clase in ('fuente_primaria', 'fuente_declarativa', 'cobertura_analizada', 'contexto'));

-- 3. Additive metadata columns for Radar scoring, evidence verification, right-of-reply draft, and SEO meta.
alter table public.pipeline_ejecuciones
  add column if not exists version_vista timestamptz,
  add column if not exists puntaje_radar jsonb,
  add column if not exists hipotesis_neutral text,
  add column if not exists riesgos text[] not null default '{}',
  add column if not exists lote_descartadas jsonb not null default '[]'::jsonb,
  add column if not exists derecho_a_replica text,
  add column if not exists meta_descripcion text;

alter table public.pipeline_ejecuciones
  drop constraint if exists pipeline_ejecuciones_puntaje_radar_check;
alter table public.pipeline_ejecuciones
  add constraint pipeline_ejecuciones_puntaje_radar_check
  check (puntaje_radar is null or jsonb_typeof(puntaje_radar) = 'object');

alter table public.pipeline_ejecuciones
  drop constraint if exists pipeline_ejecuciones_lote_descartadas_check;
alter table public.pipeline_ejecuciones
  add constraint pipeline_ejecuciones_lote_descartadas_check
  check (jsonb_typeof(lote_descartadas) = 'array');

alter table public.pipeline_libro
  add column if not exists acceso_verificado_en timestamptz;

-- 4. Operational queue/audit log for Tasks 1 (discarded log), 3, 4, 5, and 6 (never auto-publishes).
create table if not exists public.editorial_operaciones (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (
    tipo in ('radar_lote', 'salud_sitio', 'vigia_correcciones', 'equilibrio_semanal', 'resumen_semanal')
  ),
  estado text not null default 'pendiente_humano' check (
    estado in ('pendiente_humano', 'aprobado', 'descartado')
  ),
  titulo text not null check (length(trim(titulo)) between 3 and 240),
  resumen text not null default '',
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  creado_en timestamptz not null default now(),
  revisado_por text,
  revisado_en timestamptz
);

create index if not exists editorial_operaciones_tipo_fecha_idx
  on public.editorial_operaciones (tipo, creado_en desc);

alter table public.editorial_operaciones enable row level security;

drop policy if exists editorial_operaciones_admin_read on public.editorial_operaciones;
create policy editorial_operaciones_admin_read on public.editorial_operaciones
  for select to authenticated
  using (public.is_editorial_admin());

revoke all on public.editorial_operaciones from public, anon, authenticated;
grant select on public.editorial_operaciones to authenticated;
grant select, insert, update, delete on public.editorial_operaciones to service_role;

commit;

-- Reversión manual aditiva (en caso de necesitar revertir solo esta migración):
-- begin;
-- drop table if exists public.editorial_operaciones;
-- alter table public.pipeline_libro drop column if exists acceso_verificado_en;
-- alter table public.pipeline_ejecuciones
--   drop column if exists meta_descripcion,
--   drop column if exists derecho_a_replica,
--   drop column if exists lote_descartadas,
--   drop column if exists riesgos,
--   drop column if exists hipotesis_neutral,
--   drop column if exists puntaje_radar,
--   drop column if exists version_vista;
-- commit;
