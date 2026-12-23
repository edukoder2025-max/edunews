'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  GENERO_DEFINICIONES,
  NotasEditorGeneracionSchema,
  sanitizeSourceUrl,
  sugerirGeneroPorTitular,
  type ClaseFuenteType,
  type FuenteNota,
  type GeneroPeriodistico,
  type PreAnalisisResultado,
} from '../lib/editorial-schemas';
import { contarPalabras, REGLAS, type Formato } from '../lib/editorial-validator';

type DiscoveredCandidate = {
  id: string;
  origin: 'gdelt' | 'rss';
  publisher: string;
  title: string;
  sourceUrl: string;
  observedAt: string | null;
};

type FuenteRow = {
  url: string;
  clase: ClaseFuenteType;
  titulo_corto: string;
  organismo_o_medio: string;
  fecha_documento: string;
  revisada: boolean;
};

type CitaRow = { texto: string; url: string };
type CifraRow = { valor: string; unidad: string; periodo: string; base_comparativa: string; url: string };
type ModalKeyProgress = {
  currentSlot: number;
  totalSlots: number | null;
  statusText: string;
  attemptsLog: string[];
};

type PreanalyzeModalState = ModalKeyProgress & {
  title: string;
  publisher: string;
  url: string;
};

type GenerateModalState = ModalKeyProgress & {
  titulo: string;
  generoLabel: string;
  formatoLabel: string;
};

const GDELT_NAME = 'GDELT Project (GDELT DOC 2.0)';
const GDELT_URL = 'https://www.gdeltproject.org/';

const GENEROS_LIST: readonly GeneroPeriodistico[] = [
  'noticia_dura',
  'reportaje',
  'entrevista',
  'opinion',
  'gacetilla',
];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyFuente(clase: ClaseFuenteType = 'cobertura_analizada'): FuenteRow {
  return {
    url: '',
    clase,
    titulo_corto: '',
    organismo_o_medio: '',
    fecha_documento: todayIsoDate(),
    revisada: false,
  };
}

function errorMessage(code: string, detail?: string): string {
  const suffix = detail?.trim() ? ` Detalle: ${detail.trim()}` : '';
  switch (code) {
    case 'admin_authentication_required': return 'La sesión de administrador no está verificada. Volvé a iniciar sesión.';
    case 'preview_generation_disabled': return 'La generación no está habilitada en este entorno.';
    case 'invalid_editor_notes': return 'Las notas del editor o la clasificación están incompletas.';
    case 'notas_insuficientes': return 'El modelo consideró que las notas no alcanzan para cubrir todos los bloques obligatorios. Podés ampliar las observaciones o probar el formato Nota breve (4 párrafos).';
    case 'borrador_invalido': return 'El borrador generado no superó el validador editorial tras los reintentos y no se guardó.';
    case 'gemini_rate_limited': return `Gemini alcanzó su límite temporal de peticiones o cuota (HTTP 429). Esperá ~1 minuto antes de volver a intentar.${suffix}`;
    case 'gemini_temporarily_unavailable': return `Gemini respondió con saturación o error temporal del servidor.${suffix}`;
    case 'gemini_timeout': return `Gemini tardó más del tiempo permitido en responder.${suffix}`;
    case 'gemini_upstream_rejected': return `Gemini rechazó la petición al generar.${suffix}`;
    case 'gemini_invalid_response': return `Gemini devolvió una respuesta vacía o no JSON al generar.${suffix}`;
    case 'editorial_persistence_failed': return `Falló el guardado o el registro en Supabase; no se confirmó el borrador.${suffix}`;
    case 'editorial_request_budget_exceeded': return 'Se alcanzó el límite de 4 solicitudes HTTP para este borrador y se detuvo de forma segura.';
    case 'editorial_draft_generation_unavailable': return `La generación o el guardado no están disponibles. No se confirmó ningún borrador.${suffix}`;
    default: return `No se pudo generar el borrador (${code || 'error'}). No se confirmó que se haya guardado.${suffix}`;
  }
}

