'use client';

import { useState, type FormEvent } from 'react';
import { toLocalDateTimeInputValue } from '../lib/local-datetime';

const MAX_TOPIC = 240;
const MAX_FACTS = 8;
const GDELT_NAME = 'GDELT Project (GDELT DOC 2.0)';
const GDELT_URL = 'https://www.gdeltproject.org/';

type DiscoveredCandidate = {
  id: string;
  origin: 'gdelt' | 'rss';
  publisher: string;
  title: string;
  sourceUrl: string;
  observedAt: string | null;
};

function errorMessage(code: string): string {
  switch (code) {
    case 'admin_authentication_required': return 'La sesión de administrador no está verificada. Volvé a iniciar sesión.';
    case 'preview_generation_disabled': return 'La generación no está habilitada en este Preview.';
    case 'primary_evidence_required': return 'Agregá al menos una fuente primaria verificada.';
    case 'invalid_primary_evidence': return 'Revisá el identificador, URL HTTPS, fecha y hechos verificados.';
    case 'model_draft_failed_editorial_validation': return 'El borrador no superó la validación editorial y no se guardó.';
    case 'model_added_unverified_editorial_material': return 'El borrador incluyó citas o titulares y fue rechazado sin guardarse.';
    case 'model_added_unverified_source': return 'El modelo añadió una fuente no autorizada; no se guardó.';
    case 'rss_headline_overlap': return 'Se detectó una coincidencia con el titular RSS; no se guardó.';
    case 'editorial_draft_generation_unavailable': return 'La generación o el guardado no están disponibles. No se confirmó ningún borrador.';
    default: return `No se pudo generar el borrador (${code || 'error'}). No se confirmó que se haya guardado.`;
  }
}

