-- Hard editorial guards (rules 3a-3g), criticas_informe table, despublicado state support,
-- and idempotent unpublish of revision-2f14b6f9-a3c7-4f57-b4b1-637622c2d11f.
-- Additive only: preserves all data and does not delete rows.

begin;

-- 1. Support 'despublicado' state on public.informes and 'unpublish' decision in public.revisiones.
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

alter table public.notas_editor
  add column if not exists genero_pieza text
    check (genero_pieza in ('noticia_dura', 'analisis', 'entretenimiento_celebridades', 'opinion', 'otro')),
  add column if not exists personas_verificadas jsonb not null default '[]'::jsonb;

alter table public.notas_editor
  drop constraint if exists personas_verificadas_array_check;
alter table public.notas_editor
  add constraint personas_verificadas_array_check
  check (jsonb_typeof(personas_verificadas) = 'array');

alter table public.revisiones
  drop constraint if exists revisiones_decision_check;
alter table public.revisiones
  add constraint revisiones_decision_check
  check (decision in ('approve', 'reject', 'changes_requested', 'unpublish'));

-- 2. Rule 3b: Additive table public.criticas_informe requiring the 3 mandatory fields.
create table if not exists public.criticas_informe (
  id uuid primary key default gen_random_uuid(),
  informe_id uuid not null references public.informes(id) on delete cascade,
  que_afirma_nota text not null check (length(trim(que_afirma_nota)) between 3 and 500),
  cita_texto text not null check (
    length(trim(cita_texto)) >= 3
    and cardinality(regexp_split_to_array(trim(cita_texto), '\s+')) <= 15
  ),
  cita_url text not null check (cita_url ~ '^https://'),
  dato_correcto text not null check (length(trim(dato_correcto)) between 3 and 500),
  fuente_donde_se_comprueba text not null check (length(trim(fuente_donde_se_comprueba)) between 3 and 500),
  es_error_factual_verificable boolean not null default false,
  creada_en timestamptz not null default now()
);

create index if not exists criticas_informe_informe_idx
  on public.criticas_informe (informe_id);

alter table public.criticas_informe enable row level security;

drop policy if exists criticas_informe_admin_read on public.criticas_informe;
create policy criticas_informe_admin_read on public.criticas_informe
  for select to authenticated
  using (public.is_editorial_admin());

drop policy if exists criticas_informe_published_read on public.criticas_informe;
create policy criticas_informe_published_read on public.criticas_informe
  for select to anon, authenticated
  using (exists (
    select 1 from public.informes i
    where i.id = criticas_informe.informe_id and i.estado = 'published'
  ));

revoke all on public.criticas_informe from public, anon, authenticated;
grant select on public.criticas_informe to anon, authenticated;
grant select, insert, update, delete on public.criticas_informe to service_role;

-- 3. Direct reversible unpublish of revision-2f14b6f9-a3c7-4f57-b4b1-637622c2d11f with audit record.
do $$
declare
  v_row record;
  v_admin text;
