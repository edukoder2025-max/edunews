'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { OutletConcentrationSummary } from '../lib/editorial-concentration';

type PipelineRol = 'ANALISTA' | 'VERIFICADOR' | 'REDACTOR' | 'AUDITOR';

interface CuratedOutlet {
  name: string;
  slug: string;
  country: string;
  url: string;
  host: string;
}

interface QuotaStatus {
  rol: PipelineRol;
  envVar: string;
  configured: boolean;
  model: string;
  dailyLimit: number;
  usedToday: number;
  ratio: number;
  exhausted: boolean;
  warning: string | null;
}

interface LibroEntry {
  afirmacion_id: string;
  evidencia: {
    fuente_url: string;
    ubicacion: string;
    cita_corta: string | null;
    dato: string;
  };
  estado: 'documentado' | 'atribuido' | 'inferido' | 'no_verificado' | 'contradice';
  nota: string;
  validado_en_codigo: boolean;
  motivo_invalidacion: string | null;
}

interface HallazgoEntry {
  tipo: string;
  afirmacion_id: string;
  dato_correcto: string;
  fuente_url: string;
  gravedad: 'alta' | 'media' | 'baja';
  validado_en_codigo: boolean;
  motivo_invalidacion: string | null;
}

interface FuenteEntry {
  url: string;
  clase: 'fuente_primaria' | 'cobertura_analizada' | 'contexto';
  organismo: string;
  fecha_documento: string;
  http_status: number | null;
  dominio_plausible: boolean;
  visto_por_sistema: string;
  publicado_segun_medio: string;
  publicado_verificado: string | null;
}

interface BorradorRecord {
  id: string;
  version: number;
  formato: 'informe' | 'nota_breve';
  titulo: string;
  bajada: string;
  parrafos: string[];
  modelo: string;
  prompt_version: string;
  creado_en: string;
}

interface AuditoriaRecord {
  id: string;
  ciclo: number;
  veredicto: 'aprobado' | 'corregir' | 'rechazar';
  puntajes: {
    fidelidad: number;
    neutralidad: number;
    cautela: number;
    aporte: number;
    fuentes: number;
    claridad: number;
  };
  problemas: Array<{ fragmento: string; motivo: string }>;
  objeciones_fuertes: string[];
  instrucciones_correccion: string[];
  resumen_para_dueno: string;
  modelo: string;
  creado_en: string;
}

interface NotaHumanaRecord {
  id: string;
  autor: string;
  decision: 'aprobar' | 'rechazar';
  nota: string;
  creado_en: string;
}

interface ExecutionSnapshot {
  execution: {
    id: string;
    slug_informe: string | null;
    estado: string;
    etapa: number;
    ciclos: number;
    url_pieza: string;
    url_canonica: string;
    medio: string;
    publicado_segun_medio: string;
    visto_por_sistema: string;
    genero: string | null;
    titular_pieza: string | null;
    lectura_automatica: boolean;
    motivo_cierre: string | null;
    pausa_clave_rol: PipelineRol | null;
    pausa_motivo: string | null;
    errores: string[];
    aprobado_por: string | null;
    aprobado_en: string | null;
    creado_en: string;
    actualizado_en: string;
  };
  afirmaciones: Array<{ id: string; texto: string; tipo: string; cita_corta: string | null }>;
  controles: {
    libro: LibroEntry[];
    hallazgos: HallazgoEntry[];
    fuentes: FuenteEntry[];
    cifras: Array<{ valor: string; unidad: string; periodo: string; base_comparativa: string; fuente_url: string; validado_en_codigo: boolean }>;
    sinHallazgos: boolean;
    motivoSinHallazgos: string | null;
    erroresControl: string[];
  } | null;
  borradores: BorradorRecord[];
  auditorias: AuditoriaRecord[];
  notas_humanas: NotaHumanaRecord[];
}

interface PipelineDashboardPayload {
  schemaReady: boolean;
  migrationPending?: string;
  executions: ExecutionSnapshot[];
  concentration: OutletConcentrationSummary | null;
  quotas: QuotaStatus[];
  curatedOutlets: CuratedOutlet[];
  lecturaAutomatica: boolean;
  lecturaAutomaticaNotice: string;
  jobsEnabled: boolean;
}

const ARCHIVED_STATES = new Set(['sin_base', 'sin_hallazgos', 'descartado_por_genero', 'descartado']);

