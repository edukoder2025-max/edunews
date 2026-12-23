'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { NotasEditorSchema, type ClaseFuenteType, type FuenteNota } from '../lib/editorial-schemas';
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

const GDELT_NAME = 'GDELT Project (GDELT DOC 2.0)';
const GDELT_URL = 'https://www.gdeltproject.org/';

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyFuente(clase: ClaseFuenteType = 'fuente_primaria'): FuenteRow {
  return {
    url: '',
    clase,
    titulo_corto: '',
    organismo_o_medio: '',
    fecha_documento: todayIsoDate(),
    revisada: false,
  };
}

function errorMessage(code: string): string {
  switch (code) {
    case 'admin_authentication_required': return 'La sesión de administrador no está verificada. Volvé a iniciar sesión.';
    case 'preview_generation_disabled': return 'La generación no está habilitada en este entorno.';
    case 'invalid_editor_notes': return 'Las notas del editor están incompletas o no cumplen el esquema.';
    case 'notas_insuficientes': return 'El modelo consideró que las notas no alcanzan para cubrir todos los bloques obligatorios. Podés ampliar las observaciones o probar el formato Nota breve (4 párrafos).';
    case 'borrador_invalido': return 'El borrador generado no superó el validador editorial tras los reintentos y no se guardó.';
    case 'editorial_draft_generation_unavailable': return 'La generación o el guardado no están disponibles. No se confirmó ningún borrador.';
    default: return `No se pudo generar el borrador (${code || 'error'}). No se confirmó que se haya guardado.`;
  }
}

