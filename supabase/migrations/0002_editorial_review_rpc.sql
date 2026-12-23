-- Durable editorial review decision/audit RPC for Preview admin APIs.
-- Additive only; never publishes content or enables ingestion.
begin;

create or replace function public.decide_editorial_item(
  p_entity text,
  p_entity_id uuid,
  p_decision text,
  p_admin_email text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  target_table text;
  current_state text;
  next_state text;
  result jsonb;
  configured_admin text;
begin
  if p_entity not in ('titular', 'cambio_titular', 'grupo', 'informe', 'correccion') then
    raise exception 'invalid editorial entity';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'invalid editorial decision';
  end if;
  if p_admin_email is null or length(trim(p_admin_email)) > 320 then
    raise exception 'invalid administrator identity';
  end if;
  if p_note is not null and length(p_note) > 4000 then
    raise exception 'review note too long';
  end if;

  select lower(c.valor #>> '{}') into configured_admin
    from public.config as c where c.clave = 'admin_email';
  if configured_admin is null or lower(trim(p_admin_email)) <> configured_admin then
    raise exception 'administrator identity is not authorized';
  end if;

  target_table := case p_entity
    when 'titular' then 'titulares'
    when 'cambio_titular' then 'cambios_titular'
    when 'grupo' then 'grupos'
    when 'informe' then 'informes'
    when 'correccion' then 'correcciones'
  end;
  next_state := case p_decision when 'approve' then 'approved' else 'rejected' end;

  execute format('select estado from public.%I where id = $1 for update', target_table)
    into current_state using p_entity_id;
  if current_state is distinct from 'pending' then
    return null;
  end if;

  execute format('update public.%I set estado = $2 where id = $1', target_table)
    using p_entity_id, next_state;

  insert into public.revisiones (entidad, entidad_id, decision, admin_email, nota)
    values (p_entity, p_entity_id, p_decision, lower(trim(p_admin_email)), nullif(trim(p_note), ''));

  execute format('select to_jsonb(t) from public.%I as t where id = $1', target_table)
    into result using p_entity_id;
  return result;
end;
$$;

revoke all on function public.decide_editorial_item(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.decide_editorial_item(text, uuid, text, text, text) to service_role;

commit;