const STATE_LABELS: Record<string, string> = {
  tema_cargado: 'Tema cargado',
  preflight_ok: 'Preflight OK',
  analizado: 'Analizado (Etapa 1)',
  verificado: 'Verificado (Etapa 2)',
  redactado: 'Redactado (Etapa 3)',
  auditado: 'Auditado (Etapa 4)',
  pendiente_humano: 'Pendiente humano',
  necesita_humano: 'Requiere intervención humana',
  publicado: 'Publicado',
  sin_base: 'Archivado · Sin base primaria',
  sin_hallazgos: 'Archivado · Sin hallazgos',
  descartado_por_genero: 'Archivado · Descartado por género',
  descartado: 'Archivado · Descartado',
};

export function AdminPipelineWorkspace({ onPublished }: { onPublished?: () => Promise<void> | void }) {
  const [data, setData] = useState<PipelineDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState<'revision' | 'archivados' | 'publicados'>('revision');

  // Etapa 0 form state
  const [urlPieza, setUrlPieza] = useState('');
  const [medio, setMedio] = useState('LA NACION');
  const [publicadoSegunMedio, setPublicadoSegunMedio] = useState('');
  const [titularOrientativo, setTitularOrientativo] = useState('');
  const [observacionesRaw, setObservacionesRaw] = useState('');
  const [citaTexto, setCitaTexto] = useState('');
  const [citaUrl, setCitaUrl] = useState('');
  const [fuenteUrl, setFuenteUrl] = useState('');
  const [fuenteOrganismo, setFuenteOrganismo] = useState('');
  const [fuenteFecha, setFuenteFecha] = useState('');
  const [fuenteRevisor, setFuenteRevisor] = useState('');

  // Per-card Stage 5 inputs
  const [approverById, setApproverById] = useState<Record<string, string>>({});
  const [approveNoteById, setApproveNoteById] = useState<Record<string, string>>({});
  const [rejectNoteById, setRejectNoteById] = useState<Record<string, string>>({});

  const loadPipeline = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/pipeline', { cache: 'no-store' });
      const payload = (await res.json()) as PipelineDashboardPayload & { error?: string };
      if (!res.ok) {
        setErrorMsg(payload.error || 'No se pudo cargar el pipeline de 4 etapas.');
        return;
      }
      setData(payload);
      if (payload.curatedOutlets.length > 0) {
        setMedio((prev) =>
          payload.curatedOutlets.some((o) => o.name === prev) ? prev : payload.curatedOutlets[0]!.name,
        );
      }
    } catch {
      setErrorMsg('No se pudo conectar con /api/admin/pipeline.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPipeline();
  }, [loadPipeline]);

  async function runRemainingSteps(
    ejecucionId: string,
    initialState: string,
    initialPaused: boolean,
  ): Promise<{
    estado: string;
    motivoCierre: string | null;
    paused: boolean;
    error?: string;
    quotaNotes: string[];
  }> {
    const continuableStates = new Set(['analizado', 'verificado', 'redactado', 'auditado']);
    let currentState = initialState;
    let paused = initialPaused;
    let motivoCierre: string | null = null;
    let lastError: string | undefined;
    const quotaNotes: string[] = [];

    for (let guard = 0; guard < 5 && continuableStates.has(currentState) && !paused; guard += 1) {
      const stageHint =
        currentState === 'analizado'
          ? 'Etapa 1/4 (Analista) OK · ejecutando Etapa 2/4 (Verificador + controles)…'
          : currentState === 'verificado'
            ? 'Etapa 2/4 (Verificador) OK · ejecutando Redactor y Auditora (ciclo 1/3)…'
            : currentState === 'auditado'
              ? 'Auditora pidió ajuste · reintentando Redactor y Auditora…'
              : 'Completando auditoría (Etapa 4/4)…';
      setStatusMsg(stageHint);

      const stepRes = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/step`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      });
      const stepBody = (await stepRes.json()) as {
        ok?: boolean;
        error?: string;
        detail?: string;
        outcome?: {
          paused?: boolean;
          execution?: { estado?: string; motivo_cierre?: string | null; pausa_motivo?: string | null };
          quotaWarnings?: Array<{ message: string }>;
          error?: string;
        };
      };

      for (const qw of stepBody.outcome?.quotaWarnings ?? []) {
        quotaNotes.push(qw.message);
      }

      if (!stepRes.ok) {
        return {
          estado: currentState,
          motivoCierre,
          paused: true,
          error: stepBody.detail || stepBody.error || 'Error al avanzar etapa.',
          quotaNotes,
        };
      }

      currentState = stepBody.outcome?.execution?.estado ?? currentState;
      motivoCierre = stepBody.outcome?.execution?.motivo_cierre ?? null;
      paused = Boolean(stepBody.outcome?.paused);
      lastError = stepBody.outcome?.error || stepBody.outcome?.execution?.pausa_motivo || undefined;
    }

    return { estado: currentState, motivoCierre, paused, error: lastError, quotaNotes };
  }

  async function handleRunPipeline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Ejecutando Etapa 0–1 (Preflight y Analista)…');

    try {
      const observaciones = observacionesRaw
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length >= 5);

      const cleanUrl = (raw: string) => {
        const trimmed = raw.trim();
        if (!trimmed) return '';
        try {
          const u = new URL(trimmed);
          for (const k of [...u.searchParams.keys()]) {
            if (k.toLowerCase().startsWith('utm_') || k.toLowerCase() === 'amp') u.searchParams.delete(k);
          }
          return u.toString();
        } catch {
          return trimmed;
        }
      };

      const cleanedPieceUrl = cleanUrl(urlPieza);
      const cleanedCitaUrl = cleanUrl(citaUrl) || cleanedPieceUrl;
      const cleanedFuenteUrl = cleanUrl(fuenteUrl);
      const derivedOrganism = (() => {
        if (fuenteOrganismo.trim().length >= 2) return fuenteOrganismo.trim();
        if (!cleanedFuenteUrl) return '';
        try {
          return new URL(cleanedFuenteUrl).hostname.replace(/^www\./, '');
        } catch {
          return 'Organismo oficial';
        }
      })();

      const citas_cortas =
        citaTexto.trim() && cleanedCitaUrl
          ? [{ texto: citaTexto.trim(), url: cleanedCitaUrl }]
          : [];

      const fuentes_editor =
        cleanedFuenteUrl
          ? [
              {
                url: cleanedFuenteUrl,
                clase: 'fuente_primaria' as const,
                organismo: derivedOrganism,
                ...(fuenteFecha.trim() ? { fecha_documento: fuenteFecha.trim() } : {}),
                ...(fuenteRevisor.trim() ? { revisada_por: fuenteRevisor.trim() } : {}),
              },
            ]
          : [];

      const res = await fetch('/api/admin/pipeline/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          stepByStep: true,
          url: cleanedPieceUrl,
          medio,
          publicado_segun_medio: publicadoSegunMedio,
          ...(titularOrientativo.trim() ? { titular_orientativo: titularOrientativo.trim() } : {}),
          observaciones,
          citas_cortas,
          fuentes_editor,
        }),
      });

      const body = (await res.json()) as {
        ok?: boolean;
        error?: string;
        detail?: string;
        outcome?: {
          paused?: boolean;
          execution?: { id?: string; estado?: string; motivo_cierre?: string | null; pausa_motivo?: string | null };
          preflight?: { errors?: string[] };
          warnings?: string[];
          quotaWarnings?: Array<{ message: string }>;
          error?: string;
        };
      };

      if (!res.ok) {
        const blocked = body.outcome?.preflight?.errors?.join(' · ');
        setErrorMsg(blocked || body.outcome?.error || body.detail || body.error || 'No se pudo iniciar el pipeline.');
        setStatusMsg('');
        await loadPipeline();
        return;
      }

      const execId = body.outcome?.execution?.id;
      let finalState = body.outcome?.execution?.estado ?? 'procesado';
      let closure = body.outcome?.execution?.motivo_cierre ?? null;
      let stepError = body.outcome?.error || body.outcome?.execution?.pausa_motivo || undefined;
      const quotaNotes = (body.outcome?.quotaWarnings ?? []).map((w) => w.message);

      if (execId && !body.outcome?.paused) {
        const stepped = await runRemainingSteps(execId, finalState, Boolean(body.outcome?.paused));
        finalState = stepped.estado;
        closure = stepped.motivoCierre ?? closure;
        if (stepped.error) stepError = stepped.error;
        quotaNotes.push(...stepped.quotaNotes);
      }

      if (stepError) {
        setErrorMsg(stepError);
      }
      setStatusMsg(
        `Estado actual: ${STATE_LABELS[finalState] ?? finalState}`
        + (closure ? ` (${closure})` : '')
        + (quotaNotes.length > 0 ? ` · ${quotaNotes.join(' | ')}` : ''),
      );
      if (ARCHIVED_STATES.has(finalState)) setActiveTab('archivados');
      else setActiveTab('revision');

      setUrlPieza('');
      setTitularOrientativo('');
      setObservacionesRaw('');
      setCitaTexto('');
      setCitaUrl('');
      await loadPipeline();
    } catch {
      setErrorMsg('No se pudo completar la petición en el servidor (corte de red o timeout). Revisá "Por decidir": podés reanudar desde la última etapa guardada.');
      setStatusMsg('');
      await loadPipeline();
    } finally {
      setBusy(false);
    }
  }

  async function handleResumeExecution(ejecucionId: string, currentState: string) {
    setBusy(true);
    setErrorMsg('');
    try {
      const stepped = await runRemainingSteps(ejecucionId, currentState, false);
      if (stepped.error) setErrorMsg(stepped.error);
      setStatusMsg(
        `Reanudación finalizada en estado: ${STATE_LABELS[stepped.estado] ?? stepped.estado}`
        + (stepped.motivoCierre ? ` (${stepped.motivoCierre})` : ''),
      );
      if (ARCHIVED_STATES.has(stepped.estado)) setActiveTab('archivados');
      await loadPipeline();
    } catch {
      setErrorMsg('Error al reanudar la etapa. Reintentá en unos segundos.');
      setStatusMsg('');
      await loadPipeline();
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove(ejecucionId: string) {
    const aprobadorNombre = (approverById[ejecucionId] ?? '').trim();
    if (!aprobadorNombre) {
      setErrorMsg('Indicá tu nombre y apellido humano antes de aprobar (no se admite "Redacción El Irónico").');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Registrando aprobación humana y publicando con revalidación…');
    try {
      const res = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          aprobadorNombre,
          nota: approveNoteById[ejecucionId] || undefined,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string; detail?: string; publishedUrl?: string };
      if (!res.ok) {
        setErrorMsg(body.detail || body.error || 'No se pudo aprobar y publicar el informe.');
        setStatusMsg('');
        return;
      }
      setStatusMsg(`Publicado en ${body.publishedUrl ?? '/informes'} y revalidado en vivo.`);
      setActiveTab('publicados');
      await loadPipeline();
      await onPublished?.();
    } catch {
      setErrorMsg('Error de red al aprobar el informe.');
      setStatusMsg('');
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(ejecucionId: string) {
    const nota = (rejectNoteById[ejecucionId] ?? '').trim();
    if (nota.length < 5) {
      setErrorMsg('Escribí una nota concreta (mín. 5 caracteres) antes de rechazar y reiniciar el Redactor.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Acumulando nota humana y reiniciando el ciclo desde el Redactor…');
    try {
      const res = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/reject`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          nota,
          autor: (approverById[ejecucionId] ?? '').trim() || undefined,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string; detail?: string; outcome?: { execution?: { estado?: string } } };
      if (!res.ok) {
        setErrorMsg(body.detail || body.error || 'No se pudo reiniciar el borrador con nota humana.');
        setStatusMsg('');
        return;
      }
      setRejectNoteById((prev) => ({ ...prev, [ejecucionId]: '' }));
      setStatusMsg(`Nuevo borrador generado (${body.outcome?.execution?.estado ?? 'revisado'}) con tus notas acumuladas.`);
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al rechazar y reiniciar el borrador.');
      setStatusMsg('');
    } finally {
      setBusy(false);
    }
  }

  const executions = data?.executions ?? [];
  const revisionItems = executions.filter(
    (s) => !ARCHIVED_STATES.has(s.execution.estado) && s.execution.estado !== 'publicado',
  );
  const archivedItems = executions.filter((s) => ARCHIVED_STATES.has(s.execution.estado));
  const publishedItems = executions.filter((s) => s.execution.estado === 'publicado');

  return (
    <section className="pipeline-shell" aria-label="Pipeline editorial de 4 etapas">
      <div className="panel pipeline-banner">
        <div className="pipeline-banner-top">
          <div>
            <p className="eyebrow">Generador nuevo · 4 etapas aisladas</p>
            <h2>Pipeline de auditoría periodística</h2>
          </div>
          <div className="pipeline-flags">
            <span className="admin-pill">{data?.jobsEnabled ? 'JOBS_ENABLED=true' : 'JOBS_ENABLED=false · manual'}</span>
            <span className="admin-pill formato">
              {data?.lecturaAutomatica ? 'LECTURA_AUTOMATICA=true' : 'LECTURA_AUTOMATICA=false'}
            </span>
          </div>
        </div>
        <p className="source-meta">
          {data?.lecturaAutomaticaNotice
            ?? 'LECTURA_AUTOMATICA está apagada (false): el Analista trabaja solo con lo cargado por el editor.'}
        </p>
        {data && !data.schemaReady && (
          <div className="validator-panel error" role="alert">
            <strong>Falta aplicar migraciones en Supabase ({data.migrationPending}):</strong>
            <p>
              Hacé un respaldo previo (<code>pg_dump</code>, ya que el plan Free no genera backups automáticos) antes de aplicar en orden <code>0005_strict_publish_guards_and_criticas.sql</code> y <code>0006_pipeline_4_etapas.sql</code>.
            </p>
          </div>
        )}
      </div>

      {data && (
        <section className="panel pipeline-quotas" aria-label="Cuotas diarias por rol e aislamiento de claves">
          <h3>Claves y cuotas por rol (1 clave exclusiva por rol)</h3>
          <div className="pipeline-quota-grid">
            {data.quotas.map((q) => (
              <article
                key={q.rol}
                className={`pipeline-quota-card${q.exhausted ? ' exhausted' : q.warning ? ' warning' : ''}`}
              >
                <div className="pipeline-quota-head">
                  <strong>{q.rol}</strong>
                  <span>{q.usedToday}/{q.dailyLimit}</span>
                </div>
                <small>{q.model}</small>
                <small className="source-meta">
                  {q.envVar}: {q.configured ? 'configurada' : 'faltante'}
                </small>
                {q.warning && <p className="pipeline-quota-alert">{q.warning}</p>}
              </article>
            ))}
          </div>
        </section>
      )}

      {statusMsg && <p className="admin-status" role="status">{statusMsg}</p>}
      {errorMsg && <p className="admin-error" role="alert">{errorMsg}</p>}

      <form className="panel pipeline-form" onSubmit={handleRunPipeline}>
        <h3>Etapa 0 — Cargar pieza a auditar</h3>
        <p className="source-meta">
          Nunca guardamos cuerpos ni imágenes de notas ajenas. Toda cita debe tener hasta 15 palabras y enlace.
        </p>

        <div className="pipeline-form-grid">
          <div className="pipeline-field">
            <label htmlFor="pipeline-url">URL de la pieza (HTTPS) *</label>
            <input
              id="pipeline-url"
              type="url"
              required
              placeholder="https://www.lanacion.com.ar/..."
              value={urlPieza}
              onChange={(e) => setUrlPieza(e.target.value)}
            />
          </div>

          <div className="pipeline-field">
            <label htmlFor="pipeline-medio">Medio curado *</label>
            <select id="pipeline-medio" value={medio} onChange={(e) => setMedio(e.target.value)}>
              {(data?.curatedOutlets ?? [{ name: 'LA NACION', slug: 'la-nacion', country: 'AR', url: '', host: '' }]).map((o) => (
                <option key={o.slug} value={o.name}>
                  {o.name} ({o.country})
                </option>
              ))}
            </select>
          </div>

          <div className="pipeline-field">
            <label htmlFor="pipeline-fecha-medio">Fecha publicación del medio *</label>
            <input
              id="pipeline-fecha-medio"
              type="date"
              required
              value={publicadoSegunMedio}
              onChange={(e) => setPublicadoSegunMedio(e.target.value)}
            />
          </div>

          <div className="pipeline-field">
            <label htmlFor="pipeline-titular">Titular orientativo (opcional)</label>
            <input
              id="pipeline-titular"
              type="text"
              maxLength={240}
              placeholder="Titular exacto de la pieza"
              value={titularOrientativo}
              onChange={(e) => setTitularOrientativo(e.target.value)}
            />
          </div>
        </div>

        <div className="pipeline-field">
          <label htmlFor="pipeline-obs">Observaciones propias (1 por línea, opcional)</label>
          <textarea
            id="pipeline-obs"
            rows={3}
            placeholder="El titular omite que el presupuesto corresponde al ejercicio anual..."
            value={observacionesRaw}
            onChange={(e) => setObservacionesRaw(e.target.value)}
          />
        </div>

        <details className="pipeline-details" open>
          <summary>Fuente primaria oficial y cita breve (pegá el enlace directo al documento oficial para generar informe)</summary>
          <div className="pipeline-form-grid">
            <div className="pipeline-field">
              <label htmlFor="pipeline-fuente-url">URL exacta de la fuente primaria externa (HTTPS)</label>
              <input
                id="pipeline-fuente-url"
                type="url"
                placeholder="https://www.boletinoficial.gob.ar/detalleAviso/... (enlace al documento, no solo portada)"
                value={fuenteUrl}
                onChange={(e) => setFuenteUrl(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pipeline-fuente-org">Organismo / institución</label>
              <input
                id="pipeline-fuente-org"
                type="text"
                placeholder="Boletín Oficial / Ministerio de Salud / INDEC"
                value={fuenteOrganismo}
                onChange={(e) => setFuenteOrganismo(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pipeline-fuente-fecha">Fecha documento (YYYY-MM-DD)</label>
              <input
                id="pipeline-fuente-fecha"
                type="date"
                value={fuenteFecha}
                onChange={(e) => setFuenteFecha(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pipeline-fuente-rev">Revisada por (nombre humano)</label>
              <input
                id="pipeline-fuente-rev"
                type="text"
                placeholder="Lucas Sarmiento"
                value={fuenteRevisor}
                onChange={(e) => setFuenteRevisor(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pipeline-cita-txt">Cita textual corta (&le;15 palabras)</label>
              <input
                id="pipeline-cita-txt"
                type="text"
                placeholder="frase literal breve"
                value={citaTexto}
                onChange={(e) => setCitaTexto(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pipeline-cita-url">URL de la cita</label>
              <input
                id="pipeline-cita-url"
                type="url"
                placeholder="Si queda vacío usa la URL de la pieza"
                value={citaUrl}
                onChange={(e) => setCitaUrl(e.target.value)}
              />
            </div>
          </div>
        </details>

        <div className="admin-actions">
          <button type="submit" className="publish" disabled={busy || loading || data?.schemaReady === false}>
            {busy ? 'Procesando pipeline…' : 'Ejecutar pipeline (4 etapas)'}
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={() => void loadPipeline()}>
            Actualizar bandeja
          </button>
        </div>
      </form>

      <div className="pipeline-tabs" role="tablist" aria-label="Estados del pipeline">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'revision'}
          className={activeTab === 'revision' ? 'active' : ''}
          onClick={() => setActiveTab('revision')}
        >
          Por decidir ({revisionItems.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'archivados'}
          className={activeTab === 'archivados' ? 'active' : ''}
          onClick={() => setActiveTab('archivados')}
        >
          Archivados ({archivedItems.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'publicados'}
          className={activeTab === 'publicados' ? 'active' : ''}
          onClick={() => setActiveTab('publicados')}
        >
          Publicados ({publishedItems.length})
        </button>
      </div>

      {activeTab === 'revision' && (
        <div className="pipeline-card-list">
          {revisionItems.length === 0 ? (
            <p className="panel">No hay ejecuciones pendientes de revisión humana.</p>
          ) : (
            revisionItems.map((snap) => {
              const ex = snap.execution;
              const latestDraft = snap.borradores[snap.borradores.length - 1];
              const latestAudit = snap.auditorias[snap.auditorias.length - 1];
              const canApprove =
                (ex.estado === 'pendiente_humano' || ex.estado === 'necesita_humano')
                && latestAudit?.veredicto === 'aprobado';

              return (
                <article key={ex.id} className="panel pipeline-card">
                  <div className="admin-pill-row">
                    <span className="admin-pill">{STATE_LABELS[ex.estado] ?? ex.estado}</span>
                    {latestDraft && <span className="admin-pill formato">{latestDraft.formato}</span>}
                    {ex.genero && <span className="admin-pill formato">{ex.genero}</span>}
                    <span className="admin-pill">Ciclos: {ex.ciclos}/3</span>
                  </div>

                  <h3>{latestDraft?.titulo || ex.titular_pieza || ex.medio}</h3>
                  <p className="source-meta">
                    <strong>{ex.medio}</strong> · Publicado según medio: <code>{ex.publicado_segun_medio}</code> · Visto por sistema: <code>{ex.visto_por_sistema.slice(0, 10)}</code> ·{' '}
                    <a href={ex.url_canonica} target="_blank" rel="noreferrer noopener">Pieza analizada</a>
                  </p>

                  {ex.pausa_motivo && (
                    <div className="validator-panel error" role="alert">
                      <strong>Pipeline en pausa ({ex.pausa_clave_rol}):</strong> {ex.pausa_motivo}
                    </div>
                  )}

                  {latestAudit && (
                    <div className="pipeline-audit-box">
                      <p><strong>Resumen Auditora ({latestAudit.veredicto}):</strong> {latestAudit.resumen_para_dueno}</p>
                      <div className="pipeline-scores-grid" aria-label="Puntajes de Auditora">
                        {Object.entries(latestAudit.puntajes).map(([k, v]) => (
                          <div key={k} className={`pipeline-score${v < 8 ? ' low' : ''}`}>
                            <span>{k}</span>
                            <strong>{v}/10</strong>
                          </div>
                        ))}
                      </div>
                      {latestAudit.objeciones_fuertes.length > 0 && (
                        <div className="validator-panel error">
                          <strong>Objeciones fuertes de la Auditora:</strong>
                          <ul>{latestAudit.objeciones_fuertes.map((o, i) => <li key={i}>{o}</li>)}</ul>
                        </div>
                      )}
                      {latestAudit.problemas.length > 0 && (
                        <details className="pipeline-details">
                          <summary>Problemas señalados por la Auditora ({latestAudit.problemas.length})</summary>
                          <ul>
                            {latestAudit.problemas.map((p, i) => (
                              <li key={i}><strong>{p.motivo}</strong> — {p.fragmento}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  )}

                  {snap.controles && (
                    <details className="pipeline-details" open>
                      <summary>
                        Libro de evidencias ({snap.controles.libro.length}) y hallazgos ({snap.controles.hallazgos.length})
                      </summary>
                      <div className="pipeline-libro-list">
                        {snap.controles.libro.map((l, idx) => (
                          <div key={`${l.afirmacion_id}-${idx}`} className="pipeline-libro-row">
                            <div className="admin-pill-row">
                              <span className="admin-pill">{l.afirmacion_id}</span>
                              <span className="admin-pill formato">{l.estado}</span>
                              <span className={`admin-pill ${l.validado_en_codigo ? 'approved' : 'rejected'}`}>
                                {l.validado_en_codigo ? 'Validado en código' : `Invalidado: ${l.motivo_invalidacion ?? 'control'}`}
                              </span>
                            </div>
                            <p>{l.evidencia.dato} <small>({l.evidencia.ubicacion})</small></p>
                            {l.evidencia.cita_corta && <blockquote>&laquo;{l.evidencia.cita_corta}&raquo;</blockquote>}
                            <a href={l.evidencia.fuente_url} target="_blank" rel="noreferrer noopener">{l.evidencia.fuente_url}</a>
                          </div>
                        ))}
                      </div>
                      {snap.controles.hallazgos.length > 0 && (
                        <div className="pipeline-libro-list">
                          <strong>Hallazgos:</strong>
                          <ul>
                            {snap.controles.hallazgos.map((h, i) => (
                              <li key={i}>
                                [{h.gravedad}] <strong>{h.tipo}</strong> ({h.afirmacion_id}): {h.dato_correcto} —{' '}
                                <a href={h.fuente_url} target="_blank" rel="noreferrer noopener">fuente</a>
                                {!h.validado_en_codigo && ` · [Anulado: ${h.motivo_invalidacion ?? 'sin respaldo'}]`}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </details>
                  )}

                  {latestDraft && (
                    <details className="pipeline-details" open>
                      <summary>Vista previa real del borrador v{latestDraft.version}</summary>
                      <div className="admin-draft-preview">
                        <h4>{latestDraft.titulo}</h4>
                        <p className="bajada">{latestDraft.bajada}</p>
                        {latestDraft.parrafos.map((p, i) => <p key={i}>{p}</p>)}
                      </div>
                    </details>
                  )}

                  {snap.notas_humanas.length > 0 && (
                    <div className="pipeline-notes-box">
                      <strong>Notas humanas acumuladas:</strong>
                      <ul>
                        {snap.notas_humanas.map((n) => (
                          <li key={n.id}>[{n.decision}] {n.autor}: {n.nota}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="pipeline-decision-box">
                    <div className="pipeline-form-grid">
                      <div className="pipeline-field">
                        <label htmlFor={`approver-${ex.id}`}>Aprobado por (nombre y apellido humano) *</label>
                        <input
                          id={`approver-${ex.id}`}
                          type="text"
                          placeholder="Ej. Lucas Sarmiento"
                          value={approverById[ex.id] ?? ''}
                          onChange={(e) => setApproverById((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                        />
                      </div>
                      <div className="pipeline-field">
                        <label htmlFor={`approve-note-${ex.id}`}>Nota de aprobación (opcional)</label>
                        <input
                          id={`approve-note-${ex.id}`}
                          type="text"
                          placeholder="Verificación humana completada"
                          value={approveNoteById[ex.id] ?? ''}
                          onChange={(e) => setApproveNoteById((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="pipeline-field">
                      <label htmlFor={`reject-note-${ex.id}`}>Nota de rechazo (reinicia desde Redactor)</label>
                      <textarea
                        id={`reject-note-${ex.id}`}
                        rows={2}
                        placeholder="Indicá qué ajustar; la nota se acumula y reinicia el Redactor..."
                        value={rejectNoteById[ex.id] ?? ''}
                        onChange={(e) => setRejectNoteById((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                      />
                    </div>

                    <div className="admin-actions">
                      {['analizado', 'verificado', 'redactado', 'auditado'].includes(ex.estado) && (
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => void handleResumeExecution(ex.id, ex.estado)}
                        >
                          Reanudar desde esta etapa
                        </button>
                      )}
                      <button
                        type="button"
                        className="publish"
                        disabled={busy || !canApprove}
                        onClick={() => void handleApprove(ex.id)}
                      >
                        Aprobar y publicar
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={busy}
                        onClick={() => void handleReject(ex.id)}
                      >
                        Rechazar con nota (reiniciar Redactor)
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'archivados' && (
        <div className="pipeline-card-list">
          {archivedItems.length === 0 ? (
            <p className="panel">No hay ejecuciones archivadas (sin_base, sin_hallazgos o descartado_por_genero).</p>
          ) : (
            archivedItems.map((snap) => (
              <article key={snap.execution.id} className="panel pipeline-card">
                <div className="admin-pill-row">
                  <span className="admin-pill rejected">{STATE_LABELS[snap.execution.estado] ?? snap.execution.estado}</span>
                  {snap.execution.genero && <span className="admin-pill formato">{snap.execution.genero}</span>}
                </div>
                <h3>{snap.execution.titular_pieza || snap.execution.medio}</h3>
                <p><strong>Motivo de cierre:</strong> {snap.execution.motivo_cierre || 'Sin motivo registrado.'}</p>
                <p className="source-meta">
                  {snap.execution.medio} · Publicado según medio: <code>{snap.execution.publicado_segun_medio}</code> ·{' '}
                  <a href={snap.execution.url_canonica} target="_blank" rel="noreferrer noopener">URL pieza</a>
                </p>
              </article>
            ))
          )}
        </div>
      )}

      {activeTab === 'publicados' && (
        <div className="pipeline-card-list">
          {publishedItems.length === 0 ? (
            <p className="panel">Todavía no hay informes publicados desde el nuevo pipeline.</p>
          ) : (
            publishedItems.map((snap) => {
              const ex = snap.execution;
              const latestDraft = snap.borradores[snap.borradores.length - 1];
              return (
                <article key={ex.id} className="panel pipeline-card">
                  <div className="admin-pill-row">
                    <span className="admin-pill published">Publicado</span>
                    {latestDraft && <span className="admin-pill formato">{latestDraft.formato}</span>}
                  </div>
                  <h3>{latestDraft?.titulo || ex.titular_pieza || ex.medio}</h3>
                  <p>{latestDraft?.bajada}</p>
                  <p className="source-meta">
                    Aprobado por <strong>{ex.aprobado_por}</strong> ({ex.aprobado_en?.slice(0, 10)}) ·{' '}
                    {ex.slug_informe && <a href={`/informes/${ex.slug_informe}`}>Ver informe público</a>}
                  </p>
                </article>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