export function EditorialDraftForm({ onCreated }: { onCreated: () => Promise<void> }) {
  const [topic, setTopic] = useState('');
  const [outlet, setOutlet] = useState('');
  const [primaryUrl, setPrimaryUrl] = useState('');
  const [checkedAt, setCheckedAt] = useState(() => toLocalDateTimeInputValue(new Date()));
  const [facts, setFacts] = useState('');
  const [headline, setHeadline] = useState('');
  const [signalOutlet, setSignalOutlet] = useState('');
  const [signalUrl, setSignalUrl] = useState('');
  const [fromGdelt, setFromGdelt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [radarQuery, setRadarQuery] = useState('');
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [proposeBusy, setProposeBusy] = useState(false);
  const [discoverError, setDiscoverError] = useState('');
  const [candidates, setCandidates] = useState<DiscoveredCandidate[]>([]);
  const [discoverStats, setDiscoverStats] = useState<{ gdeltCount: number; rssCount: number; errors: number } | null>(null);

  async function runAutoProposals() {
    if (proposeBusy || busy) return;
    const confirmed = window.confirm('Se buscarán temas recientes en GDELT y RSS y se generarán hasta 2 borradores pendientes (tope diario de 3) usando Gemini. Ninguno se publicará automáticamente. ¿Continuar?');
    if (!confirmed) return;
    setProposeBusy(true);
    setDiscoverError('');
    setSuccess('');
    try {
      const response = await fetch('/api/admin/editorial/propose', { method: 'POST', cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(response.status === 401 ? 'Sesión expirada. Volvé a iniciar sesión.' : 'No se pudieron generar las propuestas desde el radar.');
      }
      if (data.skipped_reason === 'daily_proposal_cap_reached') {
        setSuccess(`Tope diario alcanzado (${data.used_today}/${data.daily_cap} propuestas hoy). No se llamó a Gemini.`);
      } else {
        setSuccess(`Se crearon ${data.created ?? 0} propuestas pendientes en la bandeja (${data.used_today ?? 0}/${data.daily_cap ?? 3} hoy).`);
      }
      await onCreated();
    } catch (cause) {
      setDiscoverError(cause instanceof Error ? cause.message : 'Error generando propuestas.');
    } finally {
      setProposeBusy(false);
    }
  }

  async function runDiscovery() {
    if (discoverBusy) return;
    setDiscoverBusy(true);
    setDiscoverError('');
    try {
      const qs = radarQuery.trim() ? `?q=${encodeURIComponent(radarQuery.trim())}` : '';
      const response = await fetch(`/api/admin/editorial/discover${qs}`, { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(response.status === 401 ? 'Sesión expirada. Volvé a iniciar sesión.' : 'No se pudo consultar GDELT / RSS en este Preview.');
      }
      setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
      setDiscoverStats(data.stats ?? null);
    } catch (cause) {
      setDiscoverError(cause instanceof Error ? cause.message : 'Error consultando fuentes.');
    } finally {
      setDiscoverBusy(false);
    }
  }

  function applyCandidate(item: DiscoveredCandidate) {
    setTopic(`Análisis de encuadre sobre: ${item.title}`.slice(0, MAX_TOPIC));
    setOutlet(item.publisher.slice(0, 120));
    setPrimaryUrl(item.sourceUrl);
    setCheckedAt(toLocalDateTimeInputValue(new Date()));
    setFacts([
      item.origin === 'gdelt'
        ? `El enlace publicado por ${item.publisher} fue detectado mediante el índice abierto GDELT Project.`
        : `El titular fue detectado en el feed RSS oficial de ${item.publisher}.`,
      'Revisar y resumir aquí los hechos verificados directamente en el documento o cobertura original.',
    ].join('\n'));
    setHeadline(item.title.slice(0, 300));
    setSignalOutlet(item.publisher.slice(0, 120));
    setSignalUrl(item.sourceUrl);
    setFromGdelt(item.origin === 'gdelt');
    setError('');
    setSuccess('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(''); setSuccess('');
    const cleanTopic = topic.trim();
    const factList = facts.split('\n').map((fact) => fact.trim()).filter(Boolean);
    if (!cleanTopic || cleanTopic.length > MAX_TOPIC) { setError('El tema es obligatorio y debe tener como máximo 240 caracteres.'); return; }
    if (factList.length < 1 || factList.length > MAX_FACTS || factList.some((fact) => fact.length < 12 || fact.length > 500)) { setError('Ingresá de 1 a 8 hechos verificados; cada uno entre 12 y 500 caracteres.'); return; }
    if (!outlet.trim() || outlet.trim().length > 120) { setError('Ingresá el nombre de la fuente primaria consultada.'); return; }
    if (!/^https:\/\//i.test(primaryUrl.trim())) { setError('La URL de la fuente primaria debe comenzar con https://.'); return; }
    const hasSignal = headline.trim() || signalOutlet.trim() || signalUrl.trim();
    if (hasSignal && (!headline.trim() || !signalOutlet.trim() || !/^https:\/\//i.test(signalUrl.trim()))) { setError('Si agregás una señal RSS/GDELT, completá titular, medio y URL HTTPS. Solo metadatos: no pegues cuerpo, extractos ni imágenes.'); return; }
    const confirmed = window.confirm('Esto hará dos pasadas de Gemini (máximo 4 intentos HTTP) y puede consumir cuota. ¿Confirmás generar el borrador en Preview? Quedará pending y no se publicará.');
    if (!confirmed) return;
    setBusy(true);
    try {
      const checkedIso = new Date(checkedAt).toISOString();
      const primaryEvidence = [
        ...(fromGdelt ? [{
          id: 'gdelt-project',
          outlet: GDELT_NAME,
          url: GDELT_URL,
          checkedAt: checkedIso,
          verifiedFacts: [
            `El índice abierto GDELT Project registró este enlace del dominio ${outlet.trim()} en su monitoreo global.`,
            'GDELT aporta únicamente metadatos de descubrimiento sin texto completo del artículo.',
          ],
        }] : []),
        {
          id: 'primary-1',
          outlet: outlet.trim(),
          url: primaryUrl.trim(),
          checkedAt: checkedIso,
          verifiedFacts: factList,
        },
      ];
      const payload = {
        topic: cleanTopic,
        radarSignals: hasSignal ? [{ title: headline.trim(), outlet: signalOutlet.trim(), url: signalUrl.trim() }] : [],
        primaryEvidence,
      };
      const response = await fetch('/api/admin/editorial/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorMessage(typeof result.error === 'string' ? result.error : 'error'));
      setSuccess(`Borrador ${result.id ? `#${result.id} ` : ''}guardado como pendiente de revisión. No se publicó.`);
      setTopic(''); setOutlet(''); setPrimaryUrl(''); setFacts(''); setHeadline(''); setSignalOutlet(''); setSignalUrl(''); setFromGdelt(false);
      await onCreated();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error inesperado. No se confirmó el resultado.'); }
    finally { setBusy(false); }
  }

  return <section className="panel" aria-labelledby="new-draft-heading">
    <h2 id="new-draft-heading">Crear borrador para revisión</h2>
    <p>Generación manual con Gemini (2 pasadas, tope de 4 intentos HTTP) y descubrimiento por metadatos en GDELT y RSS. El resultado queda pendiente y no se publica.</p>

    <div className="radar-box">
      <div className="radar-box-head">
        <div>
          <strong>Radar de temas (GDELT + RSS en español)</strong>
          <small>Consulta solo titulares y URLs; cuando el tema proviene de GDELT se incluye su atribución automática.</small>
        </div>
        <div className="radar-controls">
          <input
            type="search"
            aria-label="Buscar tema en GDELT"
            placeholder="Filtro opcional en GDELT (ej: presupuesto)"
            value={radarQuery}
            onChange={(event) => setRadarQuery(event.target.value)}
          />
          <button type="button" className="secondary" disabled={discoverBusy || proposeBusy} onClick={() => void runDiscovery()}>
            {discoverBusy ? 'Buscando…' : 'Buscar en GDELT y RSS'}
          </button>
          <button type="button" disabled={proposeBusy || discoverBusy || busy} onClick={() => void runAutoProposals()}>
            {proposeBusy ? 'Generando propuestas…' : 'Generar 2 propuestas ahora'}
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
              <button type="button" className="secondary" onClick={() => applyCandidate(item)}>
                Usar tema
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>

    <form onSubmit={(event) => void submit(event)}>
      {fromGdelt && (
        <p className="gdelt-notice">
          Origen GDELT activo: al generar este borrador se citará automáticamente a <strong>{GDELT_NAME}</strong> en las fuentes verificadas.{' '}
          <button type="button" className="link-reset" onClick={() => setFromGdelt(false)}>Quitar</button>
        </p>
      )}
      <label htmlFor="draft-topic">Tema</label>
      <input id="draft-topic" required maxLength={MAX_TOPIC} value={topic} onChange={(event) => setTopic(event.target.value)} />
      <fieldset>
        <legend>Fuente primaria verificada</legend>
        <label htmlFor="primary-outlet">Organismo o fuente</label>
        <input id="primary-outlet" required maxLength={120} value={outlet} onChange={(event) => setOutlet(event.target.value)} />
        <label htmlFor="primary-url">URL consultada (HTTPS)</label>
        <input id="primary-url" type="url" required pattern="https://.*" value={primaryUrl} onChange={(event) => setPrimaryUrl(event.target.value)} />
        <label htmlFor="primary-checked">Fecha y hora de consulta</label>
        <input id="primary-checked" type="datetime-local" required value={checkedAt} onChange={(event) => setCheckedAt(event.target.value)} />
        <label htmlFor="primary-facts">Hechos comprobados, uno por línea (1–8)</label>
        <textarea id="primary-facts" required rows={5} value={facts} onChange={(event) => setFacts(event.target.value)} aria-describedby="facts-help" />
        <small id="facts-help">No pegues párrafos, documentos completos ni texto protegido: resumí tus notas de verificación.</small>
      </fieldset>
      <details>
        <summary>Señal RSS / GDELT opcional — solo metadatos</summary>
        <p>No es evidencia. Ingresá únicamente titular, medio y URL. Nunca pegues el cuerpo, extractos ni imágenes.</p>
        <label htmlFor="signal-headline">Titular</label>
        <input id="signal-headline" maxLength={300} value={headline} onChange={(event) => setHeadline(event.target.value)} />
        <label htmlFor="signal-outlet">Medio</label>
        <input id="signal-outlet" maxLength={120} value={signalOutlet} onChange={(event) => setSignalOutlet(event.target.value)} />
        <label htmlFor="signal-url">URL de la señal (HTTPS)</label>
        <input id="signal-url" type="url" pattern="https://.*" value={signalUrl} onChange={(event) => setSignalUrl(event.target.value)} />
      </details>
      <button type="submit" disabled={busy}>{busy ? 'Generando y validando…' : 'Generar borrador pendiente'}</button>
    </form>
    {success && <p role="status">{success}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
