'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  REQUIRED_VARIABLES_STATUS_NOTE,
  persistenceStatusSummary,
  requiredVariablesNote,
  requiredVariablesStatus,
  type RuntimeCheckSummary,
} from '../lib/admin-settings-status';
import {
  construirTextoNotas,
  GENERO_DEFINICIONES,
  GENERO_PIEZA_DEFINICIONES,
  normalizeTablaContrasteRow,
  NotasEditorSchema,
  type CifraNota,
  type CitaNota,
  type CriticaInforme,
  type FuenteNota,
  type GeneroPeriodistico,
  type GeneroPieza,
  type PersonaVerificada,
  type TablaContrasteFila,
} from '../lib/editorial-schemas';
import type { OutletConcentrationSummary } from '../lib/editorial-concentration';
import {
  BLOQUE_ETIQUETAS,
  CHECKLIST_EDITOR,
  contarPalabras,
  REGLAS,
  validarBorrador,
  type Formato,
} from '../lib/editorial-validator';
import { AdminPwa } from './admin-pwa';
import { AdminPipelineWorkspace, type AdminSection } from './admin-pipeline-workspace';
import {
  DEFAULT_EDITORIAL_OWNER_NAME,
  DEFAULT_PUBLIC_CONTACT_EMAIL,
  INTERNAL_EDITORIAL_NOTICES,
} from '../lib/seo-config';

type Item = {
  id: string;
  entity?: string;
  title: string;
  kind: string;
  status: 'pending' | 'approved' | 'rejected' | 'published' | 'despublicado';
  slug?: string;
  formato?: Formato | null;
  genero?: GeneroPeriodistico | null;
  generoPieza?: GeneroPieza | null;
  bajada?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  publishedAt?: string | null;
  unpublishedAt?: string | null;
  unpublishReason?: string | null;
  summary: string;
  sourceLabel: string;
  submittedAt: string;
};

type ParsedDraft = {
  isStructured: boolean;
  formato: Formato | null;
  genero: GeneroPeriodistico | null;
  generoPieza: GeneroPieza | null;
  titulo: string;
  bajada: string;
  titularAnalizado: string | null;
  actoresClave: string[];
  personasVerificadas: PersonaVerificada[];
  parrafos: string[];
  tablaContraste: TablaContrasteFila[];
  criteriosAplicados: string[];
  criteriosExcluidos: string[];
  reportText: string;
  comparisonText: string;
  editor: string;
  notasEditor: { observaciones: string[]; que_falta: string } | null;
  criticas: CriticaInforme[];
  fuentes: FuenteNota[];
  citas: CitaNota[];
  cifras: CifraNota[];
  legacySources: Array<{ outlet: string; url: string }>;
};

type Props = { view: 'dashboard' | 'detail' | 'settings'; itemId?: string };

function classLabel(clase: FuenteNota['clase']): string {
  switch (clase) {
    case 'fuente_primaria': return 'Fuente primaria';
    case 'fuente_declarativa': return 'Fuente declarativa';
    case 'cobertura_analizada': return 'Cobertura analizada';
    case 'contexto': return 'Contexto';
  }
}

function validGenero(value: unknown): GeneroPeriodistico | null {
  switch (value) {
    case 'noticia_dura':
    case 'reportaje':
    case 'entrevista':
    case 'opinion':
    case 'gacetilla':
      return value;
    default:
      return null;
  }
}

function validGeneroPieza(value: unknown): GeneroPieza | null {
  switch (value) {
    case 'noticia_dura':
    case 'analisis':
    case 'entretenimiento_celebridades':
    case 'opinion':
    case 'otro':
      return value;
    default:
      return null;
  }
}

function parseDraftSummary(
  summary: string,
  fallbackTitle = '',
  fallbackFormato?: Formato | null,
  fallbackGenero?: GeneroPeriodistico | null,
  fallbackBajada?: string | null,
  fallbackGeneroPieza?: GeneroPieza | null,
): ParsedDraft | null {
  if (!summary.trim().startsWith('{')) return null;
  try {
    const parsed = JSON.parse(summary) as {
      formato?: unknown;
      genero?: unknown;
      genero_pieza?: unknown;
      titulo?: unknown;
      bajada?: unknown;
      parrafos?: unknown;
      tabla_contraste?: unknown;
      criterios_aplicados?: unknown;
      criterios_excluidos?: unknown;
      report_text?: unknown;
      comparison_text?: unknown;
      editor?: unknown;
      notas_editor?: { genero?: unknown; genero_pieza?: unknown; titular_analizado?: unknown; actores_clave?: unknown; personas_verificadas?: unknown; observaciones?: unknown; que_falta?: unknown };
      criticas?: unknown;
      fuentes?: unknown;
      citas?: unknown;
      cifras?: unknown;
      data_sources?: unknown;
    };
    const formato: Formato | null =
      parsed.formato === 'informe' || parsed.formato === 'nota_breve'
        ? parsed.formato
        : (fallbackFormato ?? null);
    const genero = validGenero(parsed.genero) ?? validGenero(parsed.notas_editor?.genero) ?? fallbackGenero ?? null;
    const generoPieza = validGeneroPieza(parsed.genero_pieza) ?? validGeneroPieza(parsed.notas_editor?.genero_pieza) ?? fallbackGeneroPieza ?? null;
    const parrafos = Array.isArray(parsed.parrafos)
      ? parsed.parrafos.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];
    const reportText = typeof parsed.report_text === 'string' && parsed.report_text.trim()
      ? parsed.report_text
      : parrafos.join('\n\n');
    if (!reportText && parrafos.length === 0) return null;

    const fuentes = Array.isArray(parsed.fuentes)
      ? (parsed.fuentes as FuenteNota[]).filter((f) => Boolean(f) && typeof f.url === 'string' && typeof f.clase === 'string')
      : [];
    const legacySources = Array.isArray(parsed.data_sources)
      ? parsed.data_sources
          .filter((s): s is { outlet: string; source_url: string } => Boolean(s) && typeof s === 'object' && typeof (s as { outlet?: unknown }).outlet === 'string' && typeof (s as { source_url?: unknown }).source_url === 'string')
          .map((s) => ({ outlet: s.outlet, url: s.source_url }))
      : [];
    const citas = Array.isArray(parsed.citas)
      ? (parsed.citas as CitaNota[]).filter((c) => Boolean(c) && typeof c.texto === 'string' && typeof c.url === 'string')
      : [];
    const cifras = Array.isArray(parsed.cifras)
      ? (parsed.cifras as CifraNota[]).filter((c) => Boolean(c) && typeof c.valor === 'string' && typeof c.unidad === 'string')
      : [];
    const tablaContraste = Array.isArray(parsed.tabla_contraste)
      ? parsed.tabla_contraste
          .map((row) => normalizeTablaContrasteRow(row))
          .filter((row): row is TablaContrasteFila => row !== null)
      : [];
    const criteriosAplicados = Array.isArray(parsed.criterios_aplicados)
      ? parsed.criterios_aplicados.filter((c): c is string => typeof c === 'string')
      : [];
    const criteriosExcluidos = Array.isArray(parsed.criterios_excluidos)
      ? parsed.criterios_excluidos.filter((c): c is string => typeof c === 'string')
      : [];
    const notasEditor = parsed.notas_editor && Array.isArray(parsed.notas_editor.observaciones) && typeof parsed.notas_editor.que_falta === 'string'
      ? {
          observaciones: parsed.notas_editor.observaciones.filter((o): o is string => typeof o === 'string'),
          que_falta: parsed.notas_editor.que_falta,
        }
      : null;

    const titularAnalizado = parsed.notas_editor && typeof parsed.notas_editor.titular_analizado === 'string' && parsed.notas_editor.titular_analizado.trim()
      ? parsed.notas_editor.titular_analizado.trim()
      : null;
    const actoresClave = parsed.notas_editor && Array.isArray(parsed.notas_editor.actores_clave)
      ? parsed.notas_editor.actores_clave.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
      : [];

    const personasVerificadas = parsed.notas_editor && Array.isArray(parsed.notas_editor.personas_verificadas)
      ? (parsed.notas_editor.personas_verificadas as PersonaVerificada[]).filter((p) => Boolean(p) && typeof p.nombre === 'string')
      : [];
    const criticas = Array.isArray(parsed.criticas)
      ? (parsed.criticas as CriticaInforme[]).filter((c) => Boolean(c) && typeof c.que_afirma_nota === 'string')
      : [];

    return {
      isStructured: parrafos.length > 0 && Boolean(formato),
      formato,
      genero,
      generoPieza,
      titulo: typeof parsed.titulo === 'string' && parsed.titulo.trim() ? parsed.titulo : fallbackTitle,
      bajada: typeof parsed.bajada === 'string' ? parsed.bajada : (fallbackBajada ?? ''),
      titularAnalizado,
      actoresClave,
      personasVerificadas,
      parrafos: parrafos.length > 0 ? parrafos : reportText.split(/\n{2,}/).filter(Boolean),
      tablaContraste,
      criteriosAplicados,
      criteriosExcluidos,
      reportText,
      comparisonText: typeof parsed.comparison_text === 'string' ? parsed.comparison_text : '',
      editor: typeof parsed.editor === 'string' && parsed.editor.trim() ? parsed.editor.trim() : '',
      notasEditor,
      criticas,
      fuentes,
      citas,
      cifras,
      legacySources,
    };
  } catch {
    return null;
  }
}