export function EditorialDraftForm({ onCreated }: { onCreated: () => Promise<void> }) {
  const [formato, setFormato] = useState<Formato>('informe');
  const [editor, setEditor] = useState('Redacción El Irónico');
  const [observaciones, setObservaciones] = useState<string[]>(['', '', '']);
  const [queFalta, setQueFalta] = useState('');
  const [citas, setCitas] = useState<CitaRow[]>([]);
  const [cifras, setCifras] = useState<CifraRow[]>([]);
  const [fuentes, setFuentes] = useState<FuenteRow[]>([
    emptyFuente('fuente_primaria'),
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

  const maxObs = formato === 'nota_breve' ? 5 : 8;
  const maxCitas = formato === 'nota_breve' ? 3 : 6;

  const draftPayload = useMemo(() => {
    const cleanObs = observaciones.map((o) => o.trim()).filter(Boolean);
    const cleanCitas = citas
      .filter((c) => c.texto.trim() || c.url.trim())
      .map((c) => ({ texto: c.texto.trim(), url: c.url.trim() }));
    const cleanCifras = cifras
      .filter((c) => c.valor.trim() || c.unidad.trim() || c.periodo.trim() || c.url.trim())
      .map((c) => ({
        valor: c.valor.trim(),
        unidad: c.unidad.trim(),
        periodo: c.periodo.trim(),
        base_comparativa: c.base_comparativa.trim() ? c.base_comparativa.trim() : null,
        url: c.url.trim(),
      }));
    const cleanFuentes: FuenteNota[] = fuentes
      .filter((f) => f.url.trim() || f.titulo_corto.trim() || f.organismo_o_medio.trim())
      .map((f) => ({
        url: f.url.trim(),
        clase: f.clase,
        titulo_corto: f.titulo_corto.trim(),
        organismo_o_medio: f.organismo_o_medio.trim(),
        fecha_documento: f.fecha_documento.trim(),
        revisada_por: f.revisada ? (editor.trim() || 'Redacción El Irónico') : null,
        revisada_en: f.revisada ? new Date().toISOString() : null,
      }));
    return {
      formato,
      observaciones: cleanObs,
      que_falta: queFalta.trim(),
      citas: cleanCitas,
      cifras: cleanCifras,
      fuentes: cleanFuentes,
      editor: editor.trim(),
    };
  }, [formato, observaciones, queFalta, citas, cifras, fuentes, editor]);

  const validation = useMemo(() => NotasEditorSchema.safeParse(draftPayload), [draftPayload]);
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

  function applyCandidateAsCoverage(item: DiscoveredCandidate) {
    const fecha = item.observedAt && !Number.isNaN(Date.parse(item.observedAt))
      ? new Date(item.observedAt).toISOString().slice(0, 10)
      : todayIsoDate();
    const coverageRow: FuenteRow = {
      url: item.sourceUrl,
      clase: 'cobertura_analizada',
      titulo_corto: item.title.trim().slice(0, 120),
      organismo_o_medio: item.publisher.trim().slice(0, 120),
      fecha_documento: fecha,
      revisada: false,
    };
    setFuentes((prev) => {
      const withoutEmptyCoverage = prev.filter((f) => !(f.clase === 'cobertura_analizada' && !f.url.trim() && !f.titulo_corto.trim()));
      const next = [...withoutEmptyCoverage, coverageRow];
      if (item.origin === 'gdelt' && !next.some((f) => f.url === GDELT_URL)) {
        next.push({
          url: GDELT_URL,
          clase: 'contexto',
          titulo_corto: 'Descubrimiento de cobertura en índice abierto GDELT DOC 2.0',
          organismo_o_medio: GDELT_NAME,
          fecha_documento: fecha,
          revisada: false,
        });
      }
      return next;
    });
    setError('');
    setSuccess('Cobertura agregada como "cobertura_analizada" sin revisar. Recordá cargar y revisar al menos una fuente primaria.');
  }

  function changeFormato(next: Formato) {
    setFormato(next);
    if (next === 'nota_breve') {
      setObservaciones((prev) => prev.slice(0, 5));
      setCitas((prev) => prev.slice(0, 3));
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
    if (busy || !validation.success) return;
    setError('');
    setErrorDetails([]);
    setSuccess('');

    const confirmed = window.confirm(
      `Se generará un borrador en formato "${formato}" exclusivamente a partir de tus notas (tope de 4 intentos HTTP a Gemini). Quedará pendiente y no se publicará. ¿Confirmar?`,
    );
    if (!confirmed) return;

    setBusy(true);
    try {
      const response = await fetch('/api/admin/editorial/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(validation.data),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const msg = errorMessage(typeof result.error === 'string' ? result.error : 'error');
        const rawDetails = Array.isArray(result.errores)
          ? result.errores.filter((e: unknown): e is string => typeof e === 'string')
          : Array.isArray(result.detalles)
            ? result.detalles.filter((e: unknown): e is string => typeof e === 'string')
            : [];
        const details = rawDetails.filter((d: string) => !msg.includes(d));
        setErrorDetails(details);
        throw new Error(msg);
      }
      setSuccess(
        `Borrador ${result.id ? `#${result.id} ` : ''}(${result.formato ?? formato}) guardado como pendiente de revisión. Total: ${result.metricas?.totalPalabras ?? 0} palabras.`,
      );
      setObservaciones(['', '', '']);
      setQueFalta('');
      setCitas([]);
      setCifras([]);
      setFuentes([emptyFuente('fuente_primaria'), emptyFuente('cobertura_analizada')]);
      await onCreated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Error inesperado. No se confirmó el resultado.');
    } finally {
      setBusy(false);
    }
  }

  const regla = REGLAS[formato];

  return (
    <section className="panel" aria-labelledby="new-draft-heading">
      <h2 id="new-draft-heading">Notas del editor — Nuevo borrador</h2>
      <p>
        Nada se escribe a partir de una URL: el generador redacta exclusivamente a partir de tus notas revisadas.
        Sin fuente primaria revisada por una persona no se habilita la generación ni la publicación.
      </p>

      <div className="radar-box">
        <div className="radar-box-head">
          <div>
            <strong>Radar de coberturas (solo lectura · GDELT + RSS)</strong>
            <small>Sirve únicamente para descubrir piezas a analizar. Al cargarlas entran como &laquo;cobertura_analizada&raquo; sin revisar, nunca como fuente primaria.</small>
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
            {candidates.map((item) => (
              <li key={item.id}>
                <div>
                  <span className={`admin-pill ${item.origin === 'gdelt' ? 'gdelt' : 'approved'}`}>
                    {item.origin === 'gdelt' ? 'GDELT' : 'RSS'}
                  </span>
                  <b>{item.title}</b>
                  <small>{item.publisher} · {item.sourceUrl}</small>
                </div>
                <button type="button" className="secondary" onClick={() => applyCandidateAsCoverage(item)}>
                  Cargar como cobertura analizada
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form onSubmit={(event) => void submit(event)} className="editor-notes-form">
        <div className="editor-row-2">
          <fieldset>
            <legend>1. Formato</legend>
            <div className="format-selector" role="radiogroup" aria-label="Formato editorial">
              <label className={`format-option ${formato === 'informe' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="formato"
                  value="informe"
                  checked={formato === 'informe'}
                  onChange={() => changeFormato('informe')}
                />
                <strong>Informe</strong>
                <small>7 párrafos · 500–750 pal. (límite {regla.total.min}–{regla.total.max}) · requiere fuente primaria + cobertura analizada</small>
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
                <small>4 párrafos · 250–350 pal. · requiere fuente primaria revisada</small>
              </label>
            </div>
          </fieldset>

          <fieldset>
            <legend>2. Editor que firma</legend>
            <label htmlFor="editor-name">Firma editorial</label>
            <input
              id="editor-name"
              required
              minLength={2}
              value={editor}
              onChange={(event) => setEditor(event.target.value)}
            />
            <small>Aparecerá al pie de la nota y en el registro de revisión.</small>
          </fieldset>
        </div>

        <fieldset>
          <legend>3. Fuentes clasificadas y revisadas ({fuentes.length})</legend>
          {fuentes.map((fuente, index) => (
            <div className="editor-subcard" key={index}>
              <div className="editor-subcard-head">
                <span className={`source-class-badge ${fuente.clase}`}>
                  {fuente.clase === 'fuente_primaria' ? 'Fuente primaria' : fuente.clase === 'cobertura_analizada' ? 'Cobertura analizada' : 'Contexto'}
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
                    <option value="fuente_primaria">fuente_primaria (documento / dato original)</option>
                    <option value="cobertura_analizada">cobertura_analizada (nota del medio)</option>
                    <option value="contexto">contexto (antecedente / glosario)</option>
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
                  <label htmlFor={`fuente-url-${index}`}>URL (HTTPS)</label>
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
                <span>Abrí y revisé personalmente este documento original ({fuente.revisada ? `revisada por ${editor.trim() || 'editor'}` : 'sin revisar'}).</span>
              </label>
            </div>
          ))}
          <div className="admin-actions">
            <button type="button" className="secondary" onClick={() => setFuentes((prev) => [...prev, emptyFuente('fuente_primaria')])}>
              + Fuente primaria
            </button>
            <button type="button" className="secondary" onClick={() => setFuentes((prev) => [...prev, emptyFuente('cobertura_analizada')])}>
              + Cobertura analizada
            </button>
            <button type="button" className="secondary" onClick={() => setFuentes((prev) => [...prev, emptyFuente('contexto')])}>
              + Contexto
            </button>
          </div>
        </fieldset>

        <fieldset>
          <legend>4. Observaciones del editor (3 a {maxObs})</legend>
          <small>Frases concretas escritas tras leer las fuentes (mínimo 15 caracteres cada una). Incluí aquí cualquier fecha o año que deba aparecer en la nota.</small>
          {observaciones.map((obs, index) => (
            <div className="editor-inline-row" key={index}>
              <input
                aria-label={`Observación ${index + 1}`}
                placeholder={`Observación ${index + 1} (ej: El titular presenta X como resultado, pero el documento lo califica como estimación.)`}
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
          <legend>5. Qué falta</legend>
          <label htmlFor="que-falta">Descripción de lo que la cobertura omite y el documento sí trae (mín. 20 caracteres)</label>
          <textarea
            id="que-falta"
            rows={3}
            value={queFalta}
            onChange={(event) => setQueFalta(event.target.value)}
          />
        </fieldset>

        <fieldset>
          <legend>6. Citas textuales opcionales (hasta {maxCitas}, máx. 15 palabras c/u)</legend>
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
                    placeholder="Cita exacta sin comillas"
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
              + Agregar cita
            </button>
          )}
        </fieldset>

        <fieldset>
          <legend>7. Cifras opcionales (hasta 10)</legend>
          <small>Toda cifra que aparezca en el borrador debe figurar en las notas con valor, unidad, período y enlace.</small>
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
                  placeholder="Valor (ej: -20,7)"
                  value={cifra.valor}
                  onChange={(event) => updateCifra(index, { valor: event.target.value })}
                />
                <input
                  placeholder="Unidad (ej: % o toneladas)"
                  value={cifra.unidad}
                  onChange={(event) => updateCifra(index, { unidad: event.target.value })}
                />
                <input
                  placeholder="Período (ej: noviembre 2026)"
                  value={cifra.periodo}
                  onChange={(event) => updateCifra(index, { periodo: event.target.value })}
                />
              </div>
              <div className="editor-row-2">
                <input
                  placeholder="Base comparativa (opcional)"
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
              {Array.from(new Set(missingIssues)).slice(0, 6).map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        {validation.success && (
          <div className="validator-panel ok" role="status">
            <strong>Notas completas y válidas para {formato === 'informe' ? 'Informe (7 párrafos)' : 'Nota breve (4 párrafos)'}.</strong>
          </div>
        )}

        <button type="submit" disabled={!validation.success || busy}>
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