begin
  select id, estado
    into v_row
    from public.informes
   where slug = 'revision-2f14b6f9-a3c7-4f57-b4b1-637622c2d11f'
   limit 1;

  if found and v_row.estado <> 'despublicado' then
    select coalesce(
      nullif(trim((select c.valor #>> '{}' from public.config c where c.clave = 'admin_email')), ''),
      'admin@elironico.com'
    ) into v_admin;

    update public.informes
       set estado = 'despublicado',
           publicado_en = null,
           despublicado_en = now(),
           despublicado_motivo = 'Sin fuente primaria; crítica central incorrecta; género mal clasificado; posible error sobre una persona',
           actualizado_en = now()
     where id = v_row.id;

    insert into public.revisiones (entidad, entidad_id, decision, admin_email, nota)
    values (
      'informe',
      v_row.id,
      'unpublish',
      lower(v_admin),
      'Estado anterior: ' || v_row.estado || '. Motivo: Sin fuente primaria; crítica central incorrecta; género mal clasificado; posible error sobre una persona'
    );
  end if;
end
$$;

-- 4. Rule 3f: Human reviewer validation helper (rejects generic names such as "Redacción El Irónico").
create or replace function public.es_nombre_revisor_humano(p_nombre text)
returns boolean
language plpgsql
immutable
as $$
declare
  v_clean text;
  v_tokens text[];
  v_alpha_words int := 0;
  v_tok text;
begin
  if p_nombre is null then
    return false;
  end if;
  v_clean := trim(regexp_replace(p_nombre, '\s+', ' ', 'g'));
  if length(v_clean) < 4 or length(v_clean) > 120 then
    return false;
  end if;
  if v_clean ~ '[@0-9]' then
    return false;
  end if;
  if v_clean ~* '(redacci[oó]n|el ir[oó]nico|ir[oó]nico|equipo|staff|mesa|sistema|autom[aá]tic|bot|\bia\b|inteligencia artificial|an[oó]nim|sin firma|no especificado|\badmin\b|administrador|editorial)' then
    return false;
  end if;
  v_tokens := regexp_split_to_array(v_clean, '\s+');
  if cardinality(v_tokens) < 2 then
    return false;
  end if;
  foreach v_tok in array v_tokens loop
    if v_tok !~ '^[[:alpha:]''’-]+$' then
      return false;
    end if;
    if lower(v_tok) not in ('de', 'del', 'la', 'las', 'los', 'y', 'da', 'do', 'dos', 'das') and length(v_tok) >= 2 then
      v_alpha_words := v_alpha_words + 1;
    end if;
  end loop;
  return v_alpha_words >= 2;
end;
$$;

-- 5. Hard publish guard trigger (no format exceptions, criticas_informe, genero_pieza, human reviewer, <=40% 30-day cap).
create or replace function public.exigir_requisitos_de_publicacion()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_genero_pieza text;
  v_total_30d integer;
  v_medio_30d integer;
  v_medio_rec record;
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

    -- Rule 3a & 3f: Zero format exceptions; at least one primary source reviewed by a real human name.
    if not exists (
      select 1
        from public.fuentes_informe
       where informe_id = new.id
         and clase = 'fuente_primaria'
         and public.es_nombre_revisor_humano(revisada_por)
    ) then
      raise exception 'No se puede publicar sin al menos una fuente primaria revisada por una persona con nombre humano válido (sin excepciones por formato)';
    end if;

    -- Reject non-human reviewer labels on any reviewed source row.
    if exists (
      select 1
        from public.fuentes_informe
       where informe_id = new.id
         and revisada_por is not null
         and not public.es_nombre_revisor_humano(revisada_por)
    ) then
      raise exception 'El campo revisada_por debe contener un nombre humano válido ("Redacción El Irónico" no es válido)';
    end if;

    -- Rule 3b: At least one structured critique in criticas_informe with all 3 mandatory fields.
    if not exists (
      select 1
        from public.criticas_informe
       where informe_id = new.id
         and length(trim(que_afirma_nota)) >= 3
         and length(trim(cita_texto)) >= 3
         and cardinality(regexp_split_to_array(trim(cita_texto), '\s+')) <= 15
         and cita_url ~ '^https://'
         and length(trim(dato_correcto)) >= 3
         and length(trim(fuente_donde_se_comprueba)) >= 3
    ) then
      raise exception 'No se puede publicar sin al menos una crítica completa en criticas_informe (cita <=15 palabras + enlace, dato correcto y fuente de comprobación)';
    end if;

    -- Rule 3c: Require genero_pieza loaded by editor and factual error requirement for entretenimiento_celebridades.
    select coalesce(
      new.genero_pieza,
      (select ne.genero_pieza from public.notas_editor ne where ne.informe_id = new.id order by ne.creada_en desc limit 1)
    ) into v_genero_pieza;

    if v_genero_pieza is null or v_genero_pieza not in ('noticia_dura', 'analisis', 'entretenimiento_celebridades', 'opinion', 'otro') then
      raise exception 'No se puede publicar sin genero_pieza válido cargado por el editor';
    end if;

    if v_genero_pieza = 'entretenimiento_celebridades' then
      if not exists (
        select 1
          from public.criticas_informe
         where informe_id = new.id
           and es_error_factual_verificable = true
      ) then
        raise exception 'Las piezas de entretenimiento_celebridades solo se pueden publicar con un error factual verificable registrado en criticas_informe';
      end if;
    end if;

    -- Rule 3g: 30-day outlet coverage concentration limit (max 40%).
    select count(*)
      into v_total_30d
      from public.informes
     where estado = 'published'
       and id <> new.id
       and coalesce(publicado_en, creado_en) >= now() - interval '30 days';

    for v_medio_rec in
      select distinct lower(trim(f.organismo_o_medio)) as medio_norm, max(trim(f.organismo_o_medio)) as medio_nombre
        from public.fuentes_informe f
       where f.informe_id = new.id
         and f.clase = 'cobertura_analizada'
       group by lower(trim(f.organismo_o_medio))
    loop
      select count(distinct i.id)
        into v_medio_30d
        from public.informes i
        join public.fuentes_informe f on f.informe_id = i.id
       where i.estado = 'published'
         and i.id <> new.id
         and coalesce(i.publicado_en, i.creado_en) >= now() - interval '30 days'
         and f.clase = 'cobertura_analizada'
         and lower(trim(f.organismo_o_medio)) = v_medio_rec.medio_norm;

      if (v_medio_30d >= 1 or v_total_30d >= 2)
         and ((v_medio_30d + 1)::numeric / (v_total_30d + 1)::numeric) > 0.40 then
        raise exception 'Concentración de cobertura superior al 40%% en los últimos 30 días para el medio %', v_medio_rec.medio_nombre;
      end if;
    end loop;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_requisitos_publicacion on public.informes;
create trigger trg_requisitos_publicacion
  before insert or update on public.informes
  for each row execute function public.exigir_requisitos_de_publicacion();

commit;
