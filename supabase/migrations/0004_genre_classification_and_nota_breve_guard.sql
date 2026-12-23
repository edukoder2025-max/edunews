-- Additive migration: genre classification (noticia_dura, reportaje, entrevista, opinion, gacetilla),
-- full-reading check (Regla 0), analyzed headline/actors metadata, and honest Nota breve guard.

alter table public.informes
  add column if not exists genero text check (genero in ('noticia_dura', 'reportaje', 'entrevista', 'opinion', 'gacetilla'));

alter table public.notas_editor
  add column if not exists genero text check (genero in ('noticia_dura', 'reportaje', 'entrevista', 'opinion', 'gacetilla')),
  add column if not exists lectura_completa boolean not null default true,
  add column if not exists titular_analizado text,
  add column if not exists actores_clave text[] not null default '{}';

-- Update hard publication guard:
-- - `informe` requires a reviewed external `fuente_primaria`.
-- - `nota_breve` requires a reviewed `fuente_primaria` OR a reviewed `cobertura_analizada`
--   so journalistic audits of interviews/columns do not misclassify media pieces as primary sources.
create or replace function public.exigir_requisitos_de_publicacion()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_formato text;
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

    v_formato := coalesce(new.formato, 'informe');

    if v_formato = 'nota_breve' then
      if not exists (
        select 1
          from public.fuentes_informe
         where informe_id = new.id
           and clase in ('fuente_primaria', 'cobertura_analizada')
           and revisada_por is not null
           and length(trim(revisada_por)) >= 2
      ) then
        raise exception 'No se puede publicar nota breve sin una fuente o cobertura revisada por una persona';
      end if;
    else
      if not exists (
        select 1
          from public.fuentes_informe
         where informe_id = new.id
           and clase = 'fuente_primaria'
           and revisada_por is not null
           and length(trim(revisada_por)) >= 2
      ) then
        raise exception 'No se puede publicar informe sin una fuente primaria revisada por una persona';
      end if;
    end if;
  end if;
  return new;
end;
$$;
