import {
  computeOutletDistribution,
  evaluatePublicationConcentration,
  type PublishedOutletWindowRecord,
} from './editorial-concentration';
import {
  CriticaInformeSchema,
  esNombreRevisorHumano,
  GeneroPiezaSchema,
  PersonaVerificadaSchema,
  type CriticaInforme,
  type FuenteNota,
  type GeneroPieza,
  type PersonaVerificada,
} from './editorial-schemas';
import { validarBorrador, type Formato, type Genero } from './editorial-validator';

export type DryRunRecommendation = 'mantener' | 'despublicar' | 'verificar';

export interface DryRunInformeInput {
  id: string;
  slug: string;
  titulo: string;
  formato?: Formato | string | null;
  genero?: Genero | string | null;
  genero_pieza?: GeneroPieza | string | null;
  bajada?: string | null;
  parrafos?: string[];
  tabla_contraste?: Array<{ dimension: string; lo_que_dice_el_medio?: string; medio?: string; evidencia: string }>;
  fuentes: Array<Partial<FuenteNota>>;
  criticas?: Array<Partial<CriticaInforme>>;
  citas?: Array<{ texto: string; url: string }>;
  personas_verificadas?: Array<Partial<PersonaVerificada>>;
  publicado_en: string | null;
  estado?: string;
}

export interface DryRunAuditRow {
  slug: string;
  titulo: string;
  reglasIncumplidas: string[];
  recomendacion: DryRunRecommendation;
  motivos: string[];
}

export const READ_ONLY_PUBLISHED_AUDIT_SQL = `-- Inspección estrictamente de solo lectura para evaluar informes publicados contra reglas 3a–3g
with rec as (
  select i.id, i.slug, i.titulo, i.formato, i.genero, i.genero_pieza, i.bajada, i.publicado_en, i.aprobado_por, i.analisis
  from public.informes i
  where i.estado = 'published'
)
select
  r.slug,
  r.titulo,
  r.formato,
  r.genero_pieza,
  r.publicado_en,
  coalesce((
    select json_agg(json_build_object('clase', f.clase, 'medio', f.organismo_o_medio, 'revisada_por', f.revisada_por))
    from public.fuentes_informe f where f.informe_id = r.id
  ), '[]'::json) as fuentes,
  coalesce((
    select json_agg(json_build_object('que_afirma_nota', c.que_afirma_nota, 'cita_texto', c.cita_texto, 'cita_url', c.cita_url, 'dato_correcto', c.dato_correcto, 'fuente_donde_se_comprueba', c.fuente_donde_se_comprueba, 'es_error_factual_verificable', c.es_error_factual_verificable))
    from public.criticas_informe c where c.informe_id = r.id
  ), '[]'::json) as criticas
from rec r
order by r.publicado_en desc nulls last;`;