export function EditorialDraftForm({ onCreated }: { onCreated: () => Promise<void> }) {
  const [formato, setFormato] = useState<Formato>('nota_breve');
  const [genero, setGenero] = useState<GeneroPeriodistico>('noticia_dura');
  const [lecturaCompleta, setLecturaCompleta] = useState(false);
  const [titularAnalizado, setTitularAnalizado] = useState('');
  const [actoresInput, setActoresInput] = useState('');
  const [editor, setEditor] = useState('Redacción El Irónico');
  const [observaciones, setObservaciones] = useState<string[]>(['', '', '']);
  const [queFalta, setQueFalta] = useState('');
  const [citas, setCitas] = useState<CitaRow[]>([]);
  const [cifras, setCifras] = useState<CifraRow[]>([]);
  const [fuentes, setFuentes] = useState<FuenteRow[]>([
    emptyFuente('cobertura_analizada'),
  ]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorDetails, setErrorDetails] = useState<string[]>([]);
  const [success, setSuccess] = useState('');

  const [radarQuery, setRadarQuery] = useState('');
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [discoverError, setDiscoverError] = useState('');
  const [candidates, setCandidates] = useState<DiscoveredCandidate[]>([]);
  const [discoverStats, setDiscoverStats] = useState<{ gdeltCount: number; rssCount: number; errors: number; gdeltError?: string | null } | null>(null);
  const [preanalyzing, setPreanalyzing] = useState<PreanalyzeModalState | null>(null);
  const [preanalysis, setPreanalysis] = useState<PreAnalisisResultado | null>(null);
  const [preanalysisError, setPreanalysisError] = useState('');
  const [generatingModal, setGeneratingModal] = useState<GenerateModalState | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  const maxObs = formato === 'nota_breve' ? 5 : 8;
  const maxCitas = formato === 'nota_breve' ? 3 : 6;
  const defGenero = GENERO_DEFINICIONES[genero];

  const draftPayload = useMemo(() => {
    const cleanObs = observaciones.map((o) => o.trim()).filter(Boolean);
    const cleanActores = actoresInput
      .split(',')
      .map((a) => a.trim())
      .filter((a) => a.length >= 2)
      .slice(0, 12);
    const cleanCitas = citas
      .filter((c) => c.texto.trim() || c.url.trim())
      .map((c) => ({ texto: c.texto.trim(), url: sanitizeSourceUrl(c.url) }));
    const cleanCifras = cifras
      .filter((c) => c.valor.trim() || c.unidad.trim() || c.periodo.trim() || c.url.trim())
      .map((c) => ({
        valor: c.valor.trim(),
        unidad: c.unidad.trim(),
        periodo: c.periodo.trim(),
        base_comparativa: c.base_comparativa.trim() ? c.base_comparativa.trim() : null,
        url: sanitizeSourceUrl(c.url),
      }));
    const cleanFuentes: FuenteNota[] = fuentes
      .filter((f) => f.url.trim() || f.titulo_corto.trim() || f.organismo_o_medio.trim())
      .map((f) => ({
        url: sanitizeSourceUrl(f.url),
        clase: f.clase,
        titulo_corto: f.titulo_corto.trim(),
        organismo_o_medio: f.organismo_o_medio.trim(),
        fecha_documento: f.fecha_documento.trim(),
        revisada_por: f.revisada ? (editor.trim() || 'Redacción El Irónico') : null,
        revisada_en: f.revisada ? new Date().toISOString() : null,
      }));
    return {
      formato,
      genero,
      lectura_completa: lecturaCompleta,
      ...(titularAnalizado.trim() ? { titular_analizado: titularAnalizado.trim() } : {}),
      ...(cleanActores.length > 0 ? { actores_clave: cleanActores } : {}),
      observaciones: cleanObs,
      que_falta: queFalta.trim(),
      citas: cleanCitas,
      cifras: cleanCifras,
      fuentes: cleanFuentes,
      editor: editor.trim(),
    };
  }, [formato, genero, lecturaCompleta, titularAnalizado, actoresInput, observaciones, queFalta, citas, cifras, fuentes, editor]);

  const validation = useMemo(() => NotasEditorGeneracionSchema.safeParse(draftPayload), [draftPayload]);
  const missingIssues = useMemo(
    () => (validation.success ? [] : validation.error.issues.map((i) => i.message)),
    [validation],
  );

  async function runDiscovery() {
    if (discoverBusy) return;
    setDiscoverBusy(true);
    setDiscoverError('');
    try {
      const qs = radarQuery.trim() ? `?q=${encodeURIComponent(radarQuery.trim())}` : '';
      const response = await fetch(`/api/admin/editorial/discover${qs}`, { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) throw new Error('Sesión expirada. Volvé a iniciar sesión.');
        const code = typeof data.error === 'string' && data.error.trim() ? `: ${data.error.trim()}` : '';
        throw new Error(`No se pudo consultar GDELT / RSS (HTTP ${response.status}${code}).`);
      }
      setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
      setDiscoverStats(data.stats ?? null);
    } catch (cause) {
      setDiscoverError(cause instanceof Error ? cause.message : 'Error consultando fuentes.');
    } finally {
      setDiscoverBusy(false);
    }
  }

  function mergeCoverageFuente(
    prev: FuenteRow[],
    coverageRow: FuenteRow,
    origin: 'gdelt' | 'rss' | 'manual',
  ): FuenteRow[] {
    const cleanUrl = coverageRow.url;
    const isRadar = origin !== 'manual';
    const filtered = prev.filter((f) => {
      if (f.clase === 'cobertura_analizada') {
        if (isRadar) return false;
        return Boolean(f.url.trim() || f.titulo_corto.trim()) && sanitizeSourceUrl(f.url) !== cleanUrl;
      }
      if (isRadar && f.clase === 'contexto' && f.url === GDELT_URL && origin !== 'gdelt') {
        return false;
      }
      return true;
    });
    const next = [coverageRow, ...filtered];
    if (origin === 'gdelt' && !next.some((f) => f.url === GDELT_URL)) {
      next.push({
        url: GDELT_URL,
        clase: 'contexto',
        titulo_corto: 'Descubrimiento de cobertura en índice abierto GDELT DOC 2.0',
        organismo_o_medio: GDELT_NAME,
        fecha_documento: coverageRow.fecha_documento,
        revisada: false,
      });
    }
    return next;
  }

  function cancelActiveModal() {
    activeAbortRef.current?.abort();
  }

  async function analyzeAndLoadCoverage(target: {
    url: string;
    title: string;
    publisher: string;
    fecha_documento?: string;
    origin: 'gdelt' | 'rss' | 'manual';
  }) {
    if (preanalyzing || generatingModal) return;
    const cleanUrl = sanitizeSourceUrl(target.url);
    const cleanTitle = target.title.trim() || 'Nota periodística seleccionada';
    const cleanPublisher = target.publisher.trim() || 'Medio analizado';
    const isRadar = target.origin !== 'manual';

    const controller = new AbortController();
    activeAbortRef.current = controller;
    setError('');
    setErrorDetails([]);
    setSuccess('');
    setPreanalysisError('');
    setPreanalyzing({
      title: cleanTitle,
      publisher: cleanPublisher,
      url: cleanUrl,
      currentSlot: 0,
      totalSlots: null,
      statusText: 'Probando clave #1 con gemini-2.5-flash…',
      attemptsLog: [],
    });

    try {
      let slot = 0;
      let data: {
        preanalysis?: PreAnalisisResultado;
        error?: string;
        detail?: string;
        retryNextKey?: boolean;
        nextKeySlot?: number | null;
        totalKeySlots?: number;
        keySlotUsed?: number;
      } = {};
      let responseOk = false;
      let lastHttpStatus = 500;

      while (slot < 20) {
        const response = await fetch('/api/admin/editorial/preanalyze', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
          body: JSON.stringify({
            url: cleanUrl,
            title: cleanTitle.slice(0, 350),
            publisher: cleanPublisher.slice(0, 120),
            ...(target.fecha_documento ? { fecha_documento: target.fecha_documento } : {}),
            origin: target.origin,
            keySlot: slot,
          }),
        });
        lastHttpStatus = response.status;
        data = await response.json().catch(() => ({}));
        if (response.ok && data.preanalysis) {
          responseOk = true;
          break;
        }
        if (response.status === 401) throw new Error('Sesión expirada. Volvé a iniciar sesión.');
        if (data.retryNextKey === true && typeof data.nextKeySlot === 'number' && data.nextKeySlot > slot) {
          const total = typeof data.totalKeySlots === 'number' ? data.totalKeySlots : null;
          const totalLabel = total ? ` de ${total}` : '';
          const stepLog = `Clave #${slot + 1}${totalLabel}: fallo (${data.detail ?? `HTTP ${response.status}`}). Cambiando a clave #${data.nextKeySlot + 1}…`;
          setPreanalyzing((prev) => (prev
            ? {
                ...prev,
                currentSlot: data.nextKeySlot!,
                totalSlots: total,
                statusText: `Clave #${slot + 1} saturada o sin respuesta. Probando clave #${data.nextKeySlot! + 1}${totalLabel} (gemini-2.5-flash)…`,
                attemptsLog: [...prev.attemptsLog.slice(-6), stepLog],
              }
            : prev));
          slot = data.nextKeySlot;
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        break;
      }

      if (!responseOk || !data.preanalysis) {
        const code = typeof data.error === 'string' && data.error
          ? ` (${data.error})`
          : ` (HTTP ${lastHttpStatus})`;
        throw new Error(`No se pudo completar el análisis previo${code}. Podés cargar tus observaciones manualmente.`);
      }

      const result = data.preanalysis;
      setPreanalysis(result);
      setGenero(result.genero);
      setTitularAnalizado(result.titular_exacto.slice(0, 300));
      setLecturaCompleta(result.estado_lectura === 'completa');
      if (isRadar || result.actores_clave.length > 0) {
        setActoresInput(result.actores_clave.join(', '));
      }
      if (result.observaciones_sugeridas.length > 0) {
        const padded = [...result.observaciones_sugeridas];
        while (padded.length < 3) padded.push('');
        setObservaciones(padded.slice(0, maxObs));
      } else if (isRadar) {
        setObservaciones(['', '', '']);
      }
      if (isRadar || result.que_falta_sugerido) {
        setQueFalta(result.que_falta_sugerido);
      }
      if (result.citas_sugeridas.length > 0) {
        setCitas(result.citas_sugeridas.slice(0, maxCitas).map((c) => ({ texto: c.texto, url: c.url })));
      } else {
        setCitas([]);
      }
      if (result.cifras_sugeridas.length > 0) {
        setCifras(
          result.cifras_sugeridas.slice(0, 10).map((cf) => ({
            valor: cf.valor,
            unidad: cf.unidad,
            periodo: cf.periodo,
            base_comparativa: cf.base_comparativa ?? '',
            url: cf.url,
          })),
        );
      } else if (isRadar) {
        setCifras([]);
      }

      const coverageRow: FuenteRow = {
        url: cleanUrl,
        clase: 'cobertura_analizada',
        titulo_corto: result.titular_exacto.slice(0, 120),
        organismo_o_medio: cleanPublisher.slice(0, 120),
        fecha_documento: result.fecha_pieza || target.fecha_documento || todayIsoDate(),
        revisada: false,
      };
      setFuentes((prev) => mergeCoverageFuente(prev, coverageRow, target.origin));
      const keySummary = typeof data.keySlotUsed === 'number' && typeof data.totalKeySlots === 'number' && data.totalKeySlots > 1
        ? ` · clave #${data.keySlotUsed + 1}/${data.totalKeySlots}`
        : '';
      setSuccess(
        `Diagnóstico completado (${GENERO_DEFINICIONES[result.genero].label} · lectura ${result.estado_lectura}${keySummary}). Revisá los puntos clave y marcá la casilla de fuente revisada antes de generar.`,
      );
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') {
        setPreanalysisError('Pre-análisis cancelado por el usuario.');
        return;
      }
      const fallbackGenero = sugerirGeneroPorTitular(cleanTitle, cleanUrl);
      const fecha = target.fecha_documento ?? todayIsoDate();
      setGenero(fallbackGenero);
      setTitularAnalizado(cleanTitle.slice(0, 300));
      setLecturaCompleta(false);
      if (isRadar) {
        setActoresInput('');
        setObservaciones(['', '', '']);
        setQueFalta('');
        setCitas([]);
        setCifras([]);
      }
      setPreanalysis(null);
      setPreanalysisError(cause instanceof Error ? cause.message : 'No se pudo completar el análisis previo.');
      const coverageRow: FuenteRow = {
        url: cleanUrl,
        clase: 'cobertura_analizada',
        titulo_corto: cleanTitle.slice(0, 120),
        organismo_o_medio: cleanPublisher.slice(0, 120),
        fecha_documento: fecha,
        revisada: false,
      };
      setFuentes((prev) => mergeCoverageFuente(prev, coverageRow, target.origin));
    } finally {
      activeAbortRef.current = null;
      setPreanalyzing(null);
    }
  }

  function applyCandidateAsCoverage(item: DiscoveredCandidate) {
    const fecha = item.observedAt && !Number.isNaN(Date.parse(item.observedAt))
      ? new Date(item.observedAt).toISOString().slice(0, 10)
      : todayIsoDate();
    void analyzeAndLoadCoverage({
      url: item.sourceUrl,
      title: item.title,
      publisher: item.publisher,
      fecha_documento: fecha,
      origin: item.origin,
    });
  }

  function analyzeManualCoverage() {
    const firstCoverage = fuentes.find((f) => f.clase === 'cobertura_analizada') ?? fuentes[0];
    if (!firstCoverage?.url.trim()) {
      setPreanalysisError('Cargá primero la URL HTTPS de la cobertura analizada para analizarla.');
      return;
    }
    void analyzeAndLoadCoverage({
      url: firstCoverage.url,
      title: titularAnalizado.trim() || firstCoverage.titulo_corto.trim() || 'Cobertura periodística',
      publisher: firstCoverage.organismo_o_medio.trim() || 'Medio analizado',
      fecha_documento: firstCoverage.fecha_documento || todayIsoDate(),
      origin: 'manual',
    });
  }

  function changeFormato(next: Formato) {
    setFormato(next);
    if (next === 'nota_breve') {
      setObservaciones((prev) => prev.slice(0, 5));
      setCitas((prev) => prev.slice(0, 3));
    } else {
      setFuentes((prev) => (prev.some((f) => f.clase === 'fuente_primaria') ? prev : [emptyFuente('fuente_primaria'), ...prev]));
    }
  }

  function updateFuente(index: number, patch: Partial<FuenteRow>) {
    setFuentes((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function updateObservacion(index: number, value: string) {
    setObservaciones((prev) => prev.map((row, i) => (i === index ? value : row)));
  }

  function updateCita(index: number, patch: Partial<CitaRow>) {
    setCitas((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function updateCifra(index: number, patch: Partial<CifraRow>) {
    setCifras((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || preanalyzing || !validation.success) return;
    setError('');
    setErrorDetails([]);
    setSuccess('');

    const labelEtiqueta = formato === 'informe' ? 'Informe verificado' : 'Nota breve';
    const controller = new AbortController();
    activeAbortRef.current = controller;
    setBusy(true);
    setGeneratingModal({
      titulo: titularAnalizado.trim() || fuentes.find((f) => f.clase === 'cobertura_analizada')?.titulo_corto || 'Borrador editorial',
      generoLabel: defGenero.label,
      formatoLabel: labelEtiqueta,
      currentSlot: 0,
      totalSlots: null,
      statusText: 'Probando clave #1 con gemini-2.5-flash…',
      attemptsLog: [],
    });

    try {
      let slot = 0;
      let result: Record<string, unknown> = {};
      let responseOk = false;

      while (slot < 20) {
        const response = await fetch('/api/admin/editorial/generate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
          body: JSON.stringify({ ...validation.data, keySlot: slot }),
        });
        result = await response.json().catch(() => ({}));
        if (response.ok) {
          responseOk = true;
          break;
        }
        if (result.retryNextKey === true && typeof result.nextKeySlot === 'number' && result.nextKeySlot > slot) {
          const total = typeof result.totalKeySlots === 'number' ? result.totalKeySlots : null;
          const totalLabel = total ? ` de ${total}` : '';
          const stepLog = `Clave #${slot + 1}${totalLabel}: fallo HTTP ${response.status} — rotando a clave #${result.nextKeySlot + 1}…`;
          setGeneratingModal((prev) => (prev
            ? {
                ...prev,
                currentSlot: result.nextKeySlot as number,
                totalSlots: total,
                statusText: `Clave #${slot + 1} saturada o sin respuesta (HTTP ${response.status}). Probando clave #${(result.nextKeySlot as number) + 1}${totalLabel} con gemini-2.5-flash…`,
                attemptsLog: [...prev.attemptsLog.slice(-6), stepLog],
              }
            : prev));
          slot = result.nextKeySlot;
          await new Promise((resolve) => setTimeout(resolve, 300));
          continue;
        }

        const msg = errorMessage(
          typeof result.error === 'string' ? result.error : 'error',
          typeof result.detail === 'string' ? result.detail : undefined,
        );
        const rawDetails = Array.isArray(result.errores)
          ? result.errores.filter((e: unknown): e is string => typeof e === 'string')
          : Array.isArray(result.detalles)
            ? result.detalles.filter((e: unknown): e is string => typeof e === 'string')
            : [];
        const details = rawDetails.filter((d: string) => !msg.includes(d));
        setErrorDetails(details);
        throw new Error(msg);
      }

      if (!responseOk) {
        throw new Error('Se agotaron todas las claves configuradas sin poder completar el borrador.');
      }

      const keyUsed = typeof result.keySlotUsed === 'number' ? result.keySlotUsed : slot;
      const keySummary = typeof result.totalKeySlots === 'number' && result.totalKeySlots > 1
        ? ` · clave #${keyUsed + 1}/${result.totalKeySlots}`
        : '';
      const metricas = result.metricas as { totalPalabras?: number } | undefined;
      setSuccess(
        `Borrador ${result.id ? `#${String(result.id)} ` : ''}(${String(result.formato ?? formato)} · ${defGenero.label}${keySummary}) guardado como pendiente de revisión. Total: ${metricas?.totalPalabras ?? 0} palabras.`,
      );
      setObservaciones(['', '', '']);
      setQueFalta('');
      setTitularAnalizado('');
      setActoresInput('');
      setLecturaCompleta(false);
      setPreanalysis(null);
      setCitas([]);
      setCifras([]);
      setFuentes([emptyFuente('cobertura_analizada')]);
      await onCreated();
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') {
        setError('Generación cancelada por el usuario. No se guardó ningún borrador.');
        return;
      }
      setError(cause instanceof Error ? cause.message : 'Error inesperado. No se confirmó el resultado.');
    } finally {
      activeAbortRef.current = null;
      setGeneratingModal(null);
      setBusy(false);
    }
  }

  const regla = REGLAS[formato];
  const hasPrimariaRevisada = draftPayload.fuentes.some((f) => f.clase === 'fuente_primaria' && f.revisada_por !== null);

  return (
    <section className="panel" aria-labelledby="new-draft-heading">
      <h2 id="new-draft-heading">Auditoría previa y notas del editor</h2>
      <p>
        Nada se redacta desde una URL suelta ni guardamos cuerpos ajenos. Primero clasificá lectura y género de la pieza, separá el medio analizado de las fuentes primarias externas y cargá observaciones concretas con nombres propios y pasajes breves.
      </p>

      <div className="radar-box">
        <div className="radar-box-head">
          <div>
            <strong>Radar de coberturas (solo lectura · GDELT + RSS)</strong>
            <small>Sirve únicamente para detectar piezas periodísticas. Entran siempre como &laquo;cobertura_analizada&raquo; con enlace limpio, nunca como fuente primaria.</small>
          </div>
          <div className="radar-controls">
            <input
              type="search"
              aria-label="Filtrar tema en GDELT y RSS"
              placeholder="Filtrar por tema en GDELT y RSS (ej: presupuesto, litio)"
              value={radarQuery}
              onChange={(event) => setRadarQuery(event.target.value)}
            />
            <button type="button" className="secondary" disabled={discoverBusy} onClick={() => void runDiscovery()}>
              {discoverBusy ? 'Buscando en GDELT y RSS…' : 'Buscar en GDELT y RSS'}
            </button>
          </div>
        </div>
        {discoverError && <p role="alert">{discoverError}</p>}
        {discoverStats && (
          <small className="radar-stats">
            Resultados: {discoverStats.gdeltCount} de GDELT Project · {discoverStats.rssCount} de feeds RSS
            {discoverStats.errors > 0 ? ` (${discoverStats.errors} fuentes sin respuesta)` : ''}
          </small>
        )}
        {discoverStats?.gdeltError && (
          <p role="alert" className="admin-error" style={{ margin: 0 }}>{discoverStats.gdeltError}</p>
        )}
        {candidates.length > 0 && (
          <ul className="radar-list">
            {candidates.map((item) => {
              const generoRadar = sugerirGeneroPorTitular(item.title, item.sourceUrl);
              return (
                <li key={item.id}>
                  <div>
                    <div className="admin-pill-row">
                      <span className={`admin-pill ${item.origin === 'gdelt' ? 'gdelt' : 'approved'}`}>
                        {item.origin === 'gdelt' ? 'GDELT' : 'RSS'}
                      </span>
                      <span className="admin-pill formato">
                        {GENERO_DEFINICIONES[generoRadar].label}
                      </span>
                    </div>
                    <b>{item.title}</b>
                    <small>{item.publisher} · {item.sourceUrl}</small>
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    disabled={Boolean(preanalyzing)}
                    onClick={() => applyCandidateAsCoverage(item)}
                  >
                    Analizar y cargar nota
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {preanalyzing && (
        <div
          className="preanalyze-overlay"
          role="dialog"
          aria-modal="true"
          aria-busy="true"
          aria-labelledby="preanalyze-loading-title"
        >
          <div className="preanalyze-dialog">
            <div className="modal-head-row">
              <div className="preanalyze-spinner" aria-hidden="true" />
              <span className="admin-pill gdelt">
                Clave #{preanalyzing.currentSlot + 1}
                {preanalyzing.totalSlots ? ` / ${preanalyzing.totalSlots}` : ''} · gemini-2.5-flash
              </span>
            </div>
            <p className="eyebrow">Paso previo · Diagnóstico editorial</p>
            <h3 id="preanalyze-loading-title">Analizando categoría y puntos clave de la nota…</h3>
            <p className="preanalyze-target">
              <strong>{preanalyzing.publisher}</strong> · {preanalyzing.title}
            </p>
            <p className="modal-key-status">{preanalyzing.statusText}</p>
            {preanalyzing.attemptsLog.length > 0 && (
              <ul className="modal-attempts-log" aria-label="Historial de rotación de claves">
                {preanalyzing.attemptsLog.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
            <ol className="preanalyze-steps">
              <li>1. Validando lectura útil y metadatos de la URL (Regla 0)…</li>
              <li>2. Identificando género periodístico y qué SÍ auditar / qué NO exigir…</li>
              <li>3. Extrayendo actores concretos, cifras y ejes importantes para la crítica…</li>
            </ol>
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={cancelActiveModal}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {generatingModal && (
        <div
          className="preanalyze-overlay"
          role="dialog"
          aria-modal="true"
          aria-busy="true"
          aria-labelledby="generate-loading-title"
        >
          <div className="preanalyze-dialog">
            <div className="modal-head-row">
              <div className="preanalyze-spinner" aria-hidden="true" />
              <span className="admin-pill gdelt">
                Clave #{generatingModal.currentSlot + 1}
                {generatingModal.totalSlots ? ` / ${generatingModal.totalSlots}` : ''} · gemini-2.5-flash
              </span>
            </div>
            <p className="eyebrow">Paso editorial · Redacción y verificación</p>
            <h3 id="generate-loading-title">Generando y validando borrador pendiente…</h3>
            <p className="preanalyze-target">
              <strong>{generatingModal.formatoLabel}</strong> · {generatingModal.generoLabel} — {generatingModal.titulo}
            </p>
            <p className="modal-key-status">{generatingModal.statusText}</p>
            {generatingModal.attemptsLog.length > 0 && (
              <ul className="modal-attempts-log" aria-label="Historial de rotación de claves">
                {generatingModal.attemptsLog.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
            <ol className="preanalyze-steps">
              <li>1. Consultando gemini-2.5-flash con rotación de claves ante fallos o saturación…</li>
              <li>2. Validando bloques, género ({generatingModal.generoLabel}), citas y cifras…</li>
              <li>3. Guardando borrador como pendiente en Supabase (sin publicar)…</li>
            </ol>
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={cancelActiveModal}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {preanalysisError && (
        <div role="alert" className="admin-error" style={{ marginBottom: 16 }}>
          {preanalysisError}
        </div>
      )}

      {preanalysis && (
        <section className="preanalysis-panel" aria-label="Diagnóstico previo de la pieza">
          <div className="preanalysis-head">
            <div className="admin-pill-row">
              <span className="admin-pill">{GENERO_DEFINICIONES[preanalysis.genero].label}</span>
              <span className="admin-pill formato">Confianza {Math.round(preanalysis.confianza * 100)}%</span>
              <span className={`admin-pill ${preanalysis.estado_lectura === 'completa' ? 'approved' : 'rejected'}`}>
                Lectura: {preanalysis.estado_lectura}
                {preanalysis.palabras_utiles > 0 ? ` (~${preanalysis.palabras_utiles} pal.)` : ''}
              </span>
              <span className="admin-pill gdelt">
                {preanalysis.analisis_modo === 'ia_y_lectura'
                  ? 'IA + lectura verificada'
                  : preanalysis.analisis_modo === 'ia_solo_metadatos'
                    ? 'IA (sin cuerpo completo)'
                    : 'Heurístico'}
              </span>
            </div>
            <button type="button" className="link-reset" onClick={() => setPreanalysis(null)}>
              Ocultar diagnóstico
            </button>
          </div>
          <h3>Puntos clave detectados para realizar la crítica</h3>
          <p className="preanalysis-meta">
            <strong>Titular:</strong> {preanalysis.titular_exacto} · <strong>Autor:</strong> {preanalysis.autor_pieza} ·{' '}
            <strong>Fecha:</strong> {preanalysis.fecha_pieza}
          </p>
          <p className="preanalysis-reason">{preanalysis.evidencia_clasificacion}</p>
          {preanalysis.aviso_lectura && (
            <p className="preanalysis-warning">{preanalysis.aviso_lectura}</p>
          )}
          <div className="preanalysis-points">
            {preanalysis.puntos_critica.map((pt, idx) => (
              <article className="preanalysis-point-card" key={idx}>
                <span className="source-meta">{pt.dimension}</span>
                <strong>{pt.punto}</strong>
                <small>{pt.por_que_importa}</small>
              </article>
            ))}
          </div>
          {preanalysis.fuente_primaria_recomendada && (
            <p className="preanalysis-primary-hint">
              <strong>Fuente primaria sugerida para contrastar:</strong> {preanalysis.fuente_primaria_recomendada}
            </p>
          )}
        </section>
      )}

      <form onSubmit={(event) => void submit(event)} className="editor-notes-form">
        <fieldset>
          <legend>Regla 0 · Validación de lectura y pieza analizada</legend>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={lecturaCompleta}
              onChange={(event) => setLecturaCompleta(event.target.checked)}
            />
            <span>
              Confirmación obligatoria: leí la nota completa (~150+ palabras útiles, sin paywall ni bloqueo) y corresponde a una pieza periodística real.
            </span>
          </label>
          <div className="editor-row-2">
            <div>
              <label htmlFor="titular-analizado">Titular exacto analizado (opcional pero recomendado)</label>
              <input
                id="titular-analizado"
                maxLength={300}
                placeholder="Titular literal del artículo que estás auditando"
                value={titularAnalizado}
                onChange={(event) => setTitularAnalizado(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="actores-clave">Actores clave con nombre propio (separados por coma)</label>
              <input
                id="actores-clave"
                placeholder="Ej: Flavia Liberona, Fundación Terram, Anglo American, Codelco, SMA"
                value={actoresInput}
                onChange={(event) => setActoresInput(event.target.value)}
              />
            </div>
          </div>
        </fieldset>

        <fieldset>
          <legend>Paso 1 · Clasificación de género (antes de auditar)</legend>
          <div className="genre-selector" role="radiogroup" aria-label="Género periodístico">
            {GENEROS_LIST.map((g) => {
              const item = GENERO_DEFINICIONES[g];
              return (
                <label className={`format-option ${genero === g ? 'selected' : ''}`} key={g}>
                  <input
                    type="radio"
                    name="genero"
                    value={g}
                    checked={genero === g}
                    onChange={() => setGenero(g)}
                  />
                  <strong>{item.label}</strong>
                  <small>{item.senales}</small>
                </label>
              );
            })}
          </div>
          <div className="genre-rules-box">
            <div>
              <strong>Qué SÍ auditar en {defGenero.label}</strong>
              <ul>{defGenero.queAuditar.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </div>
            <div>
              <strong>Qué NO exigir en {defGenero.label}</strong>
              <ul>{defGenero.queNoExigir.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </div>
          </div>
        </fieldset>

        <div className="editor-row-2">
          <fieldset>
            <legend>Formato y etiqueta editorial</legend>
            <div className="format-selector" role="radiogroup" aria-label="Formato editorial">
              <label className={`format-option ${formato === 'informe' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="formato"
                  value="informe"
                  checked={formato === 'informe'}
                  onChange={() => changeFormato('informe')}
                />
                <strong>Informe verificado</strong>
                <small>7 párrafos · 500–750 pal. (límite {REGLAS.informe.total.min}–{REGLAS.informe.total.max}) · Exige fuente primaria externa revisada + cobertura analizada.</small>
              </label>
              <label className={`format-option ${formato === 'nota_breve' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="formato"
                  value="nota_breve"
                  checked={formato === 'nota_breve'}
                  onChange={() => changeFormato('nota_breve')}
                />
                <strong>Nota breve</strong>
                <small>4 párrafos · 250–350 pal. (límite {REGLAS.nota_breve.total.min}–{REGLAS.nota_breve.total.max}) · Permite auditar una cobertura revisada incluso sin fuente primaria externa.</small>
              </label>
            </div>
          </fieldset>

          <fieldset>
            <legend>Editor que firma</legend>
            <label htmlFor="editor-name">Firma editorial</label>
            <input
              id="editor-name"
              required
              minLength={2}
              value={editor}
              onChange={(event) => setEditor(event.target.value)}
            />
            <small>
              {formato === 'informe' && !hasPrimariaRevisada
                ? 'Aviso: elegiste «Informe verificado». Cargá y marcá como revisada al menos una fuente primaria externa (o pasá a «Nota breve»).'
                : 'La nota del medio criticado va siempre en «cobertura_analizada», nunca en «fuente_primaria».'}
            </small>
          </fieldset>
        </div>

        <fieldset>
          <legend>Fuentes clasificadas ({fuentes.length})</legend>
          <small>
            El medio analizado (CIPER Chile, Perfil, EL PAÍS, etc.) va SIEMPRE como <strong>cobertura_analizada</strong>. Solo documentos oficiales, estudios, fallos o datos externos leídos son <strong>fuente_primaria</strong>.
          </small>
          {fuentes.map((fuente, index) => (
            <div className="editor-subcard" key={index}>
              <div className="editor-subcard-head">
                <span className={`source-class-badge ${fuente.clase}`}>
                  {fuente.clase === 'fuente_primaria' ? 'Fuente primaria externa' : fuente.clase === 'cobertura_analizada' ? 'Cobertura analizada (medio)' : 'Contexto'}
                </span>
                {fuentes.length > 1 && (
                  <button
                    type="button"
                    className="link-reset"
                    onClick={() => setFuentes((prev) => prev.filter((_, i) => i !== index))}
                  >
                    Quitar
                  </button>
                )}
              </div>
              <div className="editor-row-3">
                <div>
                  <label htmlFor={`fuente-clase-${index}`}>Clase</label>
                  <select
                    id={`fuente-clase-${index}`}
                    value={fuente.clase}
                    onChange={(event) => updateFuente(index, { clase: event.target.value as ClaseFuenteType })}
                  >
                    <option value="cobertura_analizada">cobertura_analizada (nota del medio criticado)</option>
                    <option value="fuente_primaria">fuente_primaria (documento o dato oficial externo)</option>
                    <option value="contexto">contexto (índice / antecedente / glosario)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor={`fuente-org-${index}`}>Organismo o medio</label>
                  <input
                    id={`fuente-org-${index}`}
                    value={fuente.organismo_o_medio}
                    onChange={(event) => updateFuente(index, { organismo_o_medio: event.target.value })}
                  />
                </div>
                <div>
                  <label htmlFor={`fuente-fecha-${index}`}>Fecha del documento</label>
                  <input
                    id={`fuente-fecha-${index}`}
                    type="date"
                    value={fuente.fecha_documento}
                    onChange={(event) => updateFuente(index, { fecha_documento: event.target.value })}
                  />
                </div>
              </div>
              <div className="editor-row-2">
                <div>
                  <label htmlFor={`fuente-titulo-${index}`}>Título corto (3–120 caracteres)</label>
                  <input
                    id={`fuente-titulo-${index}`}
                    maxLength={120}
                    value={fuente.titulo_corto}
                    onChange={(event) => updateFuente(index, { titulo_corto: event.target.value })}
                  />
                </div>
                <div>
                  <label htmlFor={`fuente-url-${index}`}>URL limpia (HTTPS)</label>
                  <input
                    id={`fuente-url-${index}`}
                    type="url"
                    placeholder="https://..."
                    value={fuente.url}
                    onChange={(event) => updateFuente(index, { url: event.target.value })}
                  />
                </div>
              </div>
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={fuente.revisada}
                  onChange={(event) => updateFuente(index, { revisada: event.target.checked })}
                />
                <span>Abrí y revisé personalmente esta pieza o documento ({fuente.revisada ? `revisada por ${editor.trim() || 'editor'}` : 'sin revisar'}).</span>
              </label>
            </div>
          ))}
          <div className="admin-actions">
            <button type="button" className="secondary" disabled={Boolean(preanalyzing)} onClick={() => analyzeManualCoverage()}>
              {preanalyzing ? 'Analizando enlace…' : 'Analizar enlace y clasificar'}
            </button>
            <button type="button" className="secondary" onClick={() => setFuentes((prev) => [...prev, emptyFuente('cobertura_analizada')])}>
              + Cobertura analizada
            </button>
            <button type="button" className="secondary" onClick={() => setFuentes((prev) => [...prev, emptyFuente('fuente_primaria')])}>
              + Fuente primaria externa
            </button>
            <button type="button" className="secondary" onClick={() => setFuentes((prev) => [...prev, emptyFuente('contexto')])}>
              + Contexto
            </button>
          </div>
        </fieldset>

        <fieldset>
          <legend>Observaciones de auditoría (3 a {maxObs})</legend>
          <small>
            Escribí hallazgos concretos acordes al género <strong>{defGenero.label}</strong> usando nombres propios. No repitas reclamos excluidos para este género (ej. «falta de otra voz» dentro de una entrevista).
          </small>
          {observaciones.map((obs, index) => (
            <div className="editor-inline-row" key={index}>
              <input
                aria-label={`Observación ${index + 1}`}
                placeholder={`Observación ${index + 1} (con nombres propios, hechos verificados y criterio del género)`}
                value={obs}
                onChange={(event) => updateObservacion(index, event.target.value)}
              />
              {observaciones.length > 3 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setObservaciones((prev) => prev.filter((_, i) => i !== index))}
                >
                  Quitar
                </button>
              )}
            </div>
          ))}
          {observaciones.length < maxObs && (
            <button type="button" className="secondary" onClick={() => setObservaciones((prev) => [...prev, ''])}>
              + Agregar observación
            </button>
          )}
        </fieldset>

        <fieldset>
          <legend>Qué falta o qué repregunta / evidencia omitió la pieza</legend>
          <label htmlFor="que-falta">Salvedades, datos metodológicos o repreguntas ausentes (mín. 20 caracteres, con nombres concretos)</label>
          <textarea
            id="que-falta"
            rows={3}
            value={queFalta}
            onChange={(event) => setQueFalta(event.target.value)}
          />
        </fieldset>

        <fieldset>
          <legend>Pasajes y citas textuales breves (hasta {maxCitas}, máx. 15 palabras c/u)</legend>
          <small>Para que la nota cite literalmente frases del titular, del entrevistado o del documento oficial, cargalas aquí (hasta 15 palabras y su URL).</small>
          {citas.map((cita, index) => {
            const wc = contarPalabras(cita.texto);
            return (
              <div className="editor-subcard" key={index}>
                <div className="editor-subcard-head">
                  <span className={`word-badge ${wc > 15 ? 'over' : 'ok'}`}>{wc}/15 pal.</span>
                  <button type="button" className="link-reset" onClick={() => setCitas((prev) => prev.filter((_, i) => i !== index))}>
                    Quitar
                  </button>
                </div>
                <div className="editor-row-2">
                  <input
                    aria-label={`Texto cita ${index + 1}`}
                    placeholder="Pasaje exacto sin comillas (máx. 15 palabras)"
                    value={cita.texto}
                    onChange={(event) => updateCita(index, { texto: event.target.value })}
                  />
                  <input
                    aria-label={`URL cita ${index + 1}`}
                    type="url"
                    placeholder="https://... (enlace exacto)"
                    value={cita.url}
                    onChange={(event) => updateCita(index, { url: event.target.value })}
                  />
                </div>
              </div>
            );
          })}
          {citas.length < maxCitas && (
            <button type="button" className="secondary" onClick={() => setCitas((prev) => [...prev, { texto: '', url: '' }])}>
              + Agregar pasaje / cita breve
            </button>
          )}
        </fieldset>

        <fieldset>
          <legend>Cifras verificadas opcionales (hasta 10)</legend>
          <small>Toda cifra numérica o monto mencionado en el borrador y en la tabla de contraste debe figurar aquí con unidad, período, enlace y contexto exacto en «Base comparativa» (si es un dato secundario sin programa ni vínculo claro, omitilo).</small>
          {cifras.map((cifra, index) => (
            <div className="editor-subcard" key={index}>
              <div className="editor-subcard-head">
                <small>Cifra #{index + 1}</small>
                <button type="button" className="link-reset" onClick={() => setCifras((prev) => prev.filter((_, i) => i !== index))}>
                  Quitar
                </button>
              </div>
              <div className="editor-row-3">
                <input
                  placeholder="Valor (ej: 80, 350, 900)"
                  value={cifra.valor}
                  onChange={(event) => updateCifra(index, { valor: event.target.value })}
                />
                <input
                  placeholder="Unidad (ej: millones US$, veces)"
                  value={cifra.unidad}
                  onChange={(event) => updateCifra(index, { unidad: event.target.value })}
                />
                <input
                  placeholder="Período o alcance (ej: 2026)"
                  value={cifra.periodo}
                  onChange={(event) => updateCifra(index, { periodo: event.target.value })}
                />
              </div>
              <div className="editor-row-2">
                <input
                  placeholder="Base comparativa o fuente metodológica"
                  value={cifra.base_comparativa}
                  onChange={(event) => updateCifra(index, { base_comparativa: event.target.value })}
                />
                <input
                  type="url"
                  placeholder="https://... (fuente de la cifra)"
                  value={cifra.url}
                  onChange={(event) => updateCifra(index, { url: event.target.value })}
                />
              </div>
            </div>
          ))}
          {cifras.length < 10 && (
            <button type="button" className="secondary" onClick={() => setCifras((prev) => [...prev, { valor: '', unidad: '', periodo: '', base_comparativa: '', url: '' }])}>
              + Agregar cifra
            </button>
          )}
        </fieldset>

        {!validation.success && (
          <div className="validator-panel error" role="status" aria-live="polite">
            <strong>Falta completar antes de habilitar &laquo;Generar borrador&raquo;:</strong>
            <ul>
              {Array.from(new Set(missingIssues)).slice(0, 7).map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        {validation.success && (
          <div className="validator-panel ok" role="status">
            <strong>
              Auditoría completa: {defGenero.label} · {formato === 'informe' ? `Informe verificado (7 párrafos, ${regla.total.min}–${regla.total.max} pal.)` : `Nota breve (4 párrafos, ${regla.total.min}–${regla.total.max} pal.)`}.
            </strong>
          </div>
        )}

        <button type="submit" disabled={!validation.success || busy || Boolean(preanalyzing)}>
          {busy ? 'Generando y validando…' : 'Generar borrador'}
        </button>
      </form>

      {success && <p role="status">{success}</p>}
      {error && (
        <div role="alert" className="admin-error">
          <p style={{ margin: 0 }}>{error}</p>
          {errorDetails.length > 0 && (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
              {errorDetails.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
