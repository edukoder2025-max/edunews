import { requireAdmin } from '../../../../../lib/admin-auth';
import {
  buildWeeklyNewsletterDraft,
  evaluateWeeklyBalance,
  runSiteHealthAudit,
  scanPublishedCorrections,
} from '../../../../../lib/editorial-operations';
import { esNombreRevisorHumano } from '../../../../../lib/editorial-schemas';
import { createAdminSupabaseClient } from '../../../../../lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 45;

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function POST(request: Request): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return json(401, { error: 'admin_authentication_required' });

  let body: {
    task?: unknown;
    id?: unknown;
    estado?: unknown;
    revisado_por?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const db = createAdminSupabaseClient();
  const task = typeof body.task === 'string' ? body.task : '';

  try {
    if (task === 'decide') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      const estado = body.estado === 'aprobado' || body.estado === 'descartado' ? body.estado : null;
      const revisor = typeof body.revisado_por === 'string' ? body.revisado_por.trim() : '';
      if (!id || !estado || !esNombreRevisorHumano(revisor)) {
        return json(422, { error: 'Se requiere id, decisión (aprobado/descartado) y nombre humano real.' });
      }
      const { data, error } = await db
        .from('editorial_operaciones')
        .update({ estado, revisado_por: revisor, revisado_en: new Date().toISOString() })
        .eq('id', id)
        .select('id,tipo,estado,titulo,resumen,payload,creado_en,revisado_por,revisado_en')
        .single();
      if (error || !data) return json(404, { error: 'Operación no encontrada.' });
      return json(200, { ok: true, operation: data });
    }

    if (task === 'site_health') {
      const report = await runSiteHealthAudit(db);
      const { data, error } = await db
        .from('editorial_operaciones')
        .insert({
          tipo: 'salud_sitio',
          estado: 'pendiente_humano',
          titulo: `Salud del sitio · Semáforo ${report.semaforo.toUpperCase()} (${report.checkedAt.slice(0, 10)})`,
          resumen:
            report.prioritizedFixes.slice(0, 3).join(' | ')
            || 'Todas las rutas verificadas respondieron HTTP 200 sin observaciones críticas.',
          payload: report,
        })
        .select('id,tipo,estado,titulo,resumen,payload,creado_en,revisado_por,revisado_en')
        .single();
      if (error) throw error;
      return json(200, { ok: true, operation: data, report });
    }

    if (task === 'vigia') {
      const res = await scanPublishedCorrections(db);
      const { data, error } = await db
        .from('editorial_operaciones')
        .insert({
          tipo: 'vigia_correcciones',
          estado: 'pendiente_humano',
          titulo: `Vigía de correcciones (${res.proposals.length} cambios detectados · ${res.checkedAt.slice(0, 10)})`,
          resumen:
            res.proposals.length > 0
              ? res.proposals.map((p) => p.slug).join(', ')
              : `Se revisaron ${res.checkedCount} informes publicados en 30 días sin cambios detectados.`,
          payload: res,
        })
        .select('id,tipo,estado,titulo,resumen,payload,creado_en,revisado_por,revisado_en')
        .single();
      if (error) throw error;
      return json(200, { ok: true, operation: data, result: res });
    }

    if (task === 'balance') {
      const report = await evaluateWeeklyBalance(db);
      const { data, error } = await db
        .from('editorial_operaciones')
        .insert({
          tipo: 'equilibrio_semanal',
          estado: 'pendiente_humano',
          titulo: `Equilibrio 4 semanas · ${report.proporcionConsistenteVsHallazgos.porcentajeConHallazgos}% con hallazgos (${report.generatedAt.slice(0, 10)})`,
          resumen: report.sugerenciaProximaSemana.slice(0, 2).join(' '),
          payload: report,
        })
        .select('id,tipo,estado,titulo,resumen,payload,creado_en,revisado_por,revisado_en')
        .single();
      if (error) throw error;
      return json(200, { ok: true, operation: data, report });
    }

    if (task === 'weekly_draft') {
      const draft = await buildWeeklyNewsletterDraft(db);
      const { data, error } = await db
        .from('editorial_operaciones')
        .insert({
          tipo: 'resumen_semanal',
          estado: 'pendiente_humano',
          titulo: `Resumen semanal pendiente (${draft.windowStart} a ${draft.windowEnd})`,
          resumen: `${draft.tresHallazgosConDatos.length} hallazgos · ${draft.opinionEditorial}`,
          payload: draft,
        })
        .select('id,tipo,estado,titulo,resumen,payload,creado_en,revisado_por,revisado_en')
        .single();
      if (error) throw error;
      return json(200, { ok: true, operation: data, draft });
    }

    return json(400, { error: 'unsupported_operation_task' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pipeline_operations_failed';
    return json(503, { error: 'pipeline_operations_failed', detail: msg });
  }
}
