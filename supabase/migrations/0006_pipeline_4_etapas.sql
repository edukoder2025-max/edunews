-- Pipeline de 4 etapas para El Irónico (migración estrictamente aditiva y reversible).
-- IMPORTANTE: Verificar backup manual (pg_dump) en Supabase antes de aplicar en instancias gratuitas.
-- Reversión segura documentada al final del archivo sin borrar datos existentes.

begin;

-- Asegura columnas aditivas previas de 0005 por si esta migración se aplica de forma independiente.
alter table public.informes
  drop constraint if exists informes_estado_check;
alter table public.informes
  add constraint informes_estado_check
  check (estado in ('draft', 'pending', 'approved', 'rejected', 'published', 'despublicado'));

alter table public.informes
  add column if not exists genero_pieza text
    check (genero_pieza in ('noticia_dura', 'analisis', 'entretenimiento_celebridades', 'opinion', 'otro')),
  add column if not exists despublicado_en timestamptz,
  add column if not exists despublicado_motivo text;

-- 1. Ejecuciones del pipeline y máquina de estados.
create table if not exists public.pipeline_ejecuciones (
  id uuid primary key default gen_random_uuid(),
  slug_informe text unique check (slug_informe is null or slug_informe ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  estado text not null default 'tema_cargado' check (estado in (
    'tema_cargado',
    'preflight_ok',
    'analizado',
    'verificado',
    'redactado',
    'auditado',
    'pendiente_humano',
    'publicado',
    'sin_base',
    'sin_hallazgos',
    'descartado_por_genero',
    'necesita_humano',
    'descartado'
  )),
  etapa integer not null default 0 check (etapa between 0 and 5),
  ciclos integer not null default 0 check (ciclos between 0 and 10),
  url_pieza text not null check (url_pieza ~ '^https://'),
  url_canonica text not null check (url_canonica ~ '^https://'),
  url_hash text not null check (url_hash ~ '^[0-9a-f]{64}$'),
  medio text not null check (length(trim(medio)) between 2 and 120),
  medio_slug text not null check (medio_slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  publicado_segun_medio date not null,
  visto_por_sistema timestamptz not null default now(),
  observaciones_editor text[] not null default '{}',
  citas_editor jsonb not null default '[]'::jsonb check (jsonb_typeof(citas_editor) = 'array'),
  fuentes_editor jsonb not null default '[]'::jsonb check (jsonb_typeof(fuentes_editor) = 'array'),
  genero text check (genero is null or genero in ('noticia_dura', 'analisis', 'opinion', 'entretenimiento_celebridades', 'otro')),
  titular_pieza text,
  encuadre jsonb not null default '{}'::jsonb check (jsonb_typeof(encuadre) = 'object'),
  lectura_automatica boolean not null default false,
  robots_permitido boolean not null default true,
  tokens_por_clave jsonb not null default '{}'::jsonb check (jsonb_typeof(tokens_por_clave) = 'object'),
  errores jsonb not null default '[]'::jsonb check (jsonb_typeof(errores) = 'array'),
  motivo_cierre text,
  pausa_clave_rol text check (pausa_clave_rol is null or pausa_clave_rol in ('ANALISTA', 'VERIFICADOR', 'REDACTOR', 'AUDITOR')),
  pausa_motivo text,
  informe_id uuid references public.informes(id) on delete set null,
  aprobado_por text,
  aprobado_en timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create index if not exists pipeline_ejecuciones_estado_idx on public.pipeline_ejecuciones (estado, actualizado_en desc);
create index if not exists pipeline_ejecuciones_url_hash_idx on public.pipeline_ejecuciones (url_hash, actualizado_en desc);
create index if not exists pipeline_ejecuciones_medio_idx on public.pipeline_ejecuciones (medio_slug, creado_en desc);

-- 2. Afirmaciones extraídas por Etapa 1 (Analista).
create table if not exists public.pipeline_afirmaciones (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  afirmacion_id text not null check (length(trim(afirmacion_id)) between 1 and 20),
  texto text not null check (
    length(trim(texto)) between 3 and 400
    and cardinality(regexp_split_to_array(trim(texto), '\s+')) <= 30
  ),
  tipo text not null check (tipo in ('hecho', 'cifra', 'atribucion', 'inferencia')),
  cita_corta text check (
    cita_corta is null
    or cardinality(regexp_split_to_array(trim(cita_corta), '\s+')) <= 15
  ),
  verificable_con text not null,
  modelo text not null,
  prompt_version text not null,
  creado_en timestamptz not null default now(),
  unique (ejecucion_id, afirmacion_id)
);

-- 3. Libro de evidencias generado en Etapa 2 y validado por controles.ts.
create table if not exists public.pipeline_libro (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  afirmacion_id text not null,
  fuente_url text not null check (fuente_url ~ '^https://'),
  ubicacion text not null,
  cita_corta text check (
    cita_corta is null
    or cardinality(regexp_split_to_array(trim(cita_corta), '\s+')) <= 15
  ),
  dato text not null,
  estado text not null check (estado in ('documentado', 'atribuido', 'inferido', 'no_verificado', 'contradice')),
  nota text not null default '',
  validado_en_codigo boolean not null default false,
  motivo_invalidacion text,
  modelo text not null,
  prompt_version text not null,
  creado_en timestamptz not null default now()
);

-- 4. Hallazgos verificados (Etapa 2 + controles.ts).
create table if not exists public.pipeline_hallazgos (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  tipo text not null check (tipo in ('error_factual', 'omision_relevante', 'encuadre_discutible', 'consistente')),
  afirmacion_id text not null,
  dato_correcto text not null,
  fuente_url text not null check (fuente_url ~ '^https://'),
  gravedad text not null check (gravedad in ('alta', 'media', 'baja')),
  validado_en_codigo boolean not null default false,
  motivo_invalidacion text,
  modelo text not null,
  prompt_version text not null,
  creado_en timestamptz not null default now()
);

-- 5. Fuentes clasificadas con control de fecha triple y validación de dominio.
create table if not exists public.pipeline_fuentes (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  url text not null check (url ~ '^https://'),
  clase text not null check (clase in ('fuente_primaria', 'cobertura_analizada', 'contexto')),
  organismo text not null,
  fecha_documento date,
  publicado_segun_medio date,
  visto_por_sistema timestamptz not null default now(),
  publicado_verificado timestamptz,
  http_status integer,
  dominio_plausible boolean not null default false,
  revisada_por text,
  revisada_en timestamptz,
  creado_en timestamptz not null default now()
);

-- 6. Citas cortas y cifras verificadas por pipeline (preservando límites de documento anterior).
create table if not exists public.pipeline_cifras (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  valor text not null,
  unidad text not null,
  periodo text not null,
  base_comparativa text not null default '',
  fuente_url text not null check (fuente_url ~ '^https://'),
  validado_en_codigo boolean not null default false,
  motivo_invalidacion text,
  creado_en timestamptz not null default now()
);

-- 7. Borradores versionados producidos por Etapa 3 (Redactor).
create table if not exists public.pipeline_borradores (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  version integer not null check (version >= 1),
  formato text not null check (formato in ('informe', 'nota_breve')),
  titulo text not null check (length(trim(titulo)) between 1 and 90),
  bajada text not null,
  parrafos text[] not null check (cardinality(parrafos) between 4 and 7),
  modelo text not null,
  prompt_version text not null,
  creado_en timestamptz not null default now(),
  unique (ejecucion_id, version)
);

-- 8. Auditorías de Etapa 4 (Auditora: Pasada A fidelidad + Pasada B refutación).
create table if not exists public.pipeline_auditorias (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  borrador_id uuid references public.pipeline_borradores(id) on delete cascade,
  ciclo integer not null check (ciclo >= 1),
  veredicto text not null check (veredicto in ('aprobado', 'corregir', 'rechazar')),
  puntajes jsonb not null check (jsonb_typeof(puntajes) = 'object'),
  problemas jsonb not null default '[]'::jsonb check (jsonb_typeof(problemas) = 'array'),
  objeciones_fuertes text[] not null default '{}',
  instrucciones_correccion text[] not null default '{}',
  resumen_para_dueno text not null,
  modelo text not null,
  prompt_version text not null,
  creado_en timestamptz not null default now()
);

-- 9. Notas humanas acumuladas (Etapa 5: al rechazar reinicia ciclo desde Redactor).
create table if not exists public.pipeline_notas_humanas (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  autor text not null check (length(trim(autor)) >= 4),
  decision text not null check (decision in ('aprobar', 'rechazar', 'nota')),
  nota text not null check (length(trim(nota)) between 1 and 4000),
  creado_en timestamptz not null default now()
);

-- 10. Registro de auditoría de llamadas por rol/modelo (sin guardar texto ajeno).
create table if not exists public.pipeline_llamadas (
  id uuid primary key default gen_random_uuid(),
  ejecucion_id uuid not null references public.pipeline_ejecuciones(id) on delete cascade,
  rol text not null check (rol in ('ANALISTA', 'VERIFICADOR', 'REDACTOR', 'AUDITOR')),
  modelo text not null,
  prompt_version text not null,
  duracion_ms integer not null default 0 check (duracion_ms >= 0),
  resultado text not null,
  tokens_entrada integer not null default 0 check (tokens_entrada >= 0),
  tokens_salida integer not null default 0 check (tokens_salida >= 0),
  error_codigo text,
  creado_en timestamptz not null default now()
);

create index if not exists pipeline_llamadas_rol_fecha_idx on public.pipeline_llamadas (rol, creado_en desc);

-- Vínculo aditivo opcional desde informes publicados hacia ejecución del pipeline.
alter table public.informes
  add column if not exists ejecucion_pipeline_id uuid references public.pipeline_ejecuciones(id) on delete set null;

-- RLS estricto: solo el administrador autenticado lee; escrituras únicamente vía service_role.
alter table public.pipeline_ejecuciones enable row level security;
alter table public.pipeline_afirmaciones enable row level security;
alter table public.pipeline_libro enable row level security;
alter table public.pipeline_hallazgos enable row level security;
alter table public.pipeline_fuentes enable row level security;
alter table public.pipeline_cifras enable row level security;
alter table public.pipeline_borradores enable row level security;
alter table public.pipeline_auditorias enable row level security;
alter table public.pipeline_notas_humanas enable row level security;
alter table public.pipeline_llamadas enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'pipeline_ejecuciones',
    'pipeline_afirmaciones',
    'pipeline_libro',
    'pipeline_hallazgos',
    'pipeline_fuentes',
    'pipeline_cifras',
    'pipeline_borradores',
    'pipeline_auditorias',
    'pipeline_notas_humanas',
    'pipeline_llamadas'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_read', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.is_editorial_admin())',
      t || '_admin_read',
      t
    );
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end
$$;

-- Trigger reforzado de publicación: exige aprobación humana, libro de evidencias,
-- hallazgos validados y al menos una fuente primaria revisada cuando proviene del pipeline.
create or replace function public.exigir_requisitos_de_publicacion()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  if new.estado = 'published' then
    if new.aprobado_por is null or length(trim(new.aprobado_por)) < 4 or new.aprobado_en is null then
      raise exception 'No se puede publicar sin aprobación humana registrada';
    end if;

    if not public.es_nombre_revisor_humano(new.aprobado_por) then
      raise exception 'aprobado_por debe contener un nombre humano válido';
    end if;

    if not exists (
      select 1
        from public.fuentes_informe
       where informe_id = new.id
         and clase = 'fuente_primaria'
         and public.es_nombre_revisor_humano(revisada_por)
    ) then
      raise exception 'No se puede publicar sin al menos una fuente primaria revisada por una persona humana';
    end if;

    if new.ejecucion_pipeline_id is not null then
      if not exists (
        select 1 from public.pipeline_libro
         where ejecucion_id = new.ejecucion_pipeline_id
           and validado_en_codigo = true
      ) then
        raise exception 'No se puede publicar sin libro de evidencias validado en el pipeline';
      end if;

      if not exists (
        select 1 from public.pipeline_hallazgos
         where ejecucion_id = new.ejecucion_pipeline_id
           and validado_en_codigo = true
      ) then
        raise exception 'No se puede publicar sin hallazgos validados en el pipeline';
      end if;

      if not exists (
        select 1 from public.pipeline_auditorias
         where ejecucion_id = new.ejecucion_pipeline_id
           and veredicto = 'aprobado'
      ) then
        raise exception 'No se puede publicar sin auditoría aprobada por Etapa 4';
      end if;
    else
      if not exists (
        select 1 from public.notas_editor where informe_id = new.id
      ) then
        raise exception 'No se puede publicar sin notas del editor';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_requisitos_publicacion on public.informes;
create trigger trg_requisitos_publicacion
  before insert or update on public.informes
  for each row execute function public.exigir_requisitos_de_publicacion();

commit;

-- Script de reversión (manual, si se necesitara revertir sin tocar tablas históricas):
-- begin;
-- alter table public.informes drop column if exists ejecucion_pipeline_id;
-- drop table if exists public.pipeline_llamadas, public.pipeline_notas_humanas, public.pipeline_auditorias,
--   public.pipeline_borradores, public.pipeline_cifras, public.pipeline_fuentes, public.pipeline_hallazgos,
--   public.pipeline_libro, public.pipeline_afirmaciones, public.pipeline_ejecuciones;
-- commit;
