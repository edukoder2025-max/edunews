'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { OutletConcentrationSummary } from '../lib/editorial-concentration';
import { CHECKLIST_EDITOR } from '../lib/editorial-validator';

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
  clase: 'fuente_primaria' | 'fuente_declarativa' | 'cobertura_analizada' | 'contexto';
  organismo: string;
  fecha_documento: string;
  http_status: number | null;
  dominio_plausible: boolean;
  visto_por_sistema: string;
  publicado_segun_medio: string;
  publicado_verificado: string | null;
}

interface RadarPuntaje {
  verificabilidad: number;
  relevancia_publica: number;
  riqueza_contraste: number;
  novedad: number;
  equilibrio: number;
  total: number;
}

interface EditorialOperationRecord {
  id: string;
  tipo: 'radar_lote' | 'salud_sitio' | 'vigia_correcciones' | 'equilibrio_semanal' | 'resumen_semanal';
  estado: 'pendiente_humano' | 'aprobado' | 'descartado';
  titulo: string;
  resumen: string;
  payload: Record<string, unknown>;
  creado_en: string;
  revisado_por: string | null;
  revisado_en: string | null;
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
  decision: 'aprobar' | 'rechazar' | 'nota';
  nota: string;
  creado_en: string;
}

interface ExecutionSnapshot {
  execution: {
    id: string;
    slug_informe: string | null;
    informe_id: string | null;
    estado: string;
    etapa: number;
    ciclos: number;
    url_pieza: string;
    url_canonica: string;
    medio: string;
    publicado_segun_medio: string;
    visto_por_sistema: string;
    observaciones_editor: string[];
    citas_editor: Array<{ texto: string; url: string }>;
    fuentes_editor: Array<{
      url: string;
      clase: 'fuente_primaria' | 'fuente_declarativa' | 'cobertura_analizada' | 'contexto';
      organismo: string;
      fecha_documento?: string;
      revisada_por?: string | null;
    }>;
    genero: string | null;
    titular_pieza: string | null;
    encuadre: Record<string, unknown>;
    lectura_automatica: boolean;
    motivo_cierre: string | null;
    pausa_clave_rol: PipelineRol | null;
    pausa_motivo: string | null;
    errores: string[];
    aprobado_por: string | null;
    aprobado_en: string | null;
    version_vista?: string | null;
    puntaje_radar?: RadarPuntaje | null;
    hipotesis_neutral?: string | null;
    riesgos?: string[];
    lote_descartadas?: Array<{ url?: string; medio: string; titular?: string; motivo: string }>;
    derecho_a_replica?: string | null;
    meta_descripcion?: string | null;
    creado_en: string;
    actualizado_en: string;
  };
  afirmaciones: Array<{ id: string; texto: string; tipo: string; cita_corta: string | null; verificable_con?: string }>;
  controles: {
    libro: LibroEntry[];
    hallazgos: HallazgoEntry[];
    fuentes: FuenteEntry[];
    cifras: Array<{
      valor: string;
      unidad: string;
      periodo: string;
      base_comparativa: string;
      fuente_url: string;
      validado_en_codigo: boolean;
    }>;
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
  defaultOwnerName?: string;
  executions: ExecutionSnapshot[];
  operations?: EditorialOperationRecord[];
  concentration: OutletConcentrationSummary | null;
  quotas: QuotaStatus[];
  curatedOutlets: CuratedOutlet[];
  lecturaAutomatica: boolean;
  lecturaAutomaticaNotice: string;
  jobsEnabled: boolean;
}

const PROFESSIONAL_FOCUS_OPTIONS = [
  'Titular vs cuerpo y documento oficial',
  'Cifras, plazos y montos exactos',
  'Omisión de normativa o antecedentes',
  'Promesa o anuncio vs dato duro',
  'Atribución débil o fuente única',
  'Descontextualización temporal',
] as const;

const CANDIDATE_STATES = new Set(['candidata', 'fuente_no_localizada']);
const QUEUE_STATES = new Set([
  'aprobada_por_humano',
  'tema_cargado',
  'preflight_ok',
  'analizado',
  'verificado',
  'borrador',
  'redactado',
  'auditado',
]);
const READY_STATES = new Set(['pendiente_humano', 'necesita_humano']);
const ARCHIVED_STATES = new Set(['sin_base', 'sin_hallazgos', 'descartado_por_genero', 'descartado']);

const STATE_LABELS: Record<string, string> = {
  candidata: 'Candidata · Esperando tu selección',
  aprobada_por_humano: 'Aprobada p/ verificar (Tarea 2)',
  tema_cargado: 'En cola · Antigravity',
  preflight_ok: 'Preflight OK',
  analizado: 'Etapa 1/4 · Analizado',
  verificado: 'Etapa 2/4 · Verificado',
  borrador: 'Etapa 3/4 · Borrador',
  redactado: 'Etapa 3/4 · Redactado',
  auditado: 'Etapa 4/4 · Auditado',
  pendiente_humano: 'Listo para aprobar',
  necesita_humano: 'Requiere revisión humana',
  publicado: 'Publicado',
  sin_base: 'Archivado · Sin base primaria',
  fuente_no_localizada: 'Fuente no localizada (pide URL)',
  sin_hallazgos: 'Archivado · Sin hallazgos',
  descartado_por_genero: 'Archivado · Género excluido',
  descartado: 'Archivado · Descartado',
};

function cleanUrlInput(raw: string): string {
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
}

function readEnfoque(encuadre: Record<string, unknown>): string[] {
  const raw = encuadre?.enfoque_profesional;
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
}

function readPrioridad(encuadre: Record<string, unknown>): 'alta' | 'normal' {
  return encuadre?.prioridad === 'alta' ? 'alta' : 'normal';
}

function readOrigen(encuadre: Record<string, unknown>): 'radar_diario' | 'manual' {
  return encuadre?.origen === 'radar_diario' ? 'radar_diario' : 'manual';
}

function readLoteFecha(encuadre: Record<string, unknown>): string | null {
  return typeof encuadre?.lote_fecha === 'string' ? encuadre.lote_fecha : null;
}

function readMotivoSeleccion(encuadre: Record<string, unknown>): string | null {
  return typeof encuadre?.motivo_seleccion === 'string' ? encuadre.motivo_seleccion : null;
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function buildAntigravityPrompt(snap: ExecutionSnapshot): string {
  const ex = snap.execution;
  const enfoque = readEnfoque(ex.encuadre);
  return [
    `Procesa el encargo "${ex.id}" de la cola de El Irónico siguiendo estrictamente docs/antigravity-worker.md.`,
    `1. Leé el detalle completo con: npx tsx scripts/antigravity-queue.ts show ${ex.id}`,
    `2. Datos cargados:`,
    `   - Medio: ${ex.medio} (fecha según medio: ${ex.publicado_segun_medio})`,
    `   - URL de la nota: ${ex.url_canonica}`,
    ex.titular_pieza ? `   - Titular orientativo: ${ex.titular_pieza}` : '',
    enfoque.length > 0 ? `   - Enfoque profesional pedido: ${enfoque.join(' | ')}` : '',
    ex.observaciones_editor.length > 0
      ? `   - Observaciones del editor: ${ex.observaciones_editor.join(' / ')}`
      : '',
    ex.fuentes_editor.length > 0
      ? `   - Fuentes iniciales: ${ex.fuentes_editor.map((f) => `${f.organismo} (${f.url})`).join(', ')}`
      : '   - Fuentes iniciales: (ninguna cargada; buscá la fuente primaria oficial real o marcá sin_base si no existe)',
    snap.notas_humanas.length > 0
      ? `   - NOTAS HUMANAS OBLIGATORIAS A CORREGIR:\n${snap.notas_humanas.map((n) => `     * [${n.autor}] ${n.nota}`).join('\n')}`
      : '',
    `3. Contrastá cada afirmación verificable contra la fuente primaria oficial (HTTP 200 real), redactá el JSON conforme a WorkerSubmitPayloadSchema (citas <= 15 palabras literales de la fuente, sin datos huérfanos, ironía solo en el cierre, 6 puntajes >= 8) y ejecutá:`,
    `   npx tsx scripts/antigravity-queue.ts submit <ruta-al-json>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export type AdminSection = 'aprobaciones' | 'taller' | 'antigravity' | 'salud' | 'publicados' | 'settings';

export interface AdminPipelineWorkspaceProps {
  activeSection?: AdminSection;
  onSectionChange?: (section: AdminSection) => void;
  onCountsUpdate?: (counts: {
    candidatas: number;
    cola: number;
    revision: number;
    operaciones: number;
    publicados: number;
    archivados: number;
    hasConcentrationWarning: boolean;
  }) => void;
  onPublished?: () => Promise<void> | void;
}

export const SCHEDULED_TASKS_INFO = [
  {
    id: 'T1',
    nombre: 'Tarea 1 · Radar Diario',
    horario: 'Lun a Sáb 06:00 ART',
    frecuencia: 'Diaria (madrugada)',
    objetivo: 'Releva medios curados y genera 0–5 candidatas con documento oficial',
    comando: 'npx tsx scripts/antigravity-queue.ts radar',
  },
  {
    id: 'T2',
    nombre: 'Tarea 2 · Redacción y Verificación',
    horario: '10:00 y 16:00 ART',
    frecuencia: 'A demanda / 2x día',
    objetivo: 'Procesa piezas en aprobada_por_humano y redacta borrador estructurado',
    comando: 'npx tsx scripts/antigravity-queue.ts run <id>',
  },
  {
    id: 'T3',
    nombre: 'Tarea 3 · Salud del Sitio Web',
    horario: 'Lun a Vie 07:30 ART',
    frecuencia: 'Días hábiles',
    objetivo: 'Auditoría de solo lectura sobre rutas, metadatos y sitemaps',
    comando: 'npx tsx scripts/antigravity-queue.ts site_health',
  },
  {
    id: 'T4',
    nombre: 'Tarea 4 · Vigía de Correcciones',
    horario: 'Mié y Sáb 14:00 ART',
    frecuencia: '2 veces / semana',
    objetivo: 'Audita fe de erratas y evalúa regla de bajada automática a 1/día',
    comando: 'npx tsx scripts/antigravity-queue.ts vigia',
  },
  {
    id: 'T5',
    nombre: 'Tarea 5 · Equilibrio Semanal',
    horario: 'Domingos 18:00 ART',
    frecuencia: 'Semanal (Fase 16)',
    objetivo: 'Calcula métricas 4 semanas, sesgo de selección y ritmo vigente',
    comando: 'npx tsx scripts/antigravity-queue.ts balance',
  },
  {
    id: 'T6',
    nombre: 'Tarea 6 · Resumen Semanal',
    horario: 'Domingos 19:30 ART',
    frecuencia: 'Semanal',
    objetivo: 'Genera borrador de resumen semanal para revisión humana',
    comando: 'npx tsx scripts/antigravity-queue.ts weekly_draft',
  },
];

export const CLI_CHEAT_SHEET = [
  {
    key: 'list',
    label: 'Listar cola y estado',
    cmd: 'npx tsx scripts/antigravity-queue.ts list',
    desc: 'Muestra todas las ejecuciones, etapas y conteos actuales.',
  },
  {
    key: 'radar',
    label: 'Tarea 1 · Radar Diario',
    cmd: 'npx tsx scripts/antigravity-queue.ts radar',
    desc: 'Releva medios curados y carga candidatas con documento oficial.',
  },
  {
    key: 'show',
    label: 'Inspeccionar encargo',
    cmd: 'npx tsx scripts/antigravity-queue.ts show <id>',
    desc: 'Descarga detalles completos, fuentes, citas y libro de evidencias.',
  },
  {
    key: 'balance',
    label: 'Tarea 5 · Equilibrio y Métricas',
    cmd: 'npx tsx scripts/antigravity-queue.ts balance',
    desc: 'Calcula métricas semanales (Fase 16) y guarda en editorial_operaciones.',
  },
  {
    key: 'site_health',
    label: 'Tarea 3 · Salud del sitio',
    cmd: 'npx tsx scripts/antigravity-queue.ts site_health',
    desc: 'Auditoría de solo lectura sobre rutas, metadatos y sitemaps.',
  },
  {
    key: 'vigia',
    label: 'Tarea 4 · Vigía correcciones',
    cmd: 'npx tsx scripts/antigravity-queue.ts vigia',
    desc: 'Monitorea correcciones, erratas y regla de desaceleración.',
  },
  {
    key: 'submit',
    label: 'Enviar entrega del Redactor',
    cmd: 'npx tsx scripts/antigravity-queue.ts submit payload.json',
    desc: 'Valida las 14 pruebas de robustez y pasa a pendiente_humano.',
  },
];

export function AdminPipelineWorkspace({
  activeSection,
  onSectionChange,
  onCountsUpdate,
  onPublished,
}: AdminPipelineWorkspaceProps = {}) {
  const [data, setData] = useState<PipelineDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState<'candidatas' | 'cola' | 'revision' | 'archivados' | 'operaciones' | 'publicados'>('candidatas');
  const [aprobacionesTab, setAprobacionesTab] = useState<'candidatas' | 'revision'>('candidatas');
  const [publicadosTab, setPublicadosTab] = useState<'publicados' | 'archivados'>('publicados');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cliCopied, setCliCopied] = useState<string | null>(null);
  const [showPromptId, setShowPromptId] = useState<string | null>(null);
  const [originFilter, setOriginFilter] = useState<'all' | 'radar_diario' | 'manual'>('all');
  const [inlineObsById, setInlineObsById] = useState<Record<string, string>>({});
  const [missingSourceUrlById, setMissingSourceUrlById] = useState<Record<string, string>>({});
  const [missingSourceOrgById, setMissingSourceOrgById] = useState<Record<string, string>>({});

  function copyCli(cmd: string, key: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(cmd);
      setCliCopied(key);
      setTimeout(() => setCliCopied((prev) => (prev === key ? null : prev)), 2500);
    }
  }

  // Encargo profesional (Etapa 0)
  const [urlPieza, setUrlPieza] = useState('');
  const [medio, setMedio] = useState('LA NACION');
  const [publicadoSegunMedio, setPublicadoSegunMedio] = useState('');
  const [prioridad, setPrioridad] = useState<'normal' | 'alta'>('normal');
  const [titularOrientativo, setTitularOrientativo] = useState('');
  const [enfoqueSelected, setEnfoqueSelected] = useState<string[]>(['Titular vs cuerpo y documento oficial']);
  const [observacionesRaw, setObservacionesRaw] = useState('');
  const [citaTexto, setCitaTexto] = useState('');
  const [citaUrl, setCitaUrl] = useState('');
  const [fuenteClase, setFuenteClase] = useState<'fuente_primaria' | 'fuente_declarativa'>('fuente_primaria');
  const [fuenteUrl, setFuenteUrl] = useState('');
  const [fuenteOrganismo, setFuenteOrganismo] = useState('');
  const [fuenteFecha, setFuenteFecha] = useState('');
  const [fuenteRevisor, setFuenteRevisor] = useState('');

  // Controles de Etapa 5
  const [approverById, setApproverById] = useState<Record<string, string>>({});
  const [approveNoteById, setApproveNoteById] = useState<Record<string, string>>({});
  const [rejectNoteById, setRejectNoteById] = useState<Record<string, string>>({});

  const loadPipeline = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/pipeline', { cache: 'no-store' });
      const payload = (await res.json()) as PipelineDashboardPayload & { error?: string };
      if (!res.ok) {
        setErrorMsg(payload.error || 'No se pudo cargar el panel híbrido.');
        return;
      }
      setData(payload);
      if (payload.curatedOutlets.length > 0) {
        setMedio((prev) =>
          payload.curatedOutlets.some((o) => o.name === prev) ? prev : payload.curatedOutlets[0]!.name,
        );
      }
      const execs = payload.executions ?? [];
      const candidatas = execs.filter((s) => CANDIDATE_STATES.has(s.execution.estado) && !s.execution.pausa_clave_rol).length;
      const cola = execs.filter((s) => QUEUE_STATES.has(s.execution.estado) || Boolean(s.execution.pausa_clave_rol)).length;
      const revision = execs.filter((s) => READY_STATES.has(s.execution.estado) && !s.execution.pausa_clave_rol).length;
      const archivados = execs.filter((s) => ARCHIVED_STATES.has(s.execution.estado)).length;
      const publicados = execs.filter((s) => s.execution.estado === 'publicado').length;
      const operaciones = (payload.operations ?? []).length;
      const hasConcentrationWarning = Boolean(payload.concentration?.warnings && payload.concentration.warnings.length > 0);
      onCountsUpdate?.({
        candidatas,
        cola,
        revision,
        operaciones,
        publicados,
        archivados,
        hasConcentrationWarning,
      });
    } catch {
      setErrorMsg('No se pudo conectar con /api/admin/pipeline.');
    } finally {
      setLoading(false);
    }
  }, [onCountsUpdate]);

  useEffect(() => {
    void loadPipeline();
  }, [loadPipeline]);

  function toggleEnfoque(label: string) {
    setEnfoqueSelected((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label],
    );
  }

  function buildFormPayload() {
    const observaciones = observacionesRaw
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length >= 5);

    const cleanedPieceUrl = cleanUrlInput(urlPieza);
    const cleanedCitaUrl = cleanUrlInput(citaUrl) || cleanedPieceUrl;
    const cleanedFuenteUrl = cleanUrlInput(fuenteUrl);
    const derivedOrganism = (() => {
      if (fuenteOrganismo.trim().length >= 2) return fuenteOrganismo.trim();
      if (!cleanedFuenteUrl) return '';
      try {
        return new URL(cleanedFuenteUrl).hostname.replace(/^www\./, '');
      } catch {
        return 'Organismo oficial';
      }
    })();

    return {
      url: cleanedPieceUrl,
      medio,
      publicado_segun_medio: publicadoSegunMedio,
      prioridad,
      enfoque_profesional: enfoqueSelected,
      ...(titularOrientativo.trim() ? { titular_orientativo: titularOrientativo.trim() } : {}),
      observaciones,
      citas_cortas: citaTexto.trim() && cleanedCitaUrl ? [{ texto: citaTexto.trim(), url: cleanedCitaUrl }] : [],
      fuentes_editor: cleanedFuenteUrl
        ? [
            {
              url: cleanedFuenteUrl,
              clase: fuenteClase,
              organismo: derivedOrganism,
              ...(fuenteFecha.trim() ? { fecha_documento: fuenteFecha.trim() } : {}),
              ...(fuenteRevisor.trim() ? { revisada_por: fuenteRevisor.trim() } : {}),
            },
          ]
        : [],
    };
  }

  function resetForm() {
    setUrlPieza('');
    setTitularOrientativo('');
    setObservacionesRaw('');
    setCitaTexto('');
    setCitaUrl('');
    setFuenteUrl('');
    setFuenteOrganismo('');
    setFuenteFecha('');
    setFuenteRevisor('');
  }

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
    const continuableStates = new Set([
      'aprobada_por_humano',
      'tema_cargado',
      'preflight_ok',
      'analizado',
      'verificado',
      'borrador',
      'redactado',
      'auditado',
    ]);
    let currentState = initialState;
    let paused = initialPaused;
    let motivoCierre: string | null = null;
    let lastError: string | undefined;
    const quotaNotes: string[] = [];

    for (let guard = 0; guard < 6 && continuableStates.has(currentState) && !paused; guard += 1) {
      const stageHint =
        currentState === 'tema_cargado' || currentState === 'preflight_ok'
          ? 'Ejecutando Etapa 1/4 (Analista)…'
          : currentState === 'analizado'
            ? 'Etapa 1/4 OK · ejecutando Etapa 2/4 (Verificador + controles)…'
            : currentState === 'verificado'
              ? 'Etapa 2/4 OK · ejecutando Redactor y Auditora…'
              : 'Completando auditoría editorial…';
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

  /** Acción principal híbrida: guarda encargo en cola Antigravity sin gastar API ni sufrir timeouts. */
  async function handleEnqueueHybrid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Validando preflight (URL canónica, concentración <=40%) y guardando en cola Antigravity…');

    try {
      const payload = buildFormPayload();
      const res = await fetch('/api/admin/pipeline/enqueue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        error?: string;
        detail?: string;
        outcome?: {
          execution?: ExecutionSnapshot['execution'];
          preflight?: { errors?: string[]; warnings?: string[] };
          error?: string;
        };
      };

      if (!res.ok || !body.outcome?.execution) {
        const preErrors = body.outcome?.preflight?.errors ?? [];
        setErrorMsg(preErrors.join(' ') || body.outcome?.error || body.detail || body.error || 'No se pudo encolar el encargo.');
        setStatusMsg('');
        return;
      }

      resetForm();
      setActiveTab('cola');
      setStatusMsg('Encargo guardado en cola Antigravity. Tocá "Copiar encargo" y ejecutalo desde Antigravity Mobile o tu PC.');
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al guardar en /api/admin/pipeline/enqueue.');
    } finally {
      setBusy(false);
    }
  }

  /** Acción secundaria: ejecutar directamente con las 4 claves Gemini desde Vercel. */
  async function handleRunApiPipeline() {
    if (!urlPieza.trim() || !publicadoSegunMedio.trim()) {
      setErrorMsg('Completá la URL de la nota y la fecha de publicación del medio antes de ejecutar con API.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Ejecutando Etapa 0–1 (Preflight y Analista) con API Vercel…');

    try {
      const payload = { ...buildFormPayload(), stepByStep: true };
      const res = await fetch('/api/admin/pipeline/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        error?: string;
        detail?: string;
        outcome?: {
          cachedHit?: boolean;
          paused?: boolean;
          execution?: { id?: string; estado?: string; motivo_cierre?: string | null; pausa_motivo?: string | null };
          preflight?: { errors?: string[] };
          quotaWarnings?: Array<{ message: string }>;
          error?: string;
        };
      };

      if (!res.ok) {
        const preErrors = body.outcome?.preflight?.errors ?? [];
        setErrorMsg(preErrors.join(' ') || body.outcome?.error || body.detail || body.error || 'Preflight bloqueado.');
        setStatusMsg('');
        return;
      }

      const execId = body.outcome?.execution?.id;
      const initialState = body.outcome?.execution?.estado ?? '';
      let finalState = initialState;
      let motivoCierre = body.outcome?.execution?.motivo_cierre ?? null;
      let finalPaused = Boolean(body.outcome?.paused);
      let stepError = body.outcome?.error;
      const qNotes = (body.outcome?.quotaWarnings ?? []).map((w) => w.message);

      if (execId && !body.outcome?.cachedHit) {
        const stepOut = await runRemainingSteps(execId, initialState, finalPaused);
        finalState = stepOut.estado;
        motivoCierre = stepOut.motivoCierre;
        finalPaused = stepOut.paused;
        stepError = stepOut.error || stepError;
        qNotes.push(...stepOut.quotaNotes);
      }

      if (finalPaused) {
        setErrorMsg(`${stepError || 'Pausa temporal.'} Podés reenviar el encargo a Antigravity o reanudar.`);
      }

      const warn = qNotes.length ? ` | ${qNotes.join(' · ')}` : '';
      if (ARCHIVED_STATES.has(finalState)) {
        setActiveTab('archivados');
        setStatusMsg(`Archivado (${STATE_LABELS[finalState] ?? finalState}): ${motivoCierre || 'Sin hallazgos verificables.'}${warn}`);
      } else if (READY_STATES.has(finalState)) {
        setActiveTab('revision');
        setStatusMsg(`Borrador listo para revisión humana.${warn}`);
      } else {
        setActiveTab('cola');
        setStatusMsg(`Estado actual: ${STATE_LABELS[finalState] ?? finalState}.${warn}`);
      }

      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al ejecutar /api/admin/pipeline/run.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResumeExecution(ejecucionId: string, estadoActual: string) {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Procesando etapa pendiente con API Vercel…');
    try {
      const stepOut = await runRemainingSteps(ejecucionId, estadoActual, false);
      if (stepOut.paused || stepOut.error) {
        setErrorMsg(stepOut.error || 'No se pudo completar la ejecución con API. Probá procesarlo con Antigravity.');
      } else if (ARCHIVED_STATES.has(stepOut.estado)) {
        setActiveTab('archivados');
        setStatusMsg(`Archivado (${STATE_LABELS[stepOut.estado] ?? stepOut.estado}). Podés enviarlo a cola Antigravity para búsqueda profunda.`);
      } else if (READY_STATES.has(stepOut.estado)) {
        setActiveTab('revision');
        setStatusMsg('Borrador listo para tu aprobación humana.');
      }
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al avanzar la ejecución.');
    } finally {
      setBusy(false);
    }
  }

  async function handleArchiveAction(ejecucionId: string, action: 'requeue' | 'discard') {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg(action === 'requeue' ? 'Enviando encargo a la cola de Antigravity…' : 'Archivando encargo…');
    try {
      const res = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/archive`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(body.error || 'No se pudo actualizar el estado del encargo.');
        return;
      }
      setActiveTab(action === 'requeue' ? 'cola' : 'archivados');
      setStatusMsg(
        action === 'requeue'
          ? 'Encargo en cola Antigravity. Tocá "Copiar encargo" para investigarlo sin límites.'
          : 'Encargo archivado.',
      );
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al actualizar archivo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddInlineObservation(ejecucionId: string) {
    const observacion = (inlineObsById[ejecucionId] ?? '').trim();
    if (observacion.length < 5) {
      setErrorMsg('Escribí al menos 5 caracteres para agregar una indicación antes de la Tarea 2.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Guardando indicación para la próxima corrida de Antigravity…');
    try {
      const res = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/archive`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'annotate', observacion }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(body.error || 'No se pudo guardar la indicación.');
        return;
      }
      setInlineObsById((prev) => ({ ...prev, [ejecucionId]: '' }));
      setStatusMsg('Indicación agregada al encargo. La Tarea 2 la tomará automáticamente.');
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al guardar la indicación.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyPrompt(snap: ExecutionSnapshot) {
    const prompt = buildAntigravityPrompt(snap);
    setShowPromptId(snap.execution.id);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedId(snap.execution.id);
      setStatusMsg(`Prompt profesional copiado para ${snap.execution.medio}. Pegalo en Antigravity Mobile o PC.`);
      setTimeout(() => setCopiedId((curr) => (curr === snap.execution.id ? null : curr)), 3500);
    } catch {
      setStatusMsg('Abrimos el cuadro con el encargo para que puedas seleccionarlo y copiarlo manualmente.');
    }
  }

  const defaultOwner = data?.defaultOwnerName || 'Israel Sarmiento';

  async function handleApproveCandidate(ejecucionId: string) {
    const aprobadorNombre = (approverById[ejecucionId] ?? defaultOwner).trim();
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Aprobando candidata para verificación y redacción en Tarea 2 (sin publicar)…');
    try {
      const res = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/archive`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'approve_candidate', aprobadorNombre }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(body.error || 'No se pudo aprobar la candidata.');
        return;
      }
      setActiveTab('cola');
      setStatusMsg('Candidata aprobada a aprobada_por_humano. Ya podés correr Tarea 2 sobre ella.');
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al aprobar candidata.');
    } finally {
      setBusy(false);
    }
  }

  async function handleProvideMissingSource(ejecucionId: string) {
    const fuente = (missingSourceUrlById[ejecucionId] ?? '').trim();
    const organismo = (missingSourceOrgById[ejecucionId] ?? '').trim() || 'Organismo oficial';
    if (!fuente.startsWith('https://')) {
      setErrorMsg('Ingresá una URL HTTPS válida para aportar la fuente primaria.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Guardando fuente primaria aportada y reactivando para Tarea 2…');
    try {
      const res = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/archive`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'provide_source',
          fuenteUrl: fuente,
          organismo,
          autor: defaultOwner,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(body.error || 'No se pudo guardar la fuente aportada.');
        return;
      }
      setMissingSourceUrlById((prev) => ({ ...prev, [ejecucionId]: '' }));
      setMissingSourceOrgById((prev) => ({ ...prev, [ejecucionId]: '' }));
      setActiveTab('cola');
      setStatusMsg('Fuente adjuntada y pieza pasada a aprobada_por_humano.');
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al guardar fuente faltante.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunOperation(task: 'site_health' | 'vigia' | 'balance' | 'weekly_draft') {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg(`Ejecutando tarea operativa (${task}) sin modificar publicaciones…`);
    try {
      const res = await fetch('/api/admin/pipeline/operations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ task }),
      });
      const body = (await res.json()) as { error?: string; detail?: string };
      if (!res.ok) {
        setErrorMsg(body.detail || body.error || 'No se pudo ejecutar la operación.');
        return;
      }
      setActiveTab('operaciones');
      setStatusMsg('Operación guardada en /admin para tu revisión humana.');
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al ejecutar operación.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDecideOperation(id: string, estado: 'aprobado' | 'descartado') {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/pipeline/operations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ task: 'decide', id, estado, revisado_por: defaultOwner }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        setErrorMsg(body.error || 'No se pudo actualizar la operación.');
        return;
      }
      await loadPipeline();
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove(ejecucionId: string) {
    const aprobadorNombre = (approverById[ejecucionId] ?? defaultOwner).trim();
    const nota = (approveNoteById[ejecucionId] ?? '').trim();
    if (!aprobadorNombre) {
      setErrorMsg('Ingresá tu nombre y apellido humano en "Aprobado por" ("Redacción El Irónico" no cuenta).');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Aprobando y publicando en /informes con revalidación en caliente…');
    try {
      const res = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ aprobadorNombre, nota }),
      });
      const body = (await res.json()) as { error?: string; detail?: string; publishedUrl?: string };
      if (!res.ok) {
        setErrorMsg(body.detail || body.error || 'No se pudo aprobar y publicar.');
        return;
      }
      setStatusMsg(`Publicado correctamente por ${aprobadorNombre} en ${body.publishedUrl ?? '/informes'}.`);
      setActiveTab('publicados');
      await loadPipeline();
      await onPublished?.();
    } catch {
      setErrorMsg('Error de red al aprobar el informe.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(ejecucionId: string, mode: 'antigravity_queue' | 'api_redactor') {
    const nota = (rejectNoteById[ejecucionId] ?? '').trim();
    const autor = (approverById[ejecucionId] ?? '').trim() || defaultOwner;
    if (nota.length < 5) {
      setErrorMsg('Escribí al menos 5 caracteres con las indicaciones de ajuste antes de devolver.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg(
      mode === 'antigravity_queue'
        ? 'Guardando nota humana y devolviendo encargo a cola Antigravity…'
        : 'Acumulando nota humana y reiniciando Redactor con API Vercel…',
    );
    try {
      const res = await fetch(`/api/admin/pipeline/${encodeURIComponent(ejecucionId)}/reject`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nota, autor, mode }),
      });
      const body = (await res.json()) as { error?: string; detail?: string; outcome?: { error?: string } };
      if (!res.ok) {
        setErrorMsg(body.detail || body.error || 'No se pudo registrar la devolución.');
        return;
      }
      setRejectNoteById((prev) => ({ ...prev, [ejecucionId]: '' }));
      if (mode === 'antigravity_queue') {
        setActiveTab('cola');
        setStatusMsg('Nota guardada. El encargo volvió a "En cola · Antigravity" con tus indicaciones visibles.');
      } else {
        setStatusMsg(body.outcome?.error || 'Ciclo de ajuste completado en API.');
      }
      await loadPipeline();
    } catch {
      setErrorMsg('Error de red al devolver el borrador.');
    } finally {
      setBusy(false);
    }
  }

  const candidateItems = (data?.executions ?? []).filter(
    (s) => CANDIDATE_STATES.has(s.execution.estado) && !s.execution.pausa_clave_rol,
  );
  const queueItems = (data?.executions ?? []).filter(
    (s) => QUEUE_STATES.has(s.execution.estado) || Boolean(s.execution.pausa_clave_rol),
  );
  const readyItems = (data?.executions ?? []).filter(
    (s) => READY_STATES.has(s.execution.estado) && !s.execution.pausa_clave_rol,
  );
  const archivedItems = (data?.executions ?? []).filter((s) => ARCHIVED_STATES.has(s.execution.estado));
  const publishedItems = (data?.executions ?? []).filter((s) => s.execution.estado === 'publicado');
  const operations = data?.operations ?? [];
  const concentration = data?.concentration ?? null;
  const anyQuotaWarning = (data?.quotas ?? []).some((q) => Boolean(q.warning) || q.exhausted || !q.configured);

  const radarInQueue = candidateItems.length + queueItems.filter((s) => readOrigen(s.execution.encuadre) === 'radar_diario').length;
  const radarReady = readyItems.filter((s) => readOrigen(s.execution.encuadre) === 'radar_diario').length;
  const matchesOriginFilter = (s: ExecutionSnapshot) =>
    originFilter === 'all' ? true : readOrigen(s.execution.encuadre) === originFilter;
  const visibleCandidateItems = candidateItems.filter(matchesOriginFilter);
  const visibleQueueItems = queueItems.filter(matchesOriginFilter);
  const visibleReadyItems = readyItems.filter(matchesOriginFilter);

  const effectiveTab = activeSection === 'aprobaciones'
    ? aprobacionesTab
    : activeSection === 'taller'
      ? 'cola'
      : activeSection === 'antigravity'
        ? 'operaciones'
        : activeSection === 'salud'
          ? 'salud'
          : activeSection === 'publicados'
            ? publicadosTab
            : activeTab;

  const sinHallazgosCount = archivedItems.filter((a) => a.execution.estado === 'sin_hallazgos').length;
  const conHallazgosCount = publishedItems.length + readyItems.length;
  const totalAnalyzed = sinHallazgosCount + conHallazgosCount;
  const hallazgosPct = totalAnalyzed > 0 ? Math.round((conHallazgosCount / totalAnalyzed) * 100) : 0;
  const isSelectionBiasAlert = hallazgosPct > 50;

  return (
    <section className="pipeline-shell" aria-label="Panel editorial híbrido">
      {activeSection === 'aprobaciones' && (
        <div className="admin-section-hero">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <p className="eyebrow" style={{ margin: 0 }}>Mesa de Aprobaciones Humanas · Control Editorial Soberano</p>
              <h2>{aprobacionesTab === 'candidatas' ? 'Propuestas de Radar (Candidatas)' : 'Cola de Aprobación Humana (Listos para Publicar)'}</h2>
              <p>
                {aprobacionesTab === 'candidatas'
                  ? 'Piezas detectadas y puntuadas por Tarea 1 (Radar Diario). Elegí cuáles pasan al taller de redacción o descartá sin costo.'
                  : 'Informes con borrador finalizado que superaron controles y auditoría. Revisá el libro de evidencias, verificá la cuarentena de 3h y firmá la publicación.'}
              </p>
            </div>
            <button
              type="button"
              className="secondary refresh-btn"
              disabled={loading || busy}
              onClick={() => void loadPipeline()}
            >
              {loading ? 'Actualizando…' : '↻ Actualizar'}
            </button>
          </div>
          <div className="admin-subnav-pills" role="tablist">
            <button
              type="button"
              className={aprobacionesTab === 'candidatas' ? 'is-active' : ''}
              onClick={() => setAprobacionesTab('candidatas')}
            >
              <span>📋 Propuestas de Radar</span>
              <span className="pill-counter">{candidateItems.length}</span>
            </button>
            <button
              type="button"
              className={aprobacionesTab === 'revision' ? 'is-active' : ''}
              onClick={() => setAprobacionesTab('revision')}
            >
              <span>⚖️ Cola de Aprobación Humana</span>
              <span className="pill-counter">{readyItems.length}</span>
            </button>
          </div>
        </div>
      )}

      {activeSection === 'taller' && (
        <div className="admin-section-hero">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <p className="eyebrow" style={{ margin: 0 }}>Taller de Redacción · Pipeline Híbrido</p>
              <h2>Encargos y Piezas en Proceso</h2>
              <p>
                Cargá nuevos encargos profesionales o procesá piezas aprobadas a través de las 4 etapas del pipeline. Podés copiarlas para resolver en Antigravity Mobile/PC o correr paso a paso en Vercel.
              </p>
            </div>
            <button
              type="button"
              className="secondary refresh-btn"
              disabled={loading || busy}
              onClick={() => void loadPipeline()}
            >
              {loading ? 'Actualizando…' : '↻ Actualizar'}
            </button>
          </div>
        </div>
      )}

      {activeSection === 'antigravity' && (
        <div className="admin-section-hero">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <p className="eyebrow" style={{ margin: 0 }}>Consola Operativa · Antigravity Worker & Protocolo Maestro</p>
              <h2>Estado del Worker, Cronograma y Tareas T1–T6</h2>
              <p>
                Supervisá la cadencia editorial autónoma (1/día), la regla de desaceleración automática, dispará auditorías manuales en 1 clic y copiá comandos de terminal para operar desde tu equipo.
              </p>
            </div>
            <button
              type="button"
              className="secondary refresh-btn"
              disabled={loading || busy}
              onClick={() => void loadPipeline()}
            >
              {loading ? 'Actualizando…' : '↻ Actualizar'}
            </button>
          </div>
        </div>
      )}

      {activeSection === 'salud' && (
        <div className="admin-section-hero">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <p className="eyebrow" style={{ margin: 0 }}>Vigía Editorial y Calidad · Control Constitucional</p>
              <h2>Salud del Sitio y Concentración de Medios</h2>
              <p>
                Monitoreo continuo de concentración por medio (límite del 40 % en 30 días), fe de erratas y estado de las rutas públicas.
              </p>
            </div>
            <button
              type="button"
              className="secondary refresh-btn"
              disabled={loading || busy}
              onClick={() => void loadPipeline()}
            >
              {loading ? 'Actualizando…' : '↻ Actualizar'}
            </button>
          </div>
        </div>
      )}

      {activeSection === 'publicados' && (
        <div className="admin-section-hero">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <p className="eyebrow" style={{ margin: 0 }}>Catálogo Editorial · Transparencia y Archivo</p>
              <h2>{publicadosTab === 'publicados' ? 'Informes Publicados en Vivo' : 'Archivo Histórico de Salidas Laterales'}</h2>
              <p>
                {publicadosTab === 'publicados'
                  ? 'Informes que pasaron los 14 controles y están visibles para la ciudadanía en /informes.'
                  : 'Piezas que salieron lateralmente por falta de base primaria, ausencia de hallazgos verificables o exclusión de género.'}
              </p>
            </div>
            <button
              type="button"
              className="secondary refresh-btn"
              disabled={loading || busy}
              onClick={() => void loadPipeline()}
            >
              {loading ? 'Actualizando…' : '↻ Actualizar'}
            </button>
          </div>
          <div className="admin-subnav-pills" role="tablist">
            <button
              type="button"
              className={publicadosTab === 'publicados' ? 'is-active' : ''}
              onClick={() => setPublicadosTab('publicados')}
            >
              <span>📰 Publicados en Vivo</span>
              <span className="pill-counter">{publishedItems.length}</span>
            </button>
            <button
              type="button"
              className={publicadosTab === 'archivados' ? 'is-active' : ''}
              onClick={() => setPublicadosTab('archivados')}
            >
              <span>📦 Salidas Laterales & Descartes</span>
              <span className="pill-counter">{archivedItems.length}</span>
            </button>
          </div>
        </div>
      )}

      {!activeSection && (
        <div className="panel hybrid-hero">
        <div className="pipeline-banner-top">
          <div>
            <p className="eyebrow">Consola Operativa · Antigravity + Control Humano</p>
            <h2>Sala de encargos, verificación y publicación</h2>
            <p className="source-meta">
              Cargá la noticia acá en 15 segundos sin sufrir timeouts. Procesala con tu suscripción de{' '}
              <strong>Antigravity Mobile / PC</strong> y aprobalo solo cuando pase todas las guardas documentales.
            </p>
          </div>
          <div className="pipeline-flags">
            <span className="admin-pill published"><span className="pill-dot" aria-hidden="true" />Radar + Redacción Automática</span>
            <span className="admin-pill">Crons Vercel: {data?.jobsEnabled ? 'ON' : 'OFF'}</span>
            <button
              type="button"
              className="secondary refresh-btn"
              disabled={loading || busy}
              onClick={() => void loadPipeline()}
            >
              {loading ? 'Actualizando…' : '↻ Actualizar bandeja'}
            </button>
          </div>
        </div>

        <div className="hybrid-cycle-card">
          <div className="hybrid-cycle-step">
            <div className="hybrid-step-head">
              <span className="step-index">01</span>
              <span className="admin-pill published">Tarea 1 · Radar (0–5 candidatas)</span>
            </div>
            <p>
              Releva medios curados con documento primario localizado y puntaje 0–100 sin forzar cantidad ({radarInQueue} activas).{' '}
              <strong>Espera tu selección humana</strong> en Candidatas antes de verificar o redactar.
            </p>
          </div>
          <div className="hybrid-cycle-step">
            <div className="hybrid-step-head">
              <span className="step-index">02</span>
              <span className="admin-pill approved">Tarea 2 · Verificación y Borrador (a demanda)</span>
            </div>
            <p>
              Solo procesa piezas en <strong>aprobada_por_humano</strong> o encargos tuyos y deja borradores en{' '}
              <strong>Listos para aprobar</strong> ({radarReady} de radar). Ritmo recomendado: 2–3 publicados por semana.
            </p>
          </div>
        </div>

        <div className="hybrid-kpi-grid">
          <button
            type="button"
            className={`hybrid-kpi ${activeTab === 'candidatas' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('candidatas')}
          >
            <span className="kpi-kicker">Bandeja 01</span>
            <strong>{candidateItems.length}</strong>
            <span>Candidatas / Faltantes</span>
          </button>
          <button
            type="button"
            className={`hybrid-kpi ${activeTab === 'cola' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('cola')}
          >
            <span className="kpi-kicker">Bandeja 02</span>
            <strong>{queueItems.length}</strong>
            <span>En cola (aprobadas)</span>
          </button>
          <button
            type="button"
            className={`hybrid-kpi kpi-ready ${activeTab === 'revision' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('revision')}
          >
            <span className="kpi-kicker">Bandeja 03</span>
            <strong>{readyItems.length}</strong>
            <span>Listos para aprobar</span>
          </button>
          <button
            type="button"
            className={`hybrid-kpi ${activeTab === 'operaciones' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('operaciones')}
          >
            <span className="kpi-kicker">Auditoría</span>
            <strong>{operations.length}</strong>
            <span>Operaciones T3–T6</span>
          </button>
        </div>

        {data && !data.schemaReady && (
          <div className="validator-panel error" role="alert">
            <strong>Falta aplicar migraciones en Supabase ({data.migrationPending}):</strong>
            <p>Hacé un respaldo previo (`pg_dump`) antes de aplicar `0005` y `0006`.</p>
          </div>
        )}

        {concentration && (
          <div className="hybrid-concentration-bar">
            <div className="hybrid-conc-head">
              <strong>Cupo 30 días por medio · límite {Math.round(concentration.limit * 100)} %</strong>
              <span>{concentration.totalPublished} publicados en ventana</span>
            </div>
            {concentration.warnings.length > 0 && (
              <p className="pipeline-quota-alert">{concentration.warnings.join(' · ')}</p>
            )}
            <div className="concentration-meter-grid">
              {concentration.outlets.length > 0 ? (
                concentration.outlets.map((o) => {
                  const fillWidth = Math.min(100, Math.round((o.percentage / 40) * 100));
                  return (
                    <div
                      key={o.clave}
                      className={`concentration-meter-item ${o.exceedsCap ? 'is-danger' : o.wouldExceedIfAdded ? 'is-warn' : ''}`}
                    >
                      <div className="concentration-meter-top">
                        <strong>{o.medio}</strong>
                        <span>{o.count}/{concentration.totalPublished} ({o.percentage} %)</span>
                      </div>
                      <div className="concentration-meter-track" aria-hidden="true">
                        <div className="concentration-meter-fill" style={{ width: `${fillWidth}%` }} />
                      </div>
                    </div>
                  );
                })
              ) : (
                <span className="source-meta">Sin publicaciones en los últimos {concentration.windowDays} días.</span>
              )}
            </div>
          </div>
        )}

        <details className="pipeline-details" open={anyQuotaWarning && queueItems.some((q) => Boolean(q.execution.pausa_clave_rol))}>
          <summary>Estado opcional de claves API Gemini en Vercel (solo respaldo directo)</summary>
          <p className="source-meta">
            Si usás la cola de Antigravity no consumís estas claves. Se muestran solo por si elegís el botón secundario &ldquo;Ejecutar con API&rdquo;.
          </p>
          <div className="pipeline-quota-grid">
            {(data?.quotas ?? []).map((q) => (
              <article
                key={q.rol}
                className={`pipeline-quota-card ${q.exhausted ? 'exhausted' : q.warning ? 'warning' : ''}`}
              >
                <div className="pipeline-quota-head">
                  <strong>{q.rol}</strong>
                  <span>{q.usedToday}/{q.dailyLimit} hoy</span>
                </div>
                <small>{q.model}</small>
                <small>{q.configured ? `${q.envVar} OK` : `Falta ${q.envVar}`}</small>
              </article>
            ))}
          </div>
        </details>
      </div>
      )}

      {(activeSection === 'taller' || !activeSection) && (
      <form className="panel pipeline-form" onSubmit={(e) => void handleEnqueueHybrid(e)}>
        <div className="hybrid-form-head">
          <div>
            <h3>Nuevo encargo profesional</h3>
            <p className="source-meta">
              Definí qué pieza querés auditar y qué ángulos priorizar para conseguir la nota ideal.
            </p>
          </div>
        </div>

        <div className="pipeline-form-grid">
          <div className="pipeline-field">
            <label htmlFor="pl-url">URL de la pieza periodística *</label>
            <input
              id="pl-url"
              type="url"
              required
              placeholder="https://www.lanacion.com.ar/..."
              value={urlPieza}
              onChange={(e) => setUrlPieza(e.target.value)}
            />
          </div>
          <div className="pipeline-field">
            <label htmlFor="pl-medio">Medio curado *</label>
            <select id="pl-medio" value={medio} onChange={(e) => setMedio(e.target.value)}>
              {(data?.curatedOutlets ?? []).map((o) => (
                <option key={o.slug} value={o.name}>
                  {o.name} ({o.host})
                </option>
              ))}
            </select>
          </div>
          <div className="pipeline-field">
            <label htmlFor="pl-fecha">Fecha publicación según medio *</label>
            <input
              id="pl-fecha"
              type="date"
              required
              value={publicadoSegunMedio}
              onChange={(e) => setPublicadoSegunMedio(e.target.value)}
            />
          </div>
          <div className="pipeline-field">
            <label htmlFor="pl-prioridad">Prioridad</label>
            <select
              id="pl-prioridad"
              value={prioridad}
              onChange={(e) => setPrioridad(e.target.value === 'alta' ? 'alta' : 'normal')}
            >
              <option value="normal">Normal</option>
              <option value="alta">Alta (primero en cola)</option>
            </select>
          </div>
        </div>

        <div className="pipeline-field">
          <label htmlFor="pl-titular">Titular exacto o sospecha inicial (opcional)</label>
          <input
            id="pl-titular"
            type="text"
            maxLength={240}
            placeholder="Titular literal o qué contradicción viste en la nota"
            value={titularOrientativo}
            onChange={(e) => setTitularOrientativo(e.target.value)}
          />
        </div>

        <div className="pipeline-field">
          <label>Enfoque profesional de auditoría (seleccioná uno o varios)</label>
          <div className="hybrid-enfoque-grid" role="group" aria-label="Enfoque profesional de auditoría">
            {PROFESSIONAL_FOCUS_OPTIONS.map((opt) => {
              const selected = enfoqueSelected.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={selected}
                  className={`hybrid-focus-chip ${selected ? 'selected' : ''}`}
                  onClick={() => toggleEnfoque(opt)}
                >
                  {selected ? '✓ ' : '+ '}
                  {opt}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pipeline-field">
          <label htmlFor="pl-obs">Observaciones del editor (una por línea · guían a Antigravity)</label>
          <textarea
            id="pl-obs"
            rows={3}
            placeholder={'Ej.: La nota presenta como recorte definitivo algo que el decreto fija como meta trimestral.\nContrastá con el anexo oficial del Ministerio.'}
            value={observacionesRaw}
            onChange={(e) => setObservacionesRaw(e.target.value)}
          />
        </div>

        <details className="pipeline-details">
          <summary>Fuente primaria / declarativa y cita breve (opcional · si lo dejás vacío, Antigravity la busca por vos)</summary>
          <div className="pipeline-form-grid">
            <div className="pipeline-field">
              <label htmlFor="pl-fuente-clase">Jerarquía de la fuente (Sección 3)</label>
              <select
                id="pl-fuente-clase"
                value={fuenteClase}
                onChange={(e) =>
                  setFuenteClase(e.target.value === 'fuente_declarativa' ? 'fuente_declarativa' : 'fuente_primaria')
                }
              >
                <option value="fuente_primaria">fuente_primaria (norma original, fallo o informe técnico)</option>
                <option value="fuente_declarativa">fuente_declarativa (comunicado oficial; no reemplaza la norma)</option>
              </select>
            </div>
            <div className="pipeline-field">
              <label htmlFor="pl-fuente-url">URL fuente oficial (si ya la tenés)</label>
              <input
                id="pl-fuente-url"
                type="url"
                placeholder="https://www.boletinoficial.gob.ar/..."
                value={fuenteUrl}
                onChange={(e) => setFuenteUrl(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pl-fuente-org">Organismo oficial</label>
              <input
                id="pl-fuente-org"
                type="text"
                placeholder="Ej. Boletín Oficial / INDEC / Ministerio de Salud"
                value={fuenteOrganismo}
                onChange={(e) => setFuenteOrganismo(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pl-fuente-fecha">Fecha del documento</label>
              <input
                id="pl-fuente-fecha"
                type="date"
                value={fuenteFecha}
                onChange={(e) => setFuenteFecha(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pl-fuente-rev">Revisada por (nombre humano)</label>
              <input
                id="pl-fuente-rev"
                type="text"
                placeholder="Nombre y apellido"
                value={fuenteRevisor}
                onChange={(e) => setFuenteRevisor(e.target.value)}
              />
            </div>
          </div>
          <div className="pipeline-form-grid">
            <div className="pipeline-field">
              <label htmlFor="pl-cita">Cita textual breve (&lt;= 15 palabras)</label>
              <input
                id="pl-cita"
                type="text"
                placeholder="Cita exacta corta de la pieza o documento"
                value={citaTexto}
                onChange={(e) => setCitaTexto(e.target.value)}
              />
            </div>
            <div className="pipeline-field">
              <label htmlFor="pl-cita-url">URL donde figura esa cita</label>
              <input
                id="pl-cita-url"
                type="url"
                placeholder="Por defecto usa la URL de la nota"
                value={citaUrl}
                onChange={(e) => setCitaUrl(e.target.value)}
              />
            </div>
          </div>
        </details>

        <div className="admin-actions">
          <button type="submit" className="publish" disabled={busy || !data?.schemaReady}>
            {busy ? 'Guardando…' : 'Guardar en cola (procesar con Antigravity)'}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy || !data?.schemaReady}
            onClick={() => void handleRunApiPipeline()}
          >
            Ejecutar ahora con API Gemini (Vercel)
          </button>
        </div>
      </form>
      )}

      {statusMsg && <p className="admin-status" role="status">{statusMsg}</p>}
      {errorMsg && <p className="admin-error" role="alert">{errorMsg}</p>}

      {!activeSection && (
      <nav className="pipeline-tabs hybrid-tabs-6" aria-label="Bandejas del sistema editorial">
        <button
          type="button"
          className={activeTab === 'candidatas' ? 'active' : ''}
          onClick={() => setActiveTab('candidatas')}
        >
          Candidatas ({candidateItems.length})
        </button>
        <button
          type="button"
          className={activeTab === 'cola' ? 'active' : ''}
          onClick={() => setActiveTab('cola')}
        >
          En cola ({queueItems.length})
        </button>
        <button
          type="button"
          className={activeTab === 'revision' ? 'active' : ''}
          onClick={() => setActiveTab('revision')}
        >
          Listos ({readyItems.length})
        </button>
        <button
          type="button"
          className={activeTab === 'archivados' ? 'active' : ''}
          onClick={() => setActiveTab('archivados')}
        >
          Archivados ({archivedItems.length})
        </button>
        <button
          type="button"
          className={activeTab === 'operaciones' ? 'active' : ''}
          onClick={() => setActiveTab('operaciones')}
        >
          Operaciones ({operations.length})
        </button>
        <button
          type="button"
          className={activeTab === 'publicados' ? 'active' : ''}
          onClick={() => setActiveTab('publicados')}
        >
          Publicados ({publishedItems.length})
        </button>
      </nav>
      )}

      {activeSection === 'antigravity' && (
        <div className="worker-console-grid">
          <div className="worker-status-grid">
            <div className="worker-status-card ok">
              <span className="worker-status-kicker">Ritmo Vigente · Fase 16</span>
              <span className="worker-status-value">1 informe / día</span>
              <p className="worker-status-detail">
                Publicación estándar. Subida a 2/día (12:00 y 18:00 ART) requiere 0 correcciones en 7 días y confirmación humana. Nunca de madrugada.
              </p>
            </div>
            <div className="worker-status-card ok">
              <span className="worker-status-kicker">Desaceleración Automática</span>
              <span className="worker-status-value">Regla Activa</span>
              <p className="worker-status-detail">
                Si se registra &gt; 1 corrección o cualquier error de gravedad alta en 7 días, el ritmo baja a 1/día automáticamente.
              </p>
            </div>
            <div className={`worker-status-card ${isSelectionBiasAlert ? 'alert' : 'ok'}`}>
              <span className="worker-status-kicker">Sesgo de Selección</span>
              <span className="worker-status-value">{hallazgosPct} % Críticos</span>
              <p className="worker-status-detail">
                {isSelectionBiasAlert
                  ? '⚠️ ALERTA DE SESGO DE SELECCIÓN: > 50 % de las piezas analizadas son críticas. Se exige equilibrar con piezas consistentes.'
                  : '✓ Proporción equilibrada (≤ 50 % con hallazgos críticos). Muestreo consistente.'}
              </p>
            </div>
            <div className="worker-status-card">
              <span className="worker-status-kicker">Operaciones Guardadas</span>
              <span className="worker-status-value">{operations.length} reportes</span>
              <p className="worker-status-detail">
                Auditorías T3, T4, T5 y T6 persistidas en Supabase sin modificar publicaciones.
              </p>
            </div>
          </div>

          <div className="panel">
            <h3 style={{ margin: '0 0 10px', font: '700 18px/1.25 var(--serif)' }}>
              Cronograma Oficial de Tareas Programadas (Protocolo Maestro)
            </h3>
            <div className="worker-cron-table-wrap">
              <table className="worker-cron-table">
                <thead>
                  <tr>
                    <th>Tarea</th>
                    <th>Horario (ART)</th>
                    <th>Frecuencia</th>
                    <th>Objetivo</th>
                    <th>Comando CLI</th>
                  </tr>
                </thead>
                <tbody>
                  {SCHEDULED_TASKS_INFO.map((task) => (
                    <tr key={task.id}>
                      <td><strong>{task.nombre}</strong></td>
                      <td><code>{task.horario}</code></td>
                      <td>{task.frecuencia}</td>
                      <td>{task.objetivo}</td>
                      <td>
                        <button
                          type="button"
                          className="worker-cli-btn"
                          onClick={() => copyCli(task.comando, task.id)}
                        >
                          {cliCopied === task.id ? '✓ Copiado' : 'Copiar'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <h3 style={{ margin: '0 0 6px', font: '700 18px/1.25 var(--serif)' }}>
              Disparadores Manuales de Operaciones (Tareas T3–T6 en 1 Clic)
            </h3>
            <p className="source-meta" style={{ margin: '0 0 12px' }}>
              Ejecutan auditorías de solo lectura y guardan el resultado en <code>editorial_operaciones</code> para tu revisión humana. No alteran ningún informe público.
            </p>
            <div className="admin-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleRunOperation('site_health')}
              >
                Tarea 3 · Salud del sitio
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleRunOperation('vigia')}
              >
                Tarea 4 · Vigía de correcciones 30d
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleRunOperation('balance')}
              >
                Tarea 5 · Equilibrio y métricas
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleRunOperation('weekly_draft')}
              >
                Tarea 6 · Borrador resumen semanal
              </button>
            </div>
          </div>

          <div className="panel">
            <h3 style={{ margin: '0 0 6px', font: '700 18px/1.25 var(--serif)' }}>
              Comandos de Terminal para Antigravity Worker (Cheat-Sheet)
            </h3>
            <p className="source-meta" style={{ margin: '0 0 12px' }}>
              Ejecutá estos comandos desde tu terminal o Antigravity Mobile para operar el protocolo maestro sin consumir API de Vercel.
            </p>
            <div className="worker-cli-grid">
              {CLI_CHEAT_SHEET.map((item) => (
                <div key={item.key} className="worker-cli-block">
                  <div>
                    <div style={{ fontSize: 11, color: '#9c978b', textTransform: 'uppercase', marginBottom: 2 }}>{item.label}</div>
                    <code>{item.cmd}</code>
                  </div>
                  <button
                    type="button"
                    className="worker-cli-btn"
                    onClick={() => copyCli(item.cmd, item.key)}
                  >
                    {cliCopied === item.key ? '✓ Copiado' : 'Copiar'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <details className="pipeline-details" open={anyQuotaWarning}>
            <summary>Estado de claves API Gemini en Vercel (solo respaldo directo)</summary>
            <p className="source-meta">
              Si usás la cola de Antigravity no consumís estas claves. Se muestran solo por si elegís el botón secundario &ldquo;Ejecutar con API&rdquo;.
            </p>
            <div className="pipeline-quota-grid">
              {(data?.quotas ?? []).map((q) => (
                <article
                  key={q.rol}
                  className={`pipeline-quota-card ${q.exhausted ? 'exhausted' : q.warning ? 'warning' : ''}`}
                >
                  <div className="pipeline-quota-head">
                    <strong>{q.rol}</strong>
                    <span>{q.usedToday}/{q.dailyLimit} hoy</span>
                  </div>
                  <small>{q.model}</small>
                  <small>{q.configured ? `${q.envVar} OK` : `Falta ${q.envVar}`}</small>
                </article>
              ))}
            </div>
          </details>

          <div className="panel">
            <h3 style={{ margin: '0 0 12px', font: '700 18px/1.25 var(--serif)' }}>
              Registro de Operaciones Guardadas ({operations.length})
            </h3>
            {operations.length === 0 ? (
              <p>No hay reportes operativos guardados todavía.</p>
            ) : (
              operations.map((op) => (
                <article key={op.id} className="panel pipeline-card" style={{ marginBottom: 12 }}>
                  <div className="admin-pill-row">
                    <span className="admin-pill formato">{op.tipo}</span>
                    <span className={`admin-pill ${op.estado === 'aprobado' ? 'approved' : op.estado === 'descartado' ? 'rejected' : 'pending'}`}>
                      {op.estado}
                    </span>
                    <span className="source-meta">{op.creado_en.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <h4 style={{ margin: '4px 0', font: '700 16px/1.2 var(--serif)' }}>{op.titulo}</h4>
                  {op.resumen && <p style={{ fontSize: 13.5, margin: '4px 0 8px' }}>{op.resumen}</p>}
                  <details className="pipeline-details">
                    <summary>Ver detalle completo JSON</summary>
                    <pre style={{ overflowX: 'auto', fontSize: 12, margin: 0 }}>{JSON.stringify(op.payload, null, 2)}</pre>
                  </details>
                  {op.estado === 'pendiente_humano' && (
                    <div className="admin-actions" style={{ marginTop: 8 }}>
                      <button type="button" className="publish" disabled={busy} onClick={() => void handleDecideOperation(op.id, 'aprobado')}>
                        Marcar revisado ({defaultOwner})
                      </button>
                      <button type="button" className="danger" disabled={busy} onClick={() => void handleDecideOperation(op.id, 'descartado')}>
                        Descartar
                      </button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {activeSection === 'salud' && (
        <div style={{ display: 'grid', gap: 16 }}>
          {concentration && (
            <div className="panel hybrid-concentration-bar">
              <div className="hybrid-conc-head">
                <strong>Cupo 30 días por medio · límite {Math.round(concentration.limit * 100)} %</strong>
                <span>{concentration.totalPublished} publicados en ventana</span>
              </div>
              {concentration.warnings.length > 0 && (
                <p className="pipeline-quota-alert">{concentration.warnings.join(' · ')}</p>
              )}
              <div className="concentration-meter-grid">
                {concentration.outlets.length > 0 ? (
                  concentration.outlets.map((o) => {
                    const fillWidth = Math.min(100, Math.round((o.percentage / 40) * 100));
                    return (
                      <div
                        key={o.clave}
                        className={`concentration-meter-item ${o.exceedsCap ? 'is-danger' : o.wouldExceedIfAdded ? 'is-warn' : ''}`}
                      >
                        <div className="concentration-meter-top">
                          <strong>{o.medio}</strong>
                          <span>{o.count}/{concentration.totalPublished} ({o.percentage} %)</span>
                        </div>
                        <div className="concentration-meter-track" aria-hidden="true">
                          <div className="concentration-meter-fill" style={{ width: `${fillWidth}%` }} />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <span className="source-meta">Sin publicaciones en los últimos {concentration.windowDays} días.</span>
                )}
              </div>
            </div>
          )}

          <div className="panel">
            <h3 style={{ margin: '0 0 8px', font: '700 18px/1.25 var(--serif)' }}>Auditoría y Fe de Erratas (Vigía)</h3>
            <p className="source-meta" style={{ margin: '0 0 12px' }}>
              El Vigía inspecciona fe de erratas en medios auditados. Si se detecta más de 1 corrección en 7 días o cualquier error con gravedad alta, se dispara la bajada automática a 1 informe/día hasta que el Editor General confirme la subida.
            </p>
            <div className="admin-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleRunOperation('vigia')}
              >
                Ejecutar Tarea 4 · Vigía de correcciones ahora
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleRunOperation('site_health')}
              >
                Ejecutar Tarea 3 · Salud del sitio ahora
              </button>
            </div>
          </div>
        </div>
      )}

      {loading && <p className="panel">Cargando estado del sistema híbrido…</p>}

      {(effectiveTab === 'candidatas' || effectiveTab === 'cola' || effectiveTab === 'revision') && (activeSection === 'aprobaciones' || activeSection === 'taller' || !activeSection) && (
        <div className="hybrid-filter-row" role="group" aria-label="Filtrar por origen">
          <span className="source-meta">Origen:</span>
          <button
            type="button"
            className={`hybrid-focus-chip ${originFilter === 'all' ? 'selected' : ''}`}
            onClick={() => setOriginFilter('all')}
          >
            Todas
          </button>
          <button
            type="button"
            className={`hybrid-focus-chip ${originFilter === 'radar_diario' ? 'selected' : ''}`}
            onClick={() => setOriginFilter('radar_diario')}
          >
            Radar Diario
          </button>
          <button
            type="button"
            className={`hybrid-focus-chip ${originFilter === 'manual' ? 'selected' : ''}`}
            onClick={() => setOriginFilter('manual')}
          >
            Encargos manuales
          </button>
        </div>
      )}

      {(effectiveTab === 'candidatas') && (activeSection === 'aprobaciones' || !activeSection) && (
        <div className="pipeline-card-list">
          {visibleCandidateItems.length === 0 ? (
            <p className="panel">
              No hay candidatas pendientes de tu selección ni piezas en espera de URL primaria. Cuando el Radar Diario proponga de 0 a 5 piezas, aparecerán acá para que apruebes cuáles pasan a Tarea 2.
            </p>
          ) : (
            visibleCandidateItems.map((snap) => {
              const ex = snap.execution;
              const radarScore = ex.puntaje_radar;
              const isMissingUrl = ex.estado === 'fuente_no_localizada';
              const origen = readOrigen(ex.encuadre);
              const loteFecha = readLoteFecha(ex.encuadre);
              return (
                <article key={ex.id} className="panel pipeline-card">
                  <div className="admin-pill-row">
                    <span className={`admin-pill ${isMissingUrl ? 'rejected' : 'pending'}`}>
                      {STATE_LABELS[ex.estado] ?? ex.estado}
                    </span>
                    {origen === 'radar_diario' && (
                      <span className="admin-pill published">
                        Radar{loteFecha ? ` · ${loteFecha}` : ''}
                      </span>
                    )}
                    {radarScore && <span className="admin-pill approved">Puntaje {radarScore.total}/100</span>}
                    {ex.genero && <span className="admin-pill formato">{ex.genero}</span>}
                  </div>

                  <h3>{ex.titular_pieza || `${ex.medio} · Candidata`}</h3>
                  <p className="source-meta">
                    {ex.medio} · Publicado según medio: <code>{ex.publicado_segun_medio}</code> ·{' '}
                    Vista: <code>{(ex.version_vista ?? ex.visto_por_sistema).slice(0, 16).replace('T', ' ')}</code> ·{' '}
                    <a href={ex.url_canonica} target="_blank" rel="noreferrer noopener">Abrir pieza original</a>
                  </p>

                  {ex.hipotesis_neutral && (
                    <div className="hybrid-radar-note">
                      <strong>Hipótesis neutral a verificar:</strong> {ex.hipotesis_neutral}
                    </div>
                  )}

                  {radarScore && (
                    <div className="radar-score-strip" aria-label="Desglose de puntaje radar">
                      <div className="radar-score-cell">
                        <span>Verificabilidad</span>
                        <strong>{radarScore.verificabilidad}/30</strong>
                      </div>
                      <div className="radar-score-cell">
                        <span>Relevancia</span>
                        <strong>{radarScore.relevancia_publica}/25</strong>
                      </div>
                      <div className="radar-score-cell">
                        <span>Contraste</span>
                        <strong>{radarScore.riqueza_contraste}/20</strong>
                      </div>
                      <div className="radar-score-cell">
                        <span>Novedad</span>
                        <strong>{radarScore.novedad}/15</strong>
                      </div>
                      <div className="radar-score-cell">
                        <span>Equilibrio</span>
                        <strong>{radarScore.equilibrio}/10</strong>
                      </div>
                    </div>
                  )}

                  {snap.afirmaciones.length > 0 && (
                    <div className="pipeline-notes-box">
                      <strong>Afirmaciones verificables detectadas ({snap.afirmaciones.length}):</strong>
                      <ul>
                        {snap.afirmaciones.map((a) => (
                          <li key={a.id}>
                            <strong>{a.id} ({a.tipo}):</strong> {a.texto}{' '}
                            {a.verificable_con ? <small>— Verificar con: {a.verificable_con}</small> : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {Array.isArray(ex.riesgos) && ex.riesgos.length > 0 && (
                    <p className="source-meta"><strong>Riesgos:</strong> {ex.riesgos.join(' · ')}</p>
                  )}

                  {ex.fuentes_editor.length > 0 && (
                    <p className="source-meta">
                      <strong>Documento primario localizado:</strong>{' '}
                      {ex.fuentes_editor.map((f, idx) => (
                        <span key={idx}>
                          {idx > 0 ? ' · ' : ''}
                          <a href={f.url} target="_blank" rel="noreferrer noopener">{f.organismo} ({f.clase})</a>
                        </span>
                      ))}
                    </p>
                  )}

                  {isMissingUrl ? (
                    <div className="pipeline-decision-box">
                      <p className="pipeline-quota-alert">
                        <strong>Fuente primaria no localizada automáticamente:</strong> aportá la URL oficial para pasar a <code>aprobada_por_humano</code> (no se archivó).
                      </p>
                      <div className="pipeline-form-grid">
                        <input
                          type="url"
                          placeholder="https://www.boletinoficial.gob.ar/..."
                          value={missingSourceUrlById[ex.id] ?? ''}
                          onChange={(e) => setMissingSourceUrlById((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                        />
                        <input
                          type="text"
                          placeholder="Organismo oficial (ej. Boletín Oficial / INDEC)"
                          value={missingSourceOrgById[ex.id] ?? ''}
                          onChange={(e) => setMissingSourceOrgById((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                        />
                      </div>
                      <div className="admin-actions">
                        <button type="button" className="publish" disabled={busy} onClick={() => void handleProvideMissingSource(ex.id)}>
                          Adjuntar fuente y aprobar p/ Tarea 2
                        </button>
                        <button type="button" className="danger" disabled={busy} onClick={() => void handleArchiveAction(ex.id, 'discard')}>
                          Descartar definitivamente
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="hybrid-inline-annotate">
                        <input
                          type="text"
                          aria-label="Agregar indicación antes de aprobar"
                          placeholder="Agregar indicación u observación antes de aprobarla…"
                          value={inlineObsById[ex.id] ?? ''}
                          onChange={(e) => setInlineObsById((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => void handleAddInlineObservation(ex.id)}
                        >
                          Guardar indicación
                        </button>
                      </div>
                      <div className="admin-actions">
                        <button type="button" className="publish" disabled={busy} onClick={() => void handleApproveCandidate(ex.id)}>
                          Aprobar candidata para Tarea 2 (sin publicar)
                        </button>
                        <button type="button" className="danger" disabled={busy} onClick={() => void handleArchiveAction(ex.id, 'discard')}>
                          Descartar candidata
                        </button>
                      </div>
                    </>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {(effectiveTab === 'cola') && (activeSection === 'taller' || !activeSection) && (
        <div className="pipeline-card-list">
          {visibleQueueItems.length === 0 ? (
            <p className="panel">
              No hay encargos esperando en esta vista. Cuando la Tarea 1 (Radar Diario) corra o cuando guardes un encargo manual arriba, aparecerán acá.
            </p>
          ) : (
            visibleQueueItems.map((snap) => {
              const ex = snap.execution;
              const enfoque = readEnfoque(ex.encuadre);
              const isHigh = readPrioridad(ex.encuadre) === 'alta';
              const origen = readOrigen(ex.encuadre);
              const loteFecha = readLoteFecha(ex.encuadre);
              const motivoSeleccion = readMotivoSeleccion(ex.encuadre);
              const isPaused = Boolean(ex.pausa_clave_rol);
              const promptPreview = buildAntigravityPrompt(snap);

              return (
                <article key={ex.id} className="panel pipeline-card">
                  <div className="admin-pill-row">
                    <span className={`admin-pill ${isPaused ? 'rejected' : 'pending'}`}>
                      {STATE_LABELS[ex.estado] ?? ex.estado}
                    </span>
                    {origen === 'radar_diario' && (
                      <span className="admin-pill published">
                        Radar Diario{loteFecha ? ` · ${loteFecha}` : ''}
                      </span>
                    )}
                    {isHigh && <span className="admin-pill rejected">Prioridad alta</span>}
                    {ex.genero && <span className="admin-pill formato">{ex.genero}</span>}
                    {isPaused && <span className="admin-pill rejected">Pausa API: {ex.pausa_clave_rol}</span>}
                  </div>

                  <h3>{ex.titular_pieza || `${ex.medio} · Encargo en cola`}</h3>
                  <p className="source-meta">
                    ID: <code>{ex.id}</code> · {ex.medio} · Publicado según medio: <code>{ex.publicado_segun_medio}</code> ·{' '}
                    <a href={ex.url_canonica} target="_blank" rel="noreferrer noopener">Abrir pieza original</a>
                  </p>

                  {motivoSeleccion && (
                    <div className="hybrid-radar-note">
                      <strong>Por qué la seleccionó el Radar Diario:</strong> {motivoSeleccion}
                    </div>
                  )}

                  {enfoque.length > 0 && (
                    <div className="hybrid-chip-row">
                      {enfoque.map((e) => (
                        <span key={e} className="admin-pill">{e}</span>
                      ))}
                    </div>
                  )}

                  {ex.observaciones_editor.length > 0 && (
                    <div className="pipeline-notes-box">
                      <strong>Indicaciones para la Tarea 2:</strong>
                      <ul>
                        {ex.observaciones_editor.map((obs, idx) => (
                          <li key={idx}>{obs}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="hybrid-inline-annotate">
                    <input
                      type="text"
                      aria-label="Agregar indicación para la Tarea 2"
                      placeholder="Agregar indicación u observación antes de que redacte Tarea 2…"
                      value={inlineObsById[ex.id] ?? ''}
                      onChange={(e) => setInlineObsById((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                    />
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => void handleAddInlineObservation(ex.id)}
                    >
                      Guardar indicación
                    </button>
                  </div>

                  {ex.fuentes_editor.length > 0 && (
                    <p className="source-meta">
                      <strong>Fuentes adjuntadas:</strong>{' '}
                      {ex.fuentes_editor.map((f, idx) => (
                        <span key={idx}>
                          {idx > 0 ? ' · ' : ''}
                          <a href={f.url} target="_blank" rel="noreferrer noopener">{f.organismo}</a>
                        </span>
                      ))}
                    </p>
                  )}

                  {snap.notas_humanas.length > 0 && (
                    <div className="validator-panel warning">
                      <strong>Notas humanas pendientes (obligatorias para Antigravity):</strong>
                      <ul>
                        {snap.notas_humanas.map((n) => (
                          <li key={n.id}>[{n.decision}] {n.autor}: {n.nota}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {ex.pausa_motivo && (
                    <p className="pipeline-quota-alert">
                      <strong>Detalle API:</strong> {ex.pausa_motivo} (Podés procesarlo con Antigravity directamente).
                    </p>
                  )}

                  <div className="admin-actions">
                    <button
                      type="button"
                      className="publish"
                      onClick={() => void handleCopyPrompt(snap)}
                    >
                      {copiedId === ex.id ? '✓ Prompt copiado para Antigravity' : 'Copiar encargo para Antigravity Mobile'}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => void handleResumeExecution(ex.id, ex.estado)}
                    >
                      Procesar con API Vercel
                    </button>
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() => void handleArchiveAction(ex.id, 'discard')}
                    >
                      Descartar
                    </button>
                  </div>

                  {showPromptId === ex.id && (
                    <div className="pipeline-field">
                      <label htmlFor={`prompt-${ex.id}`}>Encargo listo para pegar en Antigravity Mobile / PC</label>
                      <textarea
                        id={`prompt-${ex.id}`}
                        readOnly
                        rows={7}
                        value={promptPreview}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {(effectiveTab === 'revision') && (activeSection === 'aprobaciones' || !activeSection) && (
        <div className="pipeline-card-list">
          {visibleReadyItems.length === 0 ? (
            <p className="panel">
              No hay borradores esperando aprobación en esta vista. Cuando la Tarea 2 o Antigravity validen un borrador, aparecerá acá listo para publicar.
            </p>
          ) : (
            visibleReadyItems.map((snap) => {
              const ex = snap.execution;
              const origen = readOrigen(ex.encuadre);
              const loteFecha = readLoteFecha(ex.encuadre);
              const latestDraft = snap.borradores[snap.borradores.length - 1];
              const latestAudit = snap.auditorias[snap.auditorias.length - 1];
              const libro = snap.controles?.libro ?? [];
              const hallazgos = snap.controles?.hallazgos ?? [];
              const fuentes = snap.controles?.fuentes ?? [];
              const hasValidLibro = libro.some((l) => l.validado_en_codigo);
              const hasValidHallazgo = hallazgos.some((h) => h.validado_en_codigo);
              const hasPrimaria200 = fuentes.some((f) => f.clase === 'fuente_primaria' && f.http_status === 200);
              const auditOk = latestAudit?.veredicto === 'aprobado';
              const enc = (ex.encuadre && typeof ex.encuadre === 'object' ? ex.encuadre : {}) as Record<string, unknown>;
              const ficha = (enc.ficha_aprobacion && typeof enc.ficha_aprobacion === 'object'
                ? enc.ficha_aprobacion
                : null) as {
                hallazgo_y_prueba?: string;
                tres_sensibles?: Array<{ dato_o_cita: string; fuente_url: string; ubicacion: string }>;
                resumen_14_pruebas?: string;
                resumen_10_pruebas?: string;
                mejor_objecion_y_respuesta?: string;
                no_verificado?: string;
                confianza_global?: { nivel: 'alto' | 'medio' | 'bajo'; motivo: string };
                riesgo_reputacional_y_legal?: string;
              } | null;
              const pruebasRobustez = (enc.pruebas_robustez && typeof enc.pruebas_robustez === 'object'
                ? enc.pruebas_robustez
                : null) as Record<string, { resultado: string; evidencia: string }> | null;
              const replicacionCiega = (enc.replicacion_ciega && typeof enc.replicacion_ciega === 'object'
                ? enc.replicacion_ciega
                : null) as { ejecutada?: boolean; coincidencia_total?: boolean; discrepancias_resueltas?: string } | null;
              const hipotesisRivales = Array.isArray(enc.hipotesis_rivales)
                ? (enc.hipotesis_rivales as Array<{ hipotesis: string; evidencia_descarte: string; descartada: boolean }>)
                : [];
              const pruebaSimetria = (enc.prueba_simetria && typeof enc.prueba_simetria === 'object'
                ? enc.prueba_simetria
                : null) as { aplicada?: boolean; nota?: string } | null;
              const tesisFalsable = (enc.tesis_falsable && typeof enc.tesis_falsable === 'object'
                ? enc.tesis_falsable
                : null) as { tesis?: string; dato_que_la_refutaria?: string } | null;
              const tablaContraste = Array.isArray(enc.tabla_contraste)
                ? (enc.tabla_contraste as Array<{ afirmacion: string; documento: string; estado: string }>)
                : [];
              const borradorFinalizadoEn =
                typeof enc.borrador_finalizado_en === 'string' ? enc.borrador_finalizado_en : null;
              const cuarentenaVenceEn =
                typeof enc.cuarentena_vence_en === 'string' ? enc.cuarentena_vence_en : null;
              const cuarentenaCumplida = cuarentenaVenceEn
                ? Date.now() >= Date.parse(cuarentenaVenceEn)
                : true;
              const isFicha7 = Boolean(ficha?.confianza_global && ficha?.riesgo_reputacional_y_legal);
              const hasFichaCompleta = Boolean(
                ficha?.hallazgo_y_prueba
                && Array.isArray(ficha.tres_sensibles)
                && ficha.tres_sensibles.length > 0
                && (ficha.resumen_14_pruebas || ficha.resumen_10_pruebas)
                && ficha.mejor_objecion_y_respuesta
                && ficha.no_verificado
                && (enc.protocolo_maestro !== true || isFicha7),
              );
              const canApprove = Boolean(latestDraft && auditOk && hasValidLibro && hasValidHallazgo && hasPrimaria200);

              return (
                <article key={ex.id} className="panel pipeline-card">
                  <div className="admin-pill-row">
                    <span className={`admin-pill ${ex.estado === 'pendiente_humano' ? 'approved' : 'pending'}`}>
                      {STATE_LABELS[ex.estado] ?? ex.estado}
                    </span>
                    {origen === 'radar_diario' && (
                      <span className="admin-pill published">
                        Radar Diario{loteFecha ? ` · ${loteFecha}` : ''}
                      </span>
                    )}
                    {latestDraft && <span className="admin-pill formato">{latestDraft.formato}</span>}
                    {ex.genero && <span className="admin-pill formato">{ex.genero}</span>}
                    <span className="admin-pill">Ciclo {ex.ciclos}/3</span>
                    {latestDraft?.modelo.includes('antigravity') && (
                      <span className="admin-pill published">Generado con Antigravity</span>
                    )}
                  </div>

                  <h3>{latestDraft?.titulo || ex.titular_pieza || ex.medio}</h3>
                  <p className="source-meta">
                    Medio analizado: <strong>{ex.medio}</strong> · Publicado según medio:{' '}
                    <code>{ex.publicado_segun_medio}</code> · Visto por sistema:{' '}
                    <code>{ex.visto_por_sistema.slice(0, 10)}</code> ·{' '}
                    <a href={ex.url_canonica} target="_blank" rel="noreferrer noopener">URL pieza</a>
                  </p>

                  <div className="hybrid-chip-row">
                    <span className={`admin-pill ${hasValidLibro ? 'approved' : 'rejected'}`}>
                      {hasValidLibro ? '✓' : '✗'} Libro validado
                    </span>
                    <span className={`admin-pill ${hasValidHallazgo ? 'approved' : 'rejected'}`}>
                      {hasValidHallazgo ? '✓' : '✗'} Hallazgos contrastados
                    </span>
                    <span className={`admin-pill ${hasPrimaria200 ? 'approved' : 'rejected'}`}>
                      {hasPrimaria200 ? '✓' : '✗'} Fuente primaria HTTP 200
                    </span>
                    <span className={`admin-pill ${auditOk ? 'approved' : 'rejected'}`}>
                      {auditOk ? '✓' : '✗'} Auditoría &gt;= 8
                    </span>
                    {ficha && (
                      <span className={`admin-pill ${hasFichaCompleta ? 'approved' : 'rejected'}`}>
                        {hasFichaCompleta ? '✓' : '✗'} Ficha {isFicha7 ? '7 puntos' : '5 puntos'}
                      </span>
                    )}
                    {ficha?.confianza_global && (
                      <span className={`admin-pill ${ficha.confianza_global.nivel === 'alto' ? 'approved' : ficha.confianza_global.nivel === 'bajo' ? 'rejected' : 'pending'}`}>
                        Confianza: {ficha.confianza_global.nivel}
                      </span>
                    )}
                    {cuarentenaVenceEn && (
                      <span className={`admin-pill ${cuarentenaCumplida ? 'approved' : 'pending'}`}>
                        {cuarentenaCumplida
                          ? '✓ Cuarentena 3 h cumplida'
                          : `⏳ Cuarentena 3 h hasta ${cuarentenaVenceEn.slice(11, 16)} UTC`}
                      </span>
                    )}
                  </div>

                  <div
                    className={`quarantine-strip ${cuarentenaCumplida ? 'ready' : 'active'}`}
                    role="status"
                  >
                    <span>
                      {cuarentenaCumplida
                        ? '✓ Cuarentena de 3h superada · Aprobación habilitada para firma humana'
                        : `⏳ Cuarentena preventiva activa (${cuarentenaVenceEn ? `vence: ${cuarentenaVenceEn.slice(11, 16)} UTC / ART -3` : 'en curso'})`}
                    </span>
                  </div>

                  {ex.motivo_cierre && <p className="admin-error">{ex.motivo_cierre}</p>}

                  {ficha && (
                    <div className="pipeline-audit-box" style={{ marginTop: 12 }}>
                      <div className="pipeline-audit-head">
                        <strong>Ficha de aprobación (Fase 12 · {isFicha7 ? '7 puntos' : '5 puntos'})</strong>
                        {borradorFinalizadoEn && (
                          <small>
                            Borrador listo: <code>{borradorFinalizadoEn.slice(0, 16).replace('T', ' ')} UTC</code> · Reabrí pieza y documento antes de publicar
                          </small>
                        )}
                      </div>
                      <ol style={{ margin: '8px 0 0 18px', display: 'grid', gap: 8 }}>
                        <li>
                          <strong>Hallazgo y prueba:</strong> {ficha.hallazgo_y_prueba}
                        </li>
                        <li>
                          <strong>Cifras / citas más sensibles:</strong>
                          <ul style={{ margin: '4px 0 0 16px' }}>
                            {(ficha.tres_sensibles ?? []).map((item, idx) => (
                              <li key={idx}>
                                {item.dato_o_cita} — <small>{item.ubicacion}</small>{' '}
                                (<a href={item.fuente_url} target="_blank" rel="noreferrer noopener">fuente</a>)
                              </li>
                            ))}
                          </ul>
                        </li>
                        <li>
                          <strong>Resultado de las pruebas de robustez:</strong> {ficha.resumen_14_pruebas || ficha.resumen_10_pruebas}
                          {pruebasRobustez && (
                            <div className="hybrid-chip-row" style={{ marginTop: 6 }}>
                              {Object.entries(pruebasRobustez).map(([k, v]) => (
                                <span
                                  key={k}
                                  title={v.evidencia}
                                  className={`admin-pill ${v.resultado === 'pasa' ? 'approved' : v.resultado === 'falla' ? 'rejected' : 'pending'}`}
                                >
                                  {k}: {v.resultado}
                                </span>
                              ))}
                            </div>
                          )}
                        </li>
                        <li>
                          <strong>Mejor objeción y respuesta:</strong> {ficha.mejor_objecion_y_respuesta}
                        </li>
                        <li>
                          <strong>Lo que NO se pudo verificar:</strong> {ficha.no_verificado}
                        </li>
                        {ficha.confianza_global && (
                          <li>
                            <strong>Nivel de confianza global ({ficha.confianza_global.nivel}):</strong> {ficha.confianza_global.motivo}
                          </li>
                        )}
                        {ficha.riesgo_reputacional_y_legal && (
                          <li>
                            <strong>Riesgo reputacional y legal:</strong> {ficha.riesgo_reputacional_y_legal}
                          </li>
                        )}
                      </ol>
                      {(replicacionCiega || hipotesisRivales.length > 0 || pruebaSimetria || tesisFalsable) && (
                        <details className="pipeline-details" style={{ marginTop: 10 }}>
                          <summary>Expediente Fase 7 (replicación ciega, hipótesis rivales, simetría y tesis falsable)</summary>
                          {tesisFalsable?.tesis && (
                            <p><strong>Tesis falsable:</strong> {tesisFalsable.tesis} <em>(Refutable si: {tesisFalsable.dato_que_la_refutaria})</em></p>
                          )}
                          {replicacionCiega && (
                            <p><strong>Replicación ciega:</strong> {replicacionCiega.coincidencia_total ? 'Coincidencia total' : 'Con discrepancias'} — {replicacionCiega.discrepancias_resueltas}</p>
                          )}
                          {pruebaSimetria?.nota && (
                            <p><strong>Prueba de simetría:</strong> {pruebaSimetria.nota}</p>
                          )}
                          {hipotesisRivales.length > 0 && (
                            <ul>
                              {hipotesisRivales.map((hr, idx) => (
                                <li key={idx}>
                                  <strong>{hr.descartada ? 'Descartada' : 'Abierta'}:</strong> {hr.hipotesis} — {hr.evidencia_descarte}
                                </li>
                              ))}
                            </ul>
                          )}
                        </details>
                      )}
                    </div>
                  )}

                  {latestAudit && (
                    <div className="pipeline-audit-box">
                      <div className="pipeline-audit-head">
                        <strong>Auditoría editorial · {latestAudit.veredicto}</strong>
                        <span className={`admin-pill ${auditOk ? 'approved' : 'rejected'}`}>
                          Umbral mínimo: 8/10
                        </span>
                      </div>
                      <p>{latestAudit.resumen_para_dueno}</p>
                      <div className="pipeline-scores-grid">
                        {Object.entries(latestAudit.puntajes).map(([k, v]) => (
                          <div key={k} className={`pipeline-score ${v < 8 ? 'low' : 'pass'}`}>
                            <div className="pipeline-score-top">
                              <span>{k}</span>
                              <strong>{v}/10</strong>
                            </div>
                            <div className="pipeline-score-bar" aria-hidden="true">
                              <span style={{ width: `${Math.min(100, Math.max(0, v * 10))}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                      {latestAudit.objeciones_fuertes.length > 0 && (
                        <div className="validator-panel error">
                          <strong>Objeciones fuertes de Pasada B:</strong>
                          <ul>{latestAudit.objeciones_fuertes.map((o, idx) => <li key={idx}>{o}</li>)}</ul>
                        </div>
                      )}
                    </div>
                  )}

                  <details className="pipeline-details">
                    <summary>
                      Libro de evidencias ({libro.filter((l) => l.validado_en_codigo).length}/{libro.length}), hallazgos ({hallazgos.filter((h) => h.validado_en_codigo).length}) y fuentes ({fuentes.length})
                    </summary>
                    {fuentes.length > 0 && (
                      <ul>
                        {fuentes.map((f, idx) => (
                          <li key={idx}>
                            <strong>
                              {f.clase === 'fuente_primaria'
                                ? 'Fuente primaria verificada'
                                : f.clase === 'fuente_declarativa'
                                  ? 'Fuente declarativa (comunicado/declaración)'
                                  : f.clase}
                              :
                            </strong>{' '}
                            {f.organismo} ({f.fecha_documento}) · HTTP {f.http_status ?? 'N/A'} ·{' '}
                            <a href={f.url} target="_blank" rel="noreferrer noopener">{f.url}</a>
                          </li>
                        ))}
                      </ul>
                    )}
                    {libro.length > 0 && (
                      <div className="pipeline-libro-list">
                        {libro.map((entry, idx) => {
                          const af = snap.afirmaciones.find((a) => a.id === entry.afirmacion_id);
                          return (
                            <div key={idx} className="pipeline-libro-row">
                              <div>
                                <strong>{entry.afirmacion_id}:</strong> {af?.texto ?? 'Afirmación verificada'}
                              </div>
                              <div>
                                <span className={`admin-pill ${entry.validado_en_codigo ? 'approved' : 'rejected'}`}>
                                  {entry.estado} · {entry.validado_en_codigo ? 'Validado en código' : 'Invalidado'}
                                </span>{' '}
                                <small>{entry.evidencia.ubicacion}</small>
                              </div>
                              <p>{entry.evidencia.dato}</p>
                              {entry.evidencia.cita_corta && <blockquote>&ldquo;{entry.evidencia.cita_corta}&rdquo;</blockquote>}
                              <a href={entry.evidencia.fuente_url} target="_blank" rel="noreferrer noopener">
                                {entry.evidencia.fuente_url}
                              </a>
                              {entry.motivo_invalidacion && (
                                <small className="pipeline-quota-alert">Motivo invalidación: {entry.motivo_invalidacion}</small>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </details>

                  {latestDraft && (
                    <details className="pipeline-details" open>
                      <summary>
                        Vista previa real · borrador v{latestDraft.version} ({countWords(latestDraft.parrafos.join(' '))} palabras · {latestDraft.parrafos.length} párrafos)
                      </summary>
                      <div className="admin-draft-preview">
                        <h4>{latestDraft.titulo}</h4>
                        <p className="bajada">{latestDraft.bajada}</p>
                        {ex.meta_descripcion && (
                          <p className="source-meta">
                            <strong>Meta descripción ({ex.meta_descripcion.length}/155):</strong> {ex.meta_descripcion}
                          </p>
                        )}
                        {tablaContraste.length > 0 && (
                          <table style={{ width: '100%', borderCollapse: 'collapse', margin: '12px 0', fontSize: '0.9rem' }}>
                            <thead>
                              <tr>
                                <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc', padding: '6px' }}>Afirmación</th>
                                <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc', padding: '6px' }}>Documento</th>
                                <th style={{ textAlign: 'left', borderBottom: '1px solid #ccc', padding: '6px' }}>Estado</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tablaContraste.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  <td style={{ borderBottom: '1px solid #eee', padding: '6px' }}>{row.afirmacion}</td>
                                  <td style={{ borderBottom: '1px solid #eee', padding: '6px' }}>{row.documento}</td>
                                  <td style={{ borderBottom: '1px solid #eee', padding: '6px' }}>
                                    <code>{row.estado}</code>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                        {latestDraft.parrafos.map((p, i) => <p key={i}>{p}</p>)}
                      </div>
                    </details>
                  )}

                  {ex.derecho_a_replica && (
                    <div className="hybrid-radar-note">
                      <strong>Borrador de derecho a réplica sugerido (hallazgo gravedad alta · vos decidís si lo enviás):</strong>
                      <p style={{ margin: '6px 0 0' }}>{ex.derecho_a_replica}</p>
                    </div>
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
                          placeholder="Ej. Israel Sarmiento"
                          value={approverById[ex.id] ?? defaultOwner}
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
                      <label htmlFor={`reject-note-${ex.id}`}>Nota de corrección o rechazo (se acumula)</label>
                      <textarea
                        id={`reject-note-${ex.id}`}
                        rows={2}
                        placeholder="Indicá qué corregir, qué fuente revisar o qué dato falta..."
                        value={rejectNoteById[ex.id] ?? ''}
                        onChange={(e) => setRejectNoteById((prev) => ({ ...prev, [ex.id]: e.target.value }))}
                      />
                    </div>

                    <div className="checklist-editor-card">
                      <strong>Checklist editorial previo a la firma (Protocolo Maestro Fase 14)</strong>
                      <ol>
                        {CHECKLIST_EDITOR.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ol>
                    </div>

                    <div className="admin-actions">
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
                        onClick={() => void handleReject(ex.id, 'antigravity_queue')}
                      >
                        Devolver a cola Antigravity con nota
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => void handleReject(ex.id, 'api_redactor')}
                      >
                        Reintentar Redactor con API
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => void handleArchiveAction(ex.id, 'discard')}
                      >
                        No publicar (archivar)
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {(effectiveTab === 'archivados') && (activeSection === 'publicados' || !activeSection) && (
        <div className="pipeline-card-list">
          {archivedItems.length === 0 ? (
            <p className="panel">No hay ejecuciones archivadas.</p>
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
                <div className="admin-actions">
                  <button
                    type="button"
                    className="publish"
                    disabled={busy}
                    onClick={() => void handleArchiveAction(snap.execution.id, 'requeue')}
                  >
                    Enviar a cola Antigravity
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {(effectiveTab === 'operaciones') && !activeSection && (
        <div className="pipeline-card-list">
          <div className="panel">
            <h3>Operaciones editoriales y auditorías (Tareas 3, 4, 5 y 6 · sin modificar publicaciones)</h3>
            <div className="admin-actions">
              <button type="button" className="secondary" disabled={busy} onClick={() => void handleRunOperation('site_health')}>
                Tarea 3 · Salud del sitio (solo lectura)
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => void handleRunOperation('vigia')}>
                Tarea 4 · Vigía correcciones 30d
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => void handleRunOperation('balance')}>
                Tarea 5 · Equilibrio 4 semanas
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => void handleRunOperation('weekly_draft')}>
                Tarea 6 · Borrador resumen semanal
              </button>
            </div>
          </div>

          {operations.length === 0 ? (
            <p className="panel">No hay reportes operativos guardados todavía.</p>
          ) : (
            operations.map((op) => (
              <article key={op.id} className="panel pipeline-card">
                <div className="admin-pill-row">
                  <span className="admin-pill formato">{op.tipo}</span>
                  <span className={`admin-pill ${op.estado === 'aprobado' ? 'approved' : op.estado === 'descartado' ? 'rejected' : 'pending'}`}>
                    {op.estado}
                  </span>
                  <span className="source-meta">{op.creado_en.slice(0, 16).replace('T', ' ')}</span>
                </div>
                <h3>{op.titulo}</h3>
                {op.resumen && <p>{op.resumen}</p>}
                <details className="pipeline-details">
                  <summary>Ver detalle completo JSON</summary>
                  <pre style={{ overflowX: 'auto', fontSize: 12, margin: 0 }}>{JSON.stringify(op.payload, null, 2)}</pre>
                </details>
                {op.estado === 'pendiente_humano' && (
                  <div className="admin-actions">
                    <button type="button" className="publish" disabled={busy} onClick={() => void handleDecideOperation(op.id, 'aprobado')}>
                      Marcar revisado ({defaultOwner})
                    </button>
                    <button type="button" className="danger" disabled={busy} onClick={() => void handleDecideOperation(op.id, 'descartado')}>
                      Descartar
                    </button>
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      )}

      {(effectiveTab === 'publicados') && (activeSection === 'publicados' || !activeSection) && (
        <div className="pipeline-card-list">
          {publishedItems.length === 0 ? (
            <p className="panel">Todavía no hay informes publicados desde el sistema híbrido.</p>
          ) : (
            publishedItems.map((snap) => {
              const ex = snap.execution;
              const latestDraft = snap.borradores[snap.borradores.length - 1];
              return (
                <article key={ex.id} className="panel pipeline-card">
                  <div className="admin-pill-row">
                    <span className="admin-pill published">Publicado</span>
                    {latestDraft && <span className="admin-pill formato">{latestDraft.formato}</span>}
                    {ex.genero && <span className="admin-pill formato">{ex.genero}</span>}
                  </div>
                  <h3>{latestDraft?.titulo || ex.titular_pieza || ex.medio}</h3>
                  <p>{latestDraft?.bajada}</p>
                  <p className="source-meta">
                    Aprobado por <strong>{ex.aprobado_por}</strong> ({ex.aprobado_en?.slice(0, 10)}) ·{' '}
                    Publicado según medio: <code>{ex.publicado_segun_medio}</code> ·{' '}
                    {ex.slug_informe && <a href={`/informes/${ex.slug_informe}`}>Ver informe público</a>}
                    {ex.informe_id && (
                      <>
                        {' · '}
                        <a href={`/admin/${encodeURIComponent(`informe:${ex.informe_id}`)}`}>Gestionar / despublicar</a>
                      </>
                    )}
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