/** Evaluates published reports (without applying any writes) against hard rules 3a-3g. */
export function evaluatePublishedInformesDryRun(
  reports: readonly DryRunInformeInput[],
  options?: { now?: Date },
): DryRunAuditRow[] {
  const now = options?.now ?? new Date();
  const windowRecords: PublishedOutletWindowRecord[] = reports.map((r) => ({
    id: r.id,
    publishedAt: r.publicado_en,
    outlets: (r.fuentes ?? [])
      .filter((f) => f.clase === 'cobertura_analizada' && typeof f.organismo_o_medio === 'string')
      .map((f) => String(f.organismo_o_medio)),
  }));
  const distribution = computeOutletDistribution(windowRecords, { now });
  const exceedingOutlets = new Set(distribution.outlets.filter((o) => o.exceedsCap).map((o) => o.clave));

  return reports.map((report) => {
    const reglasIncumplidas: string[] = [];
    const motivos: string[] = [];
    const fuentes = report.fuentes ?? [];

    // 3a & 3f: Primary source + valid human reviewer
    const hasPrimaria = fuentes.some((f) => f.clase === 'fuente_primaria' && Boolean(f.url));
    const hasPrimariaHumana = fuentes.some(
      (f) => f.clase === 'fuente_primaria' && esNombreRevisorHumano(f.revisada_por ?? null),
    );
    const hasInvalidRevisor = fuentes.some(
      (f) => f.revisada_por !== null && f.revisada_por !== undefined && !esNombreRevisorHumano(f.revisada_por),
    );

    if (!hasPrimaria) {
      reglasIncumplidas.push('3a');
      motivos.push('Sin fuente primaria externa registrada');
    } else if (!hasPrimariaHumana) {
      reglasIncumplidas.push('3a/3f');
      motivos.push('Fuente primaria sin revisada_por humano válido');
    }
    if (hasInvalidRevisor && !reglasIncumplidas.includes('3f') && !reglasIncumplidas.includes('3a/3f')) {
      reglasIncumplidas.push('3f');
      motivos.push('revisada_por no contiene un nombre humano válido ("Redacción El Irónico" no cuenta)');
    }

    // 3b: criticas_informe with 3 required fields
    const rawCriticas = report.criticas ?? [];
    const validCriticas = rawCriticas.filter((c) => CriticaInformeSchema.safeParse(c).success);
    if (validCriticas.length === 0) {
      reglasIncumplidas.push('3b');
      motivos.push('Sin registro válido en criticas_informe (cita <=15 pal. + enlace, dato correcto y fuente donde se comprueba)');
    }

    // 3c: genero_pieza + entretenimento_celebridades factual error
    const gpCheck = GeneroPiezaSchema.safeParse(report.genero_pieza);
    if (!gpCheck.success) {
      reglasIncumplidas.push('3c');
      motivos.push('Falta genero_pieza cargado por el editor');
    } else if (
      gpCheck.data === 'entretenimiento_celebridades'
      && !validCriticas.some((c) => c.es_error_factual_verificable === true)
    ) {
      reglasIncumplidas.push('3c');
      motivos.push('Pieza de entretenimiento/celebridades sin error factual verificable confirmado en criticas_informe');
    }

    // 3d & 3e: Evaluative filler without evidence + unverified non-central person
    if (Array.isArray(report.parrafos) && report.parrafos.length > 0 && (report.formato === 'informe' || report.formato === 'nota_breve')) {
      const personas = (report.personas_verificadas ?? [])
        .map((p) => PersonaVerificadaSchema.safeParse(p))
        .filter((res) => res.success)
        .map((res) => res.data);
      const val = validarBorrador(
        {
          formato: report.formato,
          genero: report.genero as Genero | undefined,
          titulo: report.titulo,
          bajada: report.bajada ?? '',
          parrafos: report.parrafos,
          tabla_contraste: report.tabla_contraste,
        },
        {
          mediosAnalizados: fuentes
            .filter((f) => f.clase === 'cobertura_analizada' && f.organismo_o_medio)
            .map((f) => String(f.organismo_o_medio)),
          citas: [
            ...(report.citas ?? []),
            ...validCriticas.map((c) => ({ texto: String(c.cita_texto), url: String(c.cita_url) })),
          ],
          evidenciasRespaldadas: [
            ...fuentes.map((f) => `${f.organismo_o_medio ?? ''} ${f.titulo_corto ?? ''} ${f.url ?? ''}`),
            ...validCriticas.map((c) => `${c.fuente_donde_se_comprueba} ${c.cita_url}`),
          ],
          personasVerificadas: personas,
          textoNotas: [
            report.titulo,
            report.bajada ?? '',
            ...fuentes.map((f) => `${f.fecha_documento ?? ''} ${f.organismo_o_medio ?? ''} ${f.titulo_corto ?? ''}`),
            ...validCriticas.map((c) => `${c.que_afirma_nota} ${c.dato_correcto} ${c.fuente_donde_se_comprueba}`),
            ...personas.map((p) => `${p.nombre} ${p.rol} ${p.fuente}`),
          ].join(' '),
        },
      );
      if (val.errores.some((e) => e.includes('relleno evaluativo'))) {
        reglasIncumplidas.push('3d');
        motivos.push('Contiene frases de relleno evaluativo sin evidencia asociada');
      }
      if (val.errores.some((e) => e.includes('Persona nombrada sin verificación'))) {
        reglasIncumplidas.push('3e');
        motivos.push('Nombra personas no verificadas en personas_verificadas');
      }
    }

    // 3g: 30-day outlet concentration (>40%)
    const coverageOutlets = fuentes
      .filter((f) => f.clase === 'cobertura_analizada' && typeof f.organismo_o_medio === 'string')
      .map((f) => String(f.organismo_o_medio));
    const conc = evaluatePublicationConcentration(windowRecords, coverageOutlets, {
      now,
      excludeId: report.id,
    });
    if (
      exceedingOutlets.size > 0
      && (!conc.allowed || coverageOutlets.some((m) => exceedingOutlets.has(m.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim())))
    ) {
      reglasIncumplidas.push('3g');
      motivos.push('Concentración superior al 40 % del mismo medio en los últimos 30 días');
    }

    // Specific instruction for Perfil Clint Eastwood obituary accusation requiring factual confirmation:
    const isEastwoodObituary = /obituario de perfil sobre clint eastwood/i.test(report.titulo);
    let recomendacion: DryRunRecommendation = 'mantener';
    if (isEastwoodObituary) {
      recomendacion = 'verificar';
      if (!motivos.some((m) => /conteo de premios/i.test(m))) {
        motivos.unshift('Confirmar acusación de error de conteo de premios contra la nota original');
      }
    } else if (!hasPrimaria || reglasIncumplidas.includes('3e') || (gpCheck.success && gpCheck.data === 'entretenimiento_celebridades' && reglasIncumplidas.includes('3c'))) {
      recomendacion = 'despublicar';
    } else if (reglasIncumplidas.length > 0) {
      recomendacion = 'verificar';
    }

    return {
      slug: report.slug,
      titulo: report.titulo,
      reglasIncumplidas,
      recomendacion,
      motivos,
    };
  });
}