function previewExcerpt(item: Item): string {
  if (item.bajada && item.bajada.trim()) return item.bajada.trim();
  const parsed = parseDraftSummary(item.summary, item.title, item.formato, item.genero, item.bajada);
  const text = (parsed ? (parsed.bajada || parsed.reportText) : item.summary).replace(/\s+/g, ' ').trim();
  return text.length > 220 ? `${text.slice(0, 220).trimEnd()}…` : text;
}

function statusLabel(status: Item['status']): string {
  switch (status) {
    case 'pending': return 'Pendiente';
    case 'approved': return 'Aprobado';
    case 'published': return 'Publicado';
    case 'despublicado': return 'Despublicado';
    case 'rejected': return 'Rechazado';
  }
}

function formatLabel(formato?: Formato | null): string {
  return formato === 'nota_breve' ? 'Nota breve' : 'Informe';
}

export function AdminWorkspace({ view, itemId }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [audit, setAudit] = useState<Array<{ itemId: string; decision: string; adminEmail: string; decidedAt: string; note: string | null }>>([]);
  const [concentration, setConcentration] = useState<OutletConcentrationSummary | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [publishErrors, setPublishErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('Conectando…');
  const [busy, setBusy] = useState(false);
  const [secretsConfigured, setSecretsConfigured] = useState<boolean | null>(null);
  const [newsletterConfigured, setNewsletterConfigured] = useState<boolean | null>(null);
  const [newsletterAutoEnabled, setNewsletterAutoEnabled] = useState<boolean>(false);
  const [donationsConfigured, setDonationsConfigured] = useState<boolean | null>(null);
  const [searchConsoleConfigured, setSearchConsoleConfigured] = useState<boolean | null>(null);
  const [gscSitemaps, setGscSitemaps] = useState<Array<{ path: string; lastSubmitted: string | null; errors: number; warnings: number }>>([]);
  const [gscCanonicalSitemap, setGscCanonicalSitemap] = useState<string>('');
  const [persistenceState, setPersistenceState] = useState<string>('not_verified_at_runtime');
  const [runtimeCheck, setRuntimeCheck] = useState<RuntimeCheckSummary | null>(null);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBajada, setEditBajada] = useState('');
  const [editParrafos, setEditParrafos] = useState<string[]>([]);
  const [editTablaContraste, setEditTablaContraste] = useState<TablaContrasteFila[]>([]);
  const [editReport, setEditReport] = useState('');
  const [editComparison, setEditComparison] = useState('');
  const [editStructured, setEditStructured] = useState(false);
  const [activeSection, setActiveSection] = useState<AdminSection>('aprobaciones');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [pipelineCounts, setPipelineCounts] = useState({
    candidatas: 0,
    cola: 0,
    revision: 0,
    operaciones: 0,
    publicados: 0,
    archivados: 0,
    hasConcentrationWarning: false,
  });
  const pending = useMemo(() => items.filter((item) => item.status === 'pending'), [items]);

  async function load() {
    setError('');
    setPublishErrors([]);
    try {
      if (view === 'settings') {
        const res = await fetch('/api/admin/settings', { cache: 'no-store' });
        if (!res.ok) throw new Error(res.status === 401 ? 'Acceso cerrado: no hay una sesión de administrador verificada.' : 'No se pudieron cargar los ajustes.');
        const data = await res.json();
        setSecretsConfigured(data.secretsConfigured === true);
        setNewsletterConfigured(data.newsletterConfigured === true);
        setNewsletterAutoEnabled(data.newsletterAutoEnabled === true);
        setDonationsConfigured(data.donationsConfigured === true);
        setSearchConsoleConfigured(data.searchConsoleConfigured === true);
        const nextPersistence = typeof data.persistence === 'string' ? data.persistence : 'not_verified_at_runtime';
        const nextCheck = data.runtimeCheck && typeof data.runtimeCheck === 'object' ? (data.runtimeCheck as RuntimeCheckSummary) : null;
        setPersistenceState(nextPersistence);
        setRuntimeCheck(nextCheck);
        const summary = persistenceStatusSummary(nextPersistence, nextCheck);
        setMessage(`Ajustes cargados · ${summary.status}; publicación automática, RSS automático y push desactivados.`);
        return;
      }
      const res = await fetch('/api/admin/queue', { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status === 401 ? 'Acceso cerrado: no hay una sesión de administrador verificada.' : 'No se pudo cargar la bandeja.');
      const data = await res.json();
      const list = Array.isArray(data.items) ? data.items as Item[] : [];
      setItems(list);
      setAudit(Array.isArray(data.audit) ? data.audit : []);
      setConcentration(data.concentration && typeof data.concentration === 'object' ? (data.concentration as OutletConcentrationSummary) : null);
      setSelected(itemId ? list.find((item) => item.id === itemId) ?? null : null);
      setMessage(data.mode === 'supabase-preview' ? 'Bandeja y auditoría persistentes · Preview aislado' : 'Bandeja cargada');
    } catch (cause) { setSecretsConfigured(null); setError(cause instanceof Error ? cause.message : 'Error inesperado'); setMessage('Sin conexión autorizada'); }
  }

  useEffect(() => { setEditing(false); void load(); }, [view, itemId]);

  useEffect(() => {
    let lastPing = Date.now();
    const keepSessionFresh = async () => {
      try {
        const res = await fetch('/api/admin/session', { cache: 'no-store' });
        if (res.ok) lastPing = Date.now();
      } catch {
        // Ignore transient offline states in background keepalive.
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPing > 15 * 60 * 1000) {
        void keepSessionFresh();
      }
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void keepSessionFresh();
      }
    }, 25 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  function startEditing(item: Item) {
    const parsed = parseDraftSummary(item.summary, item.title, item.formato, item.genero, item.bajada);
    setEditTitle(item.title);
    if (parsed?.isStructured) {
      setEditStructured(true);
      setEditBajada(parsed.bajada);
      setEditParrafos(parsed.parrafos);
      setEditTablaContraste(parsed.tablaContraste);
    } else {
      setEditStructured(false);
      setEditTablaContraste([]);
      setEditReport(parsed ? parsed.reportText : item.summary);
      setEditComparison(parsed ? parsed.comparisonText : '');
    }
    setError('');
    setPublishErrors([]);
    setEditing(true);
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true); setError(''); setMessage('Guardando cambios del borrador…');
    try {
      const payload = editStructured
        ? { titulo: editTitle, bajada: editBajada, parrafos: editParrafos, tabla_contraste: editTablaContraste }
        : { title: editTitle, reportText: editReport, comparisonText: editComparison };
      const response = await fetch(`/api/admin/items/${encodeURIComponent(selected.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === 'admin_authentication_required' ? 'Acceso cerrado: no hay una sesión de administrador verificada.' : 'No se pudieron guardar los cambios.');
      setEditing(false);
      setMessage('Borrador actualizado correctamente.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error inesperado'); }
    finally { setBusy(false); }
  }

  async function decide(decision: 'approve' | 'reject') {
    if (!selected || busy) return;
    setBusy(true); setError(''); setMessage('Registrando decisión…');
    try {
      const response = await fetch(`/api/admin/items/${encodeURIComponent(selected.id)}/${decision}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === 'admin_authentication_required' ? 'Acceso cerrado: no hay una sesión de administrador verificada.' : 'La decisión no se registró.');
      setMessage(`Decisión ${decision === 'approve' ? 'aprobada' : 'rechazada'} registrada; no se publicó nada.`);
      setNote(''); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error inesperado'); }
    finally { setBusy(false); }
  }

  async function publishSelected() {
    if (!selected || busy) return;
    const confirmed = window.confirm('¿Confirmás publicar este informe? Antes se volverá a validar contra el género, las notas, fuentes y reglas editoriales.');
    if (!confirmed) return;
    setBusy(true); setError(''); setPublishErrors([]); setMessage('Validando y publicando informe…');
    try {
      const response = await fetch(`/api/admin/items/${encodeURIComponent(selected.id)}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ note }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 422 && Array.isArray(result.errores)) {
          setPublishErrors(result.errores.filter((e: unknown): e is string => typeof e === 'string'));
          throw new Error('No se publicó: el informe no superó la validación editorial.');
        }
        throw new Error(result.error === 'admin_authentication_required' ? 'Acceso cerrado: no hay una sesión de administrador verificada.' : 'No se pudo publicar el informe.');
      }
      setMessage(`Informe publicado en ${typeof result.publishedUrl === 'string' ? result.publishedUrl : '/informes'}.`);
      setNote(''); setEditing(false); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error inesperado'); }
    finally { setBusy(false); }
  }

  async function unpublishSelected() {
    if (!selected || busy) return;
    const reason = window.prompt(
      '¿Retirar este informe del sitio público? Pasará a estado Despublicado (con noindex y retiro de portada, listados, sitemap y newsletter). Motivo:',
      'No cumple auditoría editorial vigente',
    );
    if (reason === null) return;
    setBusy(true); setError(''); setMessage('Retirando publicación…');
    try {
      const response = await fetch(`/api/admin/items/${encodeURIComponent(selected.id)}/unpublish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === 'admin_authentication_required' ? 'Acceso cerrado: no hay una sesión de administrador verificada.' : 'No se pudo retirar la publicación.');
      setMessage('Informe retirado del sitio público (estado: Despublicado).');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error inesperado'); }
    finally { setBusy(false); }
  }

  async function triggerNewsletter(action: 'test' | 'send') {
    if (busy) return;
    if (action === 'send') {
      const confirmed = window.confirm('¿Confirmás enviar ahora el boletín con los informes publicados que todavía no se enviaron?');
      if (!confirmed) return;
    }
    setBusy(true);
    setError('');
    setMessage(action === 'test' ? 'Enviando correo de prueba…' : 'Enviando boletín…');
    try {
      const response = await fetch('/api/admin/newsletter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401) throw new Error('Acceso cerrado: no hay una sesión de administrador verificada.');
        if (result.error === 'newsletter_not_configured') throw new Error('El proveedor de correo del newsletter no está configurado en este entorno.');
        const detail = typeof result.detail === 'string' && result.detail.trim() ? `: ${result.detail.trim()}` : '.';
        throw new Error(`No se pudo completar el envío del newsletter${detail}`);
      }
      if (result.skipped) {
        setMessage(result.reason === 'no_published_reports'
          ? 'No hay informes publicados para armar el boletín.'
          : 'No hay informes nuevos pendientes de envío.');
      } else if (action === 'test') {
        setMessage(`Correo de prueba enviado al administrador (${result.sentCount ?? 0} informe/s).`);
      } else {
        setMessage(`Boletín enviado (${result.sentCount ?? 0} informe/s nuevos).`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Error inesperado');
    } finally {
      setBusy(false);
    }
  }

  async function runSearchConsole(action: 'list' | 'submit_sitemap' | 'delete_sitemap', sitemapUrl?: string) {
    if (busy) return;
    if (action === 'delete_sitemap' && sitemapUrl) {
      const confirmed = window.confirm(`¿Quitar este sitemap de Google Search Console?\n${sitemapUrl}`);
      if (!confirmed) return;
    }
    setBusy(true);
    setError('');
    setMessage(
      action === 'list'
        ? 'Consultando sitemaps en Google Search Console…'
        : action === 'submit_sitemap'
          ? 'Enviando sitemap a Google Search Console…'
          : 'Quitando sitemap de Google Search Console…',
    );
    try {
      const response = action === 'list'
        ? await fetch('/api/admin/seo/search-console', { cache: 'no-store' })
        : await fetch('/api/admin/seo/search-console', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(action === 'delete_sitemap' ? { action, sitemapUrl } : { action }),
        });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        if (response.status === 401) throw new Error('Acceso cerrado: no hay una sesión de administrador verificada.');
        if (result.error === 'search_console_not_configured') throw new Error('Google Search Console no está configurado en este entorno.');
        const detail = typeof result.detail === 'string' && result.detail.trim() ? result.detail.trim() : 'la operación no pudo completarse';
        const sites = Array.isArray(result.availableSites) && result.availableSites.length > 0
          ? ` Propiedades visibles: ${result.availableSites.join(', ')}.`
          : '';
        throw new Error(`Error en Google Search Console: ${detail}.${sites}`);
      }
      if (action === 'list') {
        setGscSitemaps(Array.isArray(result.sitemaps) ? result.sitemaps : []);
        setGscCanonicalSitemap(typeof result.sitemapUrl === 'string' ? result.sitemapUrl : '');
        setMessage(`Search Console consultado: ${Array.isArray(result.sitemaps) ? result.sitemaps.length : 0} sitemap(s) registrados.`);
      } else if (action === 'submit_sitemap') {
        setMessage(`Sitemap enviado a Google Search Console: ${typeof result.sitemapUrl === 'string' ? result.sitemapUrl : ''}`);
      } else {
        setGscSitemaps((prev) => prev.filter((item) => item.path !== sitemapUrl));
        setMessage('Sitemap quitado de Google Search Console.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Error inesperado');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-dashboard">
      <AdminPwa />

      {/* Desktop Sidebar */}
      <aside className="admin-sidebar" aria-label="Navegación lateral de redacción">
        <div className="admin-sidebar-brand">
          <div className="admin-sidebar-logo">
            <span className="admin-sidebar-monogram" aria-hidden="true">EI</span>
            <div className="admin-sidebar-title">
              <strong>El Irónico</strong>
              <small>Mesa de Redacción</small>
            </div>
          </div>
          <div className="admin-sidebar-status">
            <span className="admin-status-dot" aria-hidden="true" />
            <span>Fase 16 · Israel Sarmiento</span>
          </div>
        </div>

        <nav className="admin-sidebar-nav" aria-label="Secciones editoriales">
          <div className="admin-sidebar-group-label">Mesa de Control</div>
          <button
            type="button"
            className={`admin-sidebar-link ${activeSection === 'aprobaciones' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('aprobaciones'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span className="admin-sidebar-link-icon">⚖️</span>
            <span className="admin-sidebar-link-text">
              <span>Aprobaciones Humanas</span>
              <small className="admin-sidebar-link-subtext">Propuestas y listos para firma</small>
            </span>
            {(pipelineCounts.candidatas + pipelineCounts.revision > 0) && (
              <span className={`admin-sidebar-link-badge ${pipelineCounts.revision > 0 ? 'highlight' : ''}`}>
                {pipelineCounts.revision > 0 ? `${pipelineCounts.revision} listos` : pipelineCounts.candidatas}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`admin-sidebar-link ${activeSection === 'taller' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('taller'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span className="admin-sidebar-link-icon">✍️</span>
            <span className="admin-sidebar-link-text">
              <span>Taller de Redacción</span>
              <small className="admin-sidebar-link-subtext">Encargos y piezas en proceso</small>
            </span>
            {pipelineCounts.cola > 0 && (
              <span className="admin-sidebar-link-badge">{pipelineCounts.cola}</span>
            )}
          </button>

          <div className="admin-sidebar-group-label" style={{ marginTop: 8 }}>Antigravity & Sistema</div>
          <button
            type="button"
            className={`admin-sidebar-link ${activeSection === 'antigravity' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('antigravity'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span className="admin-sidebar-link-icon">🤖</span>
            <span className="admin-sidebar-link-text">
              <span>Consola Antigravity</span>
              <small className="admin-sidebar-link-subtext">Tareas T1–T6 · Cadencia 1/día</small>
            </span>
            <span className="admin-sidebar-link-badge">1/día</span>
          </button>

          <button
            type="button"
            className={`admin-sidebar-link ${activeSection === 'salud' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('salud'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span className="admin-sidebar-link-icon">📊</span>
            <span className="admin-sidebar-link-text">
              <span>Salud & Concentración</span>
              <small className="admin-sidebar-link-subtext">Cupo 30d (≤40%) · Vigía</small>
            </span>
            {pipelineCounts.hasConcentrationWarning && (
              <span className="admin-sidebar-link-badge highlight">ALERTA</span>
            )}
          </button>

          <button
            type="button"
            className={`admin-sidebar-link ${activeSection === 'publicados' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('publicados'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span className="admin-sidebar-link-icon">📰</span>
            <span className="admin-sidebar-link-text">
              <span>Catálogo Editorial</span>
              <small className="admin-sidebar-link-subtext">En vivo y salidas laterales</small>
            </span>
            {pipelineCounts.publicados > 0 && (
              <span className="admin-sidebar-link-badge">{pipelineCounts.publicados}</span>
            )}
          </button>

          <div className="admin-sidebar-group-label" style={{ marginTop: 8 }}>Configuración</div>
          <Link
            href="/admin/settings"
            className={`admin-sidebar-link ${view === 'settings' ? 'is-active' : ''}`}
            onClick={() => setActiveSection('settings')}
          >
            <span className="admin-sidebar-link-icon">⚙️</span>
            <span className="admin-sidebar-link-text">
              <span>Ajustes del Sistema</span>
              <small className="admin-sidebar-link-subtext">Brevo · GSC · Persistencia</small>
            </span>
          </Link>
        </nav>

        <div className="admin-sidebar-footer">
          <div className="admin-sidebar-user">
            <span className="admin-user-avatar" aria-hidden="true">IS</span>
            <div className="admin-user-info">
              <strong>Israel Sarmiento</strong>
              <small>Editor General</small>
            </div>
          </div>
          <div className="admin-sidebar-external-links">
            <a href="/" target="_blank" rel="noreferrer noopener">Abrir Portada ↗</a>
            <a href="/informes" target="_blank" rel="noreferrer noopener">Ver Informes ↗</a>
          </div>
        </div>
      </aside>

      {/* Mobile Sticky Header */}
      <header className="admin-mobile-header">
        <button
          type="button"
          className="admin-hamburger"
          aria-label="Abrir menú de navegación lateral"
          onClick={() => setMobileDrawerOpen(true)}
        >
          ☰
        </button>
        <div className="admin-mobile-header-title">
          <span className="admin-desk-mark" style={{ width: 22, height: 22, fontSize: 10 }}>EI</span>
          <span>El Irónico · {view === 'settings' ? 'Ajustes' : activeSection === 'aprobaciones' ? 'Aprobaciones' : activeSection === 'taller' ? 'Taller' : activeSection === 'antigravity' ? 'Antigravity' : activeSection === 'salud' ? 'Salud' : activeSection === 'publicados' ? 'Publicados' : 'Ajustes'}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {pipelineCounts.revision > 0 && (
            <span className="admin-pill approved" style={{ fontSize: 11, padding: '3px 7px' }}>
              {pipelineCounts.revision} listos
            </span>
          )}
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      <div
        className={`admin-mobile-drawer ${mobileDrawerOpen ? 'is-open' : ''}`}
        aria-hidden={!mobileDrawerOpen}
        role="dialog"
        aria-modal="true"
        aria-label="Menú de secciones"
      >
        <div
          className="admin-mobile-backdrop"
          onClick={() => setMobileDrawerOpen(false)}
        />
        <div className="admin-mobile-drawer-content">
          <div className="admin-mobile-drawer-head">
            <div className="admin-sidebar-logo">
              <span className="admin-sidebar-monogram" aria-hidden="true">EI</span>
              <div className="admin-sidebar-title">
                <strong>El Irónico</strong>
                <small>Mesa de Redacción</small>
              </div>
            </div>
            <button
              type="button"
              className="admin-drawer-close"
              aria-label="Cerrar menú"
              onClick={() => setMobileDrawerOpen(false)}
            >
              ✕
            </button>
          </div>

          <nav className="admin-sidebar-nav" style={{ padding: '16px 14px' }}>
            <div className="admin-sidebar-group-label">Mesa de Control</div>
            <button
              type="button"
              className={`admin-sidebar-link ${activeSection === 'aprobaciones' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
              onClick={() => { setActiveSection('aprobaciones'); setMobileDrawerOpen(false); if (view !== 'dashboard') window.location.href = '/admin'; }}
            >
              <span className="admin-sidebar-link-icon">⚖️</span>
              <span className="admin-sidebar-link-text">
                <span>Aprobaciones Humanas</span>
                <small className="admin-sidebar-link-subtext">Propuestas y listos para firma</small>
              </span>
              {(pipelineCounts.candidatas + pipelineCounts.revision > 0) && (
                <span className={`admin-sidebar-link-badge ${pipelineCounts.revision > 0 ? 'highlight' : ''}`}>
                  {pipelineCounts.revision > 0 ? `${pipelineCounts.revision} listos` : pipelineCounts.candidatas}
                </span>
              )}
            </button>

            <button
              type="button"
              className={`admin-sidebar-link ${activeSection === 'taller' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
              onClick={() => { setActiveSection('taller'); setMobileDrawerOpen(false); if (view !== 'dashboard') window.location.href = '/admin'; }}
            >
              <span className="admin-sidebar-link-icon">✍️</span>
              <span className="admin-sidebar-link-text">
                <span>Taller de Redacción</span>
                <small className="admin-sidebar-link-subtext">Encargos y piezas en proceso</small>
              </span>
              {pipelineCounts.cola > 0 && (
                <span className="admin-sidebar-link-badge">{pipelineCounts.cola}</span>
              )}
            </button>

            <div className="admin-sidebar-group-label" style={{ marginTop: 8 }}>Antigravity & Sistema</div>
            <button
              type="button"
              className={`admin-sidebar-link ${activeSection === 'antigravity' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
              onClick={() => { setActiveSection('antigravity'); setMobileDrawerOpen(false); if (view !== 'dashboard') window.location.href = '/admin'; }}
            >
              <span className="admin-sidebar-link-icon">🤖</span>
              <span className="admin-sidebar-link-text">
                <span>Consola Antigravity</span>
                <small className="admin-sidebar-link-subtext">Tareas T1–T6 · Cadencia 1/día</small>
              </span>
              <span className="admin-sidebar-link-badge">1/día</span>
            </button>

            <button
              type="button"
              className={`admin-sidebar-link ${activeSection === 'salud' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
              onClick={() => { setActiveSection('salud'); setMobileDrawerOpen(false); if (view !== 'dashboard') window.location.href = '/admin'; }}
            >
              <span className="admin-sidebar-link-icon">📊</span>
              <span className="admin-sidebar-link-text">
                <span>Salud & Concentración</span>
                <small className="admin-sidebar-link-subtext">Cupo 30d (≤40%) · Vigía</small>
              </span>
              {pipelineCounts.hasConcentrationWarning && (
                <span className="admin-sidebar-link-badge highlight">ALERTA</span>
              )}
            </button>

            <button
              type="button"
              className={`admin-sidebar-link ${activeSection === 'publicados' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
              onClick={() => { setActiveSection('publicados'); setMobileDrawerOpen(false); if (view !== 'dashboard') window.location.href = '/admin'; }}
            >
              <span className="admin-sidebar-link-icon">📰</span>
              <span className="admin-sidebar-link-text">
                <span>Catálogo Editorial</span>
                <small className="admin-sidebar-link-subtext">En vivo y salidas laterales</small>
              </span>
              {pipelineCounts.publicados > 0 && (
                <span className="admin-sidebar-link-badge">{pipelineCounts.publicados}</span>
              )}
            </button>

            <div className="admin-sidebar-group-label" style={{ marginTop: 8 }}>Configuración</div>
            <Link
              href="/admin/settings"
              className={`admin-sidebar-link ${view === 'settings' ? 'is-active' : ''}`}
              onClick={() => { setActiveSection('settings'); setMobileDrawerOpen(false); }}
            >
              <span className="admin-sidebar-link-icon">⚙️</span>
              <span className="admin-sidebar-link-text">
                <span>Ajustes del Sistema</span>
                <small className="admin-sidebar-link-subtext">Brevo · GSC · Persistencia</small>
              </span>
            </Link>
          </nav>
        </div>
      </div>

      {/* Main Content Area */}
      <main id="contenido" className="admin-main admin-shell">
        {/* Rapid Horizontal Pill Strip on Mobile */}
        <div className="admin-mobile-subnav-strip" role="tablist" aria-label="Cambio rápido de sección">
          <button
            type="button"
            className={`admin-mobile-strip-item ${activeSection === 'aprobaciones' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('aprobaciones'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span>⚖️ Aprobaciones</span>
            {(pipelineCounts.candidatas + pipelineCounts.revision > 0) && (
              <span className="admin-mobile-strip-badge">
                {pipelineCounts.revision > 0 ? `! ${pipelineCounts.revision}` : pipelineCounts.candidatas}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`admin-mobile-strip-item ${activeSection === 'taller' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('taller'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span>✍️ Taller</span>
            {pipelineCounts.cola > 0 && (
              <span className="admin-mobile-strip-badge">{pipelineCounts.cola}</span>
            )}
          </button>
          <button
            type="button"
            className={`admin-mobile-strip-item ${activeSection === 'antigravity' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('antigravity'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span>🤖 Antigravity</span>
          </button>
          <button
            type="button"
            className={`admin-mobile-strip-item ${activeSection === 'salud' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('salud'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span>📊 Salud</span>
          </button>
          <button
            type="button"
            className={`admin-mobile-strip-item ${activeSection === 'publicados' && view !== 'detail' && view !== 'settings' ? 'is-active' : ''}`}
            onClick={() => { setActiveSection('publicados'); if (view !== 'dashboard') window.location.href = '/admin'; }}
          >
            <span>📰 Catálogo</span>
            {pipelineCounts.publicados > 0 && (
              <span className="admin-mobile-strip-badge">{pipelineCounts.publicados}</span>
            )}
          </button>
          <Link
            href="/admin/settings"
            className={`admin-mobile-strip-item ${view === 'settings' ? 'is-active' : ''}`}
            onClick={() => setActiveSection('settings')}
          >
            <span>⚙️ Ajustes</span>
          </Link>
        </div>

        {/* Topbar */}
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <div className="admin-breadcrumb">
              <span>EL IRÓNICO</span>
              <span>/</span>
              <span>MESA EDITORIAL</span>
              <span>/</span>
              <span>
                {view === 'detail'
                  ? 'DETALLE BORRADOR'
                  : view === 'settings'
                    ? 'AJUSTES'
                    : activeSection === 'aprobaciones'
                      ? 'APROBACIONES'
                      : activeSection === 'taller'
                        ? 'TALLER DE REDACCIÓN'
                        : activeSection === 'antigravity'
                          ? 'CONSOLA ANTIGRAVITY'
                          : activeSection === 'salud'
                            ? 'SALUD Y VIGÍA'
                            : 'CATÁLOGO EDITORIAL'}
              </span>
            </div>
            <h1>
              {view === 'detail'
                ? 'Revisión y Edición de Borrador'
                : view === 'settings'
                  ? 'Ajustes e Integraciones'
                  : activeSection === 'aprobaciones'
                    ? 'Mesa de Aprobaciones Humanas'
                    : activeSection === 'taller'
                      ? 'Taller de Redacción y Encargos'
                      : activeSection === 'antigravity'
                        ? 'Consola Antigravity Worker & Tareas T1–T6'
                        : activeSection === 'salud'
                          ? 'Vigía Editorial y Calidad'
                          : 'Catálogo de Informes y Archivo'}
            </h1>
          </div>
          <div className="admin-topbar-actions">
            <span className="admin-pill approved" style={{ fontSize: 11 }}>
              ● Redacción Activa
            </span>
            <a href="/informes" target="_blank" rel="noreferrer noopener" className="secondary" style={{ padding: '6px 12px', fontSize: 12.5, borderRadius: 6, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Ver sitio público ↗
            </a>
          </div>
        </header>

        {message && <p className="admin-status" role="status">{message}</p>}
        {error && <p className="admin-error" role="alert">{error}</p>}
        {publishErrors.length > 0 && (
          <div className="validator-panel error" role="alert">
            <strong>Errores del validador editorial que bloquearon la publicación:</strong>
            <ul>{publishErrors.map((err, i) => <li key={i}>{err}</li>)}</ul>
          </div>
        )}
        {view === 'dashboard' && <>
          <AdminPipelineWorkspace
            activeSection={activeSection}
            onSectionChange={setActiveSection}
            onCountsUpdate={setPipelineCounts}
            onPublished={load}
          />
      <details className="panel pipeline-details">
        <summary>
          Archivo histórico y notas previas al pipeline híbrido ({items.length} elementos · {pending.length} pendientes · {items.filter((item) => item.status === 'published').length} publicados)
        </summary>
        <section className="admin-summary" aria-label="Resumen">
          <article><strong>{pending.length}</strong><span>Pendientes</span></article>
          <article><strong>{items.filter((item) => item.status === 'approved').length}</strong><span>Aprobados</span></article>
          <article><strong>{items.filter((item) => item.status === 'published').length}</strong><span>Publicados</span></article>
          <article><strong>{items.filter((item) => item.status === 'despublicado').length}</strong><span>Despublicados</span></article>
          <article><strong>{items.filter((item) => item.status === 'rejected').length}</strong><span>Rechazados</span></article>
        </section>
        {concentration && (
          <section className="panel" aria-label="Distribución de cobertura por medio">
            <h2>Distribución por medio (últimos {concentration.windowDays} días · límite {Math.round(concentration.limit * 100)} %)</h2>
            <p className="source-meta">
              Total publicados en la ventana: {concentration.totalPublished}. Ningún medio puede concentrar más del 40 %.
            </p>
            {concentration.warnings.length > 0 && (
              <div className="validator-panel error" role="alert">
                <strong>Alerta de concentración (Regla 3g):</strong>
                <ul>{concentration.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              </div>
            )}
            {concentration.outlets.length > 0 ? (
              <ul>
                {concentration.outlets.map((entry) => (
                  <li key={entry.clave}>
                    <strong>{entry.medio}:</strong> {entry.count}/{concentration.totalPublished} ({entry.percentage} %)
                    {entry.exceedsCap ? ' — Bloqueado hasta equilibrar' : entry.wouldExceedIfAdded ? ' — Al límite del 40 %' : ' — OK'}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Sin informes publicados en los últimos {concentration.windowDays} días.</p>
            )}
          </section>
        )}
        <h2>Por revisar</h2><div className="admin-list">{pending.length ? pending.map((item) => <Link className="admin-item" href={`/admin/${encodeURIComponent(item.id)}`} key={item.id}><div className="admin-pill-row"><span className="admin-pill">Pendiente</span>{item.formato && <span className="admin-pill formato">{formatLabel(item.formato)}</span>}{item.genero && <span className="admin-pill formato">{GENERO_DEFINICIONES[item.genero].label}</span>}</div><h3>{item.title}</h3><p>{previewExcerpt(item)}</p><small>{item.kind} · {item.sourceLabel}</small></Link>) : <p className="panel">No hay borradores pendientes por revisar.</p>}</div>
        <h2>Revisados y publicados</h2><div className="admin-list">{items.filter((item) => item.status !== 'pending').length ? items.filter((item) => item.status !== 'pending').map((item) => <Link className="admin-item reviewed" href={`/admin/${encodeURIComponent(item.id)}`} key={item.id}><div className="admin-pill-row"><span className={`admin-pill ${item.status}`}>{statusLabel(item.status)}</span>{item.formato && <span className="admin-pill formato">{formatLabel(item.formato)}</span>}{item.genero && <span className="admin-pill formato">{GENERO_DEFINICIONES[item.genero].label}</span>}</div><h3>{item.title}</h3><p>{previewExcerpt(item)}</p><small>{item.sourceLabel}{item.status === 'published' && item.slug ? ` · /informes/${item.slug}` : ''}</small></Link>) : <p className="panel">Todavía no hay elementos revisados.</p>}</div>
        <h2>Auditoría de decisiones</h2>{audit.length ? <ol className="panel">{audit.map((entry, index) => <li key={`${entry.itemId}-${entry.decidedAt}-${index}`}>{entry.decision} · {entry.itemId} · {entry.adminEmail} · {entry.decidedAt}{entry.note ? ` · ${entry.note}` : ''}</li>)}</ol> : <p className="panel">Todavía no hay decisiones registradas.</p>}
      </details>
    </>}
    {view === 'detail' && <section className="panel admin-detail"><Link href="/admin">← Volver a la bandeja</Link>{selected ? (() => {
      const parsed = parseDraftSummary(selected.summary, selected.title, selected.formato, selected.genero, selected.bajada, selected.generoPieza);
      const isInforme = selected.id.startsWith('informe:');
      const canEdit = isInforme && (selected.status === 'pending' || selected.status === 'approved' || selected.status === 'despublicado');
      const canPublish = isInforme && (selected.status === 'pending' || selected.status === 'approved' || selected.status === 'despublicado');
      const formatoActivo: Formato = parsed?.formato ?? 'informe';
      const regla = REGLAS[formatoActivo];

      let liveValidation: ReturnType<typeof validarBorrador> | null = null;
      if (parsed?.isStructured && parsed.notasEditor && parsed.fuentes.length > 0) {
        const notasCandidate = NotasEditorSchema.safeParse({
          formato: formatoActivo,
          ...(parsed.genero ? { genero: parsed.genero } : {}),
          ...(parsed.generoPieza ? { genero_pieza: parsed.generoPieza } : {}),
          ...(parsed.titularAnalizado ? { titular_analizado: parsed.titularAnalizado } : {}),
          ...(parsed.actoresClave.length > 0 ? { actores_clave: parsed.actoresClave } : {}),
          personas_verificadas: parsed.personasVerificadas,
          observaciones: parsed.notasEditor.observaciones,
          que_falta: parsed.notasEditor.que_falta,
          criticas: parsed.criticas,
          citas: parsed.citas,
          cifras: parsed.cifras,
          fuentes: parsed.fuentes,
          editor: parsed.editor,
        });
        const borradorParrafos = editing && editStructured ? editParrafos : parsed.parrafos;
        const borradorTitulo = editing && editStructured ? editTitle : selected.title;
        const borradorBajada = editing && editStructured ? editBajada : parsed.bajada;
        const borradorTabla = editing && editStructured ? editTablaContraste : parsed.tablaContraste;
        if (notasCandidate.success) {
          liveValidation = validarBorrador(
            {
              formato: formatoActivo,
              genero: notasCandidate.data.genero,
              titulo: borradorTitulo,
              bajada: borradorBajada,
              parrafos: borradorParrafos,
              tabla_contraste: borradorTabla,
            },
            {
              genero: notasCandidate.data.genero,
              actoresClave: notasCandidate.data.actores_clave,
              mediosAnalizados: notasCandidate.data.fuentes
                .filter((f) => f.clase === 'cobertura_analizada')
                .map((f) => f.organismo_o_medio),
              evidenciasRespaldadas: [
                ...notasCandidate.data.fuentes
                  .filter((f) => f.clase === 'fuente_primaria')
                  .flatMap((f) => [f.organismo_o_medio, f.titulo_corto, f.url]),
                ...notasCandidate.data.criticas.flatMap((c) => [c.fuente_donde_se_comprueba, c.cita_url]),
              ],
              personasVerificadas: notasCandidate.data.personas_verificadas,
              citas: [
                ...notasCandidate.data.citas,
                ...notasCandidate.data.criticas.map((c) => ({ texto: c.cita_texto, url: c.cita_url })),
              ],
              textoNotas: construirTextoNotas(notasCandidate.data),
            },
            [],
          );
        }
      }

      return <>
        <div className="admin-detail-head">
          <div className="admin-pill-row">
            <span className={`admin-pill ${selected.status}`}>{statusLabel(selected.status)}</span>
            {parsed?.formato && <span className="admin-pill formato">{formatLabel(parsed.formato)}</span>}
            {parsed?.genero && <span className="admin-pill formato">{GENERO_DEFINICIONES[parsed.genero].label}</span>}
            {parsed?.generoPieza && <span className="admin-pill formato">{GENERO_PIEZA_DEFINICIONES[parsed.generoPieza].label}</span>}
          </div>
          {selected.status === 'published' && selected.slug && <div className="admin-actions"><Link className="admin-public-link" href={`/informes/${selected.slug}`}>Ver publicado en /informes →</Link><button type="button" className="secondary" disabled={busy} onClick={() => void unpublishSelected()}>Retirar publicación</button></div>}
        </div>
        {selected.status === 'despublicado' && (
          <div className="validator-panel error">
            <strong>Despublicado ({selected.unpublishedAt ?? 'sin fecha'})</strong>
            {selected.unpublishReason && <p style={{ margin: '6px 0 0' }}>Motivo: {selected.unpublishReason}</p>}
          </div>
        )}
        {editing ? (
          <form onSubmit={(event) => void saveEdit(event)} className="admin-edit-form">
            <label htmlFor="edit-title">Título ({editTitle.length}/{editStructured ? 90 : 240} caracteres)</label>
            <input id="edit-title" required maxLength={editStructured ? 90 : 240} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} />
            {editStructured ? (
              <>
                <label htmlFor="edit-bajada">Bajada ({contarPalabras(editBajada)}/35 palabras)</label>
                <textarea id="edit-bajada" required rows={2} maxLength={600} value={editBajada} onChange={(event) => setEditBajada(event.target.value)} />
                {editParrafos.map((parrafo, idx) => {
                  const key = regla.bloques[idx] ?? `bloque_${idx + 1}`;
                  const label = BLOQUE_ETIQUETAS[key] ?? `Párrafo ${idx + 1}`;
                  const range = regla.porParrafo[idx];
                  const wc = contarPalabras(parrafo);
                  const outOfRange = range && (wc < range.min || wc > range.max);
                  return (
                    <div className="paragraph-editor-block" key={idx}>
                      <div className="editor-subcard-head">
                        <label htmlFor={`edit-p-${idx}`}>{idx + 1}. {label}</label>
                        <span className={`word-badge ${outOfRange ? 'over' : 'ok'}`}>
                          {wc} pal.{range ? ` (rango ${range.min}–${range.max})` : ''}
                        </span>
                      </div>
                      <textarea
                        id={`edit-p-${idx}`}
                        required
                        rows={4}
                        value={parrafo}
                        onChange={(event) => setEditParrafos((prev) => prev.map((p, i) => (i === idx ? event.target.value : p)))}
                      />
                    </div>
                  );
                })}
                <fieldset>
                  <legend>Cuadro de contraste rápido ({editTablaContraste.length})</legend>
                  {editTablaContraste.map((row, idx) => (
                    <div className="editor-subcard" key={idx}>
                      <div className="editor-subcard-head">
                        <small>Fila #{idx + 1}</small>
                        <button
                          type="button"
                          className="link-reset"
                          onClick={() => setEditTablaContraste((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          Quitar
                        </button>
                      </div>
                      <label htmlFor={`edit-tc-dim-${idx}`}>Dimensión</label>
                      <input
                        id={`edit-tc-dim-${idx}`}
                        required
                        maxLength={90}
                        value={row.dimension}
                        onChange={(e) => setEditTablaContraste((prev) => prev.map((r, i) => (i === idx ? { ...r, dimension: e.target.value } : r)))}
                      />
                      <label htmlFor={`edit-tc-medio-${idx}`}>Qué plantea la pieza (síntesis de la nota, no solo el nombre del medio)</label>
                      <textarea
                        id={`edit-tc-medio-${idx}`}
                        required
                        rows={2}
                        maxLength={280}
                        value={row.lo_que_dice_el_medio}
                        onChange={(e) => setEditTablaContraste((prev) => prev.map((r, i) => (i === idx ? { ...r, lo_que_dice_el_medio: e.target.value } : r)))}
                      />
                      <label htmlFor={`edit-tc-ev-${idx}`}>Evidencia / Auditoría</label>
                      <textarea
                        id={`edit-tc-ev-${idx}`}
                        required
                        rows={2}
                        maxLength={280}
                        value={row.evidencia}
                        onChange={(e) => setEditTablaContraste((prev) => prev.map((r, i) => (i === idx ? { ...r, evidencia: e.target.value } : r)))}
                      />
                    </div>
                  ))}
                  {editTablaContraste.length < 5 && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setEditTablaContraste((prev) => [...prev, { dimension: '', lo_que_dice_el_medio: '', evidencia: '' }])}
                    >
                      + Agregar fila de contraste
                    </button>
                  )}
                </fieldset>
              </>
            ) : (
              <>
                <label htmlFor="edit-report">Cuerpo del análisis</label>
                <textarea id="edit-report" required rows={12} value={editReport} onChange={(event) => setEditReport(event.target.value)} />
                <label htmlFor="edit-comparison">Comparación con señales de encuadre</label>
                <textarea id="edit-comparison" rows={5} value={editComparison} onChange={(event) => setEditComparison(event.target.value)} />
              </>
            )}
            {liveValidation && (
              <div className={`validator-panel ${liveValidation.ok ? 'ok' : 'error'}`}>
                <strong>Validador en vivo: {liveValidation.ok ? 'OK' : 'Con errores'} · {liveValidation.metricas.totalPalabras} pal. (límite {regla.total.min}–{regla.total.max})</strong>
                {liveValidation.errores.length > 0 && <ul>{liveValidation.errores.map((e, i) => <li key={i}>{e}</li>)}</ul>}
              </div>
            )}
            <div className="admin-actions">
              <button type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setEditing(false)}>Cancelar</button>
            </div>
          </form>
        ) : (
          <>
            <h2>{selected.title}</h2>
            {parsed?.bajada && <p className="admin-draft-bajada">{parsed.bajada}</p>}
            {parsed?.titularAnalizado && (
              <p className="source-meta"><strong>Titular analizado:</strong> {parsed.titularAnalizado}</p>
            )}
            {liveValidation && (
              <div className={`validator-panel ${liveValidation.ok ? 'ok' : 'error'}`}>
                <strong>
                  Validador editorial: {liveValidation.ok ? 'Aprobado sin errores' : `${liveValidation.errores.length} error(es)`} · {liveValidation.metricas.totalPalabras} palabras (rango {regla.total.min}–{regla.total.max})
                </strong>
                {liveValidation.errores.length > 0 && <ul>{liveValidation.errores.map((e, i) => <li key={i}>{e}</li>)}</ul>}
                {liveValidation.advertencias.length > 0 && <ul>{liveValidation.advertencias.map((w, i) => <li key={i}>Aviso: {w}</li>)}</ul>}
              </div>
            )}
            {parsed ? (
              <div className="admin-draft-body">
                {parsed.isStructured ? (
                  parsed.parrafos.map((paragraph, index) => {
                    const key = regla.bloques[index] ?? `bloque_${index + 1}`;
                    const label = BLOQUE_ETIQUETAS[key] ?? `Párrafo ${index + 1}`;
                    const range = regla.porParrafo[index];
                    const wc = contarPalabras(paragraph);
                    const outOfRange = range && (wc < range.min || wc > range.max);
                    return (
                      <div className="admin-structured-paragraph" key={index}>
                        <div className="editor-subcard-head">
                          <span className="template-label">{index + 1}. {label}</span>
                          <span className={`word-badge ${outOfRange ? 'over' : 'ok'}`}>
                            {wc} pal.{range ? ` · ${range.min}–${range.max}` : ''}
                          </span>
                        </div>
                        <p>{paragraph}</p>
                      </div>
                    );
                  })
                ) : (
                  parsed.reportText.split(/\n+/).filter(Boolean).map((paragraph, index) => <p key={index}>{paragraph}</p>)
                )}

                {parsed.tablaContraste.length > 0 && (
                  <div className="admin-draft-sources">
                    <strong>Cuadro de contraste rápido</strong>
                    <div className="contrast-table-wrap">
                      <table className="contrast-table">
                        <thead>
                          <tr><th>Dimensión</th><th>Qué plantea la pieza</th><th>Evidencia / Auditoría</th></tr>
                        </thead>
                        <tbody>
                          {parsed.tablaContraste.map((row, idx) => (
                            <tr key={idx}><td><strong>{row.dimension}</strong></td><td>{row.lo_que_dice_el_medio}</td><td>{row.evidencia}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {(parsed.criteriosAplicados.length > 0 || parsed.criteriosExcluidos.length > 0) && (
                  <div className="admin-draft-sources">
                    <strong>Matriz aplicada por género ({parsed.genero ? GENERO_DEFINICIONES[parsed.genero].label : 'General'})</strong>
                    {parsed.criteriosAplicados.length > 0 && <p className="source-meta" style={{ margin: 0 }}>Aplicados: {parsed.criteriosAplicados.join(', ')}</p>}
                    {parsed.criteriosExcluidos.length > 0 && <p className="source-meta" style={{ margin: 0 }}>Excluidos por género: {parsed.criteriosExcluidos.join(', ')}</p>}
                  </div>
                )}

                {parsed.comparisonText && (
                  <aside className="admin-draft-compare">
                    <strong>Comparación con señales de encuadre</strong>
                    <p>{parsed.comparisonText}</p>
                  </aside>
                )}

                {parsed.fuentes.length > 0 ? (
                  <div className="admin-draft-sources">
                    <strong>Ficha de fuentes ({parsed.fuentes.length})</strong>
                    <ul className="sources-list">
                      {parsed.fuentes.map((source, index) => (
                        <li key={index}>
                          <div className="source-row-top">
                            <span className={`source-class-badge ${source.clase}`}>{classLabel(source.clase)}</span>
                            <strong>{source.organismo_o_medio}</strong>
                            <span className="source-meta">doc. {source.fecha_documento} · {source.revisada_por ? `revisada por ${source.revisada_por}` : 'sin revisar'}</span>
                          </div>
                          <a href={source.url} target="_blank" rel="noreferrer noopener">{source.titulo_corto}</a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : parsed.legacySources.length > 0 && (
                  <div className="admin-draft-sources">
                    <strong>Fuentes verificadas</strong>
                    <ul>{parsed.legacySources.map((source, index) => <li key={index}><a href={source.url} target="_blank" rel="noreferrer noopener">{source.outlet} — {source.url}</a></li>)}</ul>
                  </div>
                )}

                {parsed.citas.length > 0 && (
                  <div className="admin-draft-sources">
                    <strong>Pasajes y citas cargadas ({parsed.citas.length})</strong>
                    <ul>
                      {parsed.citas.map((c, idx) => (
                        <li key={idx}>&laquo;{c.texto}&raquo; ({contarPalabras(c.texto)} pal.) — <a href={c.url} target="_blank" rel="noreferrer noopener">{c.url}</a></li>
                      ))}
                    </ul>
                  </div>
                )}

                {parsed.cifras.length > 0 && (
                  <div className="admin-draft-sources">
                    <strong>Cifras cargadas ({parsed.cifras.length})</strong>
                    <ul>
                      {parsed.cifras.map((cf, idx) => (
                        <li key={idx}><strong>{cf.valor} {cf.unidad}</strong> · {cf.periodo}{cf.base_comparativa ? ` (${cf.base_comparativa})` : ''} — <a href={cf.url} target="_blank" rel="noreferrer noopener">fuente</a></li>
                      ))}
                    </ul>
                  </div>
                )}

                {parsed.criticas.length > 0 && (
                  <div className="admin-draft-sources">
                    <strong>Críticas registradas (`criticas_informe`: {parsed.criticas.length})</strong>
                    <ul>
                      {parsed.criticas.map((cr, idx) => (
                        <li key={idx}>
                          <strong>Afirma:</strong> {cr.que_afirma_nota} (&laquo;{cr.cita_texto}&raquo;) ·{' '}
                          <strong>Dato correcto:</strong> {cr.dato_correcto} ·{' '}
                          <strong>Comprobado en:</strong> {cr.fuente_donde_se_comprueba}
                          {cr.es_error_factual_verificable ? ' · [Error factual verificable]' : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {parsed.personasVerificadas.length > 0 && (
                  <div className="admin-draft-sources">
                    <strong>Personas verificadas ({parsed.personasVerificadas.length})</strong>
                    <ul>
                      {parsed.personasVerificadas.map((p, idx) => (
                        <li key={idx}>
                          <strong>{p.nombre}</strong> ({p.rol}) — {p.fuente}
                          {p.es_figura_publica_central ? ' · [Figura pública central]' : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {parsed.notasEditor && (
                  <details>
                    <summary>Ver notas del editor ({parsed.notasEditor.observaciones.length} observaciones)</summary>
                    <ul>{parsed.notasEditor.observaciones.map((o, idx) => <li key={idx}>{o}</li>)}</ul>
                    <p><strong>Qué falta:</strong> {parsed.notasEditor.que_falta}</p>
                  </details>
                )}
              </div>
            ) : <p>{selected.summary}</p>}
            {canEdit && <div className="admin-actions"><button type="button" className="secondary" disabled={busy} onClick={() => startEditing(selected)}>Editar título, bajada o párrafos</button></div>}
          </>
        )}
        <p><strong>Referencia:</strong> {selected.sourceLabel} · <strong>Estado:</strong> {statusLabel(selected.status)}{selected.approvedBy ? ` · Aprobado por ${selected.approvedBy}` : ''}</p>
        {(selected.status === 'pending' || canPublish) && <>
          <div className="editor-checklist">
            <strong>Checklist antes de aprobar</strong>
            <ol>{CHECKLIST_EDITOR.map((item, idx) => <li key={idx}>{item}</li>)}</ol>
          </div>
          <label htmlFor="decision-note">Nota de auditoría (opcional)</label>
          <textarea id="decision-note" value={note} maxLength={4000} onChange={(event) => setNote(event.target.value)} />
          <div className="admin-actions">
            {canPublish && <button type="button" className="publish" disabled={busy} onClick={() => void publishSelected()}>{selected.status === 'pending' ? 'Aprobar y publicar' : 'Publicar ahora'}</button>}
            {selected.status === 'pending' && <button type="button" disabled={busy} onClick={() => void decide('approve')}>Solo aprobar (sin publicar)</button>}
            {selected.status === 'pending' && <button type="button" className="danger" disabled={busy} onClick={() => void decide('reject')}>Rechazar</button>}
          </div>
        </>}
      </>;
    })() : <p className="panel">No se encontró el detalle. Los elementos reales no se leen mientras la base permanezca sin aplicar.</p>}</section>}
    {view === 'settings' && (() => {
      const persistenceSummary = persistenceStatusSummary(persistenceState, runtimeCheck);
      const newsletterStatus = newsletterConfigured === null
        ? 'Comprobación pendiente'
        : newsletterConfigured
          ? `Configurado · envío automático ${newsletterAutoEnabled ? 'activado' : 'desactivado'}`
          : 'Pendiente de configuración';
      const donationsStatus = donationsConfigured === null
        ? 'Comprobación pendiente'
        : donationsConfigured
          ? 'Configuradas (pasarela de Google activa)'
          : 'Pendiente de configuración';
      const searchConsoleStatus = searchConsoleConfigured === null
        ? 'Comprobación pendiente'
        : searchConsoleConfigured
          ? 'Cuenta de servicio configurada'
          : 'Pendiente de configuración';
      return <><section className="panel admin-settings"><h2>Estado de integraciones</h2><p>Comprobación en vivo de solo lectura sobre la configuración de Preview; los secretos no se muestran ni editan aquí.</p><dl><dt>Autenticación</dt><dd>Sesión verificada; requiere coincidencia exacta con el correo administrador configurado.</dd><dt>Identidad administradora</dt><dd>Se comprueba en servidor contra la identidad verificada y el correo administrador configurado.</dd><dt>Persistencia / auditoría</dt><dd>{persistenceSummary.status}</dd><dt>Publicación</dt><dd>Manual en 1 clic por informe tras superar el validador editorial y de género; sin publicación automática.</dd><dt>Newsletter (Brevo)</dt><dd>{newsletterStatus}</dd><dt>Donaciones (Google)</dt><dd>{donationsStatus}</dd><dt>Google Search Console</dt><dd>{searchConsoleStatus}</dd><dt>RSS / IA automática / push</dt><dd>Desactivados.</dd><dt>Variables requeridas</dt><dd>{secretsConfigured === null ? 'Comprobación pendiente' : requiredVariablesStatus(secretsConfigured)}</dd></dl><p>{persistenceSummary.note}</p><p>{secretsConfigured === null ? REQUIRED_VARIABLES_STATUS_NOTE : requiredVariablesNote(secretsConfigured, persistenceState, runtimeCheck)}</p><div className="admin-actions"><button type="button" className="secondary" disabled={busy} onClick={() => void load()}>Volver a comprobar en vivo</button><button type="button" className="secondary" disabled={busy || newsletterConfigured !== true} onClick={() => void triggerNewsletter('test')}>Enviar correo de prueba</button><button type="button" disabled={busy || newsletterConfigured !== true} onClick={() => void triggerNewsletter('send')}>Enviar boletín ahora</button><button type="button" className="secondary" disabled={busy || searchConsoleConfigured !== true} onClick={() => void runSearchConsole('submit_sitemap')}>Enviar sitemap a Google</button><button type="button" className="secondary" disabled={busy || searchConsoleConfigured !== true} onClick={() => void runSearchConsole('list')}>Ver sitemaps en Google</button></div>{gscSitemaps.length > 0 && <div className="admin-draft-sources" style={{ marginTop: 18 }}><strong>Sitemaps registrados en Google Search Console</strong><ul>{gscSitemaps.map((entry) => <li key={entry.path}>{entry.path}{entry.lastSubmitted ? ` · enviado: ${entry.lastSubmitted}` : ''} · errores: {entry.errors}{gscCanonicalSitemap && entry.path !== gscCanonicalSitemap && <> · <button type="button" className="link-reset" disabled={busy} onClick={() => void runSearchConsole('delete_sitemap', entry.path)}>Quitar</button></>}</li>)}</ul></div>}</section>
          <section className="panel admin-settings" style={{ marginTop: 18 }}>
            <h2>Pendientes del editor (solo visible en /admin)</h2>
            <p>Estas notas no se muestran en el sitio público. La identidad pública se centraliza en <code>src/lib/seo-config.ts</code>.</p>
            <dl>
              <dt>Nombre público configurado</dt>
              <dd>{DEFAULT_EDITORIAL_OWNER_NAME || '[FALTA CONFIGURAR]'}</dd>
              <dt>Email público configurado</dt>
              <dd>{DEFAULT_PUBLIC_CONTACT_EMAIL || '[FALTA CONFIGURAR]'}</dd>
              {INTERNAL_EDITORIAL_NOTICES.map((notice) => (
                <div key={notice.id} style={{ display: 'contents' }}>
                  <dt>{notice.area}</dt>
                  <dd><strong>{notice.label}</strong> — {notice.detail}</dd>
                </div>
              ))}
            </dl>
          </section>
</>;
    })()}
    <p className="admin-footnote">El contenido de demostración es sintético. El service worker no almacena páginas privadas ni respuestas de API.</p>
      </main>
    </div>
  );
}
