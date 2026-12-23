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
import { AdminPwa } from './admin-pwa';
import { EditorialDraftForm } from './editorial-draft-form';

type Item = {
  id: string;
  entity?: string;
  title: string;
  kind: string;
  status: 'pending' | 'approved' | 'rejected' | 'published';
  slug?: string;
  publishedAt?: string | null;
  summary: string;
  sourceLabel: string;
  submittedAt: string;
};
type ParsedDraft = { reportText: string; comparisonText: string; sources: Array<{ outlet: string; url: string }> };
type Props = { view: 'dashboard' | 'detail' | 'settings'; itemId?: string };

function parseDraftSummary(summary: string): ParsedDraft | null {
  if (!summary.trim().startsWith('{')) return null;
  try {
    const parsed = JSON.parse(summary) as { report_text?: unknown; comparison_text?: unknown; data_sources?: unknown };
    if (typeof parsed.report_text !== 'string') return null;
    const sources = Array.isArray(parsed.data_sources)
      ? parsed.data_sources
          .filter((s): s is { outlet: string; source_url: string } => Boolean(s) && typeof s === 'object' && typeof (s as { outlet?: unknown }).outlet === 'string' && typeof (s as { source_url?: unknown }).source_url === 'string')
          .map((s) => ({ outlet: s.outlet, url: s.source_url }))
      : [];
    return { reportText: parsed.report_text, comparisonText: typeof parsed.comparison_text === 'string' ? parsed.comparison_text : '', sources };
  } catch { return null; }
}

function previewExcerpt(summary: string): string {
  const parsed = parseDraftSummary(summary);
  const text = (parsed ? parsed.reportText : summary).replace(/\s+/g, ' ').trim();
  return text.length > 220 ? `${text.slice(0, 220).trimEnd()}…` : text;
}

function statusLabel(status: Item['status']): string {
  switch (status) {
    case 'pending': return 'Pendiente';
    case 'approved': return 'Aprobado';
    case 'published': return 'Publicado';
    case 'rejected': return 'Rechazado';
  }
}

export function AdminWorkspace({ view, itemId }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [audit, setAudit] = useState<Array<{ itemId: string; decision: string; adminEmail: string; decidedAt: string; note: string | null }>>([]);
  const [selected, setSelected] = useState<Item | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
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
  const [editReport, setEditReport] = useState('');
  const [editComparison, setEditComparison] = useState('');
  const pending = useMemo(() => items.filter((item) => item.status === 'pending'), [items]);

  async function load() {
    setError('');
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
    const parsed = parseDraftSummary(item.summary);
    setEditTitle(item.title);
    setEditReport(parsed ? parsed.reportText : item.summary);
    setEditComparison(parsed ? parsed.comparisonText : '');
    setError('');
    setEditing(true);
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true); setError(''); setMessage('Guardando cambios del borrador…');
    try {
      const response = await fetch(`/api/admin/items/${encodeURIComponent(selected.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: editTitle, reportText: editReport, comparisonText: editComparison }),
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
    const confirmed = window.confirm('¿Confirmás publicar este informe en el sitio público de Preview? Quedará visible en /informes.');
    if (!confirmed) return;
    setBusy(true); setError(''); setMessage('Publicando informe…');
    try {
      const response = await fetch(`/api/admin/items/${encodeURIComponent(selected.id)}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ note }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === 'admin_authentication_required' ? 'Acceso cerrado: no hay una sesión de administrador verificada.' : 'No se pudo publicar el informe.');
      setMessage(`Informe publicado en ${typeof result.publishedUrl === 'string' ? result.publishedUrl : '/informes'}.`);
      setNote(''); setEditing(false); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Error inesperado'); }
    finally { setBusy(false); }
  }

  async function unpublishSelected() {
    if (!selected || busy) return;
    const confirmed = window.confirm('¿Retirar este informe del sitio público? Pasará a estado Aprobado y dejará de mostrarse en /informes y en la portada.');
    if (!confirmed) return;
    setBusy(true); setError(''); setMessage('Retirando publicación…');
    try {
      const response = await fetch(`/api/admin/items/${encodeURIComponent(selected.id)}/unpublish`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === 'admin_authentication_required' ? 'Acceso cerrado: no hay una sesión de administrador verificada.' : 'No se pudo retirar la publicación.');
      setMessage('Informe retirado del sitio público (estado: Aprobado).');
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

  return <main id="contenido" className="admin-shell">
    <AdminPwa />
    <div className="admin-top"><div><p className="eyebrow">Área privada · Panel editorial</p><h1>Revisión editorial</h1><p className="lead">Bandeja de control humano: revisá, editá y decidí qué informes se publican.</p></div><nav aria-label="Navegación de administración" className="admin-nav"><Link href="/admin" aria-current={view === 'dashboard' ? 'page' : undefined}>Bandeja</Link><Link href="/admin/settings" aria-current={view === 'settings' ? 'page' : undefined}>Ajustes</Link></nav></div>
    <p className="admin-status" role="status">{message}</p>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {view === 'dashboard' && <>
      <EditorialDraftForm onCreated={load} />
      <section className="admin-summary" aria-label="Resumen">
        <article><strong>{pending.length}</strong><span>Pendientes</span></article>
        <article><strong>{items.filter((item) => item.status === 'approved').length}</strong><span>Aprobados</span></article>
        <article><strong>{items.filter((item) => item.status === 'published').length}</strong><span>Publicados</span></article>
        <article><strong>{items.filter((item) => item.status === 'rejected').length}</strong><span>Rechazados</span></article>
      </section>
      <h2>Por revisar</h2><div className="admin-list">{pending.length ? pending.map((item) => <Link className="admin-item" href={`/admin/${encodeURIComponent(item.id)}`} key={item.id}><span className="admin-pill">Pendiente</span><h3>{item.title}</h3><p>{previewExcerpt(item.summary)}</p><small>{item.kind} · {item.sourceLabel}</small></Link>) : <p className="panel">No hay borradores pendientes por revisar.</p>}</div>
      <h2>Revisados y publicados</h2><div className="admin-list">{items.filter((item) => item.status !== 'pending').length ? items.filter((item) => item.status !== 'pending').map((item) => <Link className="admin-item reviewed" href={`/admin/${encodeURIComponent(item.id)}`} key={item.id}><span className={`admin-pill ${item.status}`}>{statusLabel(item.status)}</span><h3>{item.title}</h3><p>{previewExcerpt(item.summary)}</p><small>{item.sourceLabel}{item.status === 'published' && item.slug ? ` · /informes/${item.slug}` : ''}</small></Link>) : <p className="panel">Todavía no hay elementos revisados.</p>}</div>
      <h2>Auditoría de decisiones</h2>{audit.length ? <ol className="panel">{audit.map((entry, index) => <li key={`${entry.itemId}-${entry.decidedAt}-${index}`}>{entry.decision} · {entry.itemId} · {entry.adminEmail} · {entry.decidedAt}{entry.note ? ` · ${entry.note}` : ''}</li>)}</ol> : <p className="panel">Todavía no hay decisiones registradas.</p>}
    </>}
    {view === 'detail' && <section className="panel admin-detail"><Link href="/admin">← Volver a la bandeja</Link>{selected ? (() => {
      const parsed = parseDraftSummary(selected.summary);
      const isInforme = selected.id.startsWith('informe:');
      const canEdit = isInforme && (selected.status === 'pending' || selected.status === 'approved');
      const canPublish = isInforme && (selected.status === 'pending' || selected.status === 'approved');
      return <>
        <div className="admin-detail-head">
          <span className={`admin-pill ${selected.status}`}>{statusLabel(selected.status)}</span>
          {selected.status === 'published' && selected.slug && <div className="admin-actions"><Link className="admin-public-link" href={`/informes/${selected.slug}`}>Ver publicado en /informes →</Link><button type="button" className="secondary" disabled={busy} onClick={() => void unpublishSelected()}>Retirar publicación</button></div>}
        </div>
        {editing ? (
          <form onSubmit={(event) => void saveEdit(event)} className="admin-edit-form">
            <label htmlFor="edit-title">Título del informe</label>
            <input id="edit-title" required maxLength={240} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} />
            <label htmlFor="edit-report">Cuerpo del análisis</label>
            <textarea id="edit-report" required rows={12} value={editReport} onChange={(event) => setEditReport(event.target.value)} />
            <label htmlFor="edit-comparison">Comparación con señales de encuadre</label>
            <textarea id="edit-comparison" rows={5} value={editComparison} onChange={(event) => setEditComparison(event.target.value)} />
            <div className="admin-actions">
              <button type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setEditing(false)}>Cancelar</button>
            </div>
          </form>
        ) : (
          <>
            <h2>{selected.title}</h2>
            {parsed ? <div className="admin-draft-body">{parsed.reportText.split(/\n+/).filter(Boolean).map((paragraph, index) => <p key={index}>{paragraph}</p>)}{parsed.comparisonText && <aside className="admin-draft-compare"><strong>Comparación con señales de encuadre</strong><p>{parsed.comparisonText}</p></aside>}{parsed.sources.length > 0 && <div className="admin-draft-sources"><strong>Fuentes primarias verificadas</strong><ul>{parsed.sources.map((source, index) => <li key={index}><a href={source.url} target="_blank" rel="noreferrer noopener">{source.outlet} — {source.url}</a></li>)}</ul></div>}</div> : <p>{selected.summary}</p>}
            {canEdit && <div className="admin-actions"><button type="button" className="secondary" disabled={busy} onClick={() => startEditing(selected)}>Editar título o texto</button></div>}
          </>
        )}
        <p><strong>Referencia:</strong> {selected.sourceLabel} · <strong>Estado:</strong> {statusLabel(selected.status)}</p>
        {(selected.status === 'pending' || canPublish) && <>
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
      return <section className="panel admin-settings"><h2>Estado de integraciones</h2><p>Comprobación en vivo de solo lectura sobre la configuración de Preview; los secretos no se muestran ni editan aquí.</p><dl><dt>Autenticación</dt><dd>Sesión verificada; requiere coincidencia exacta con el correo administrador configurado.</dd><dt>Identidad administradora</dt><dd>Se comprueba en servidor contra la identidad verificada y el correo administrador configurado.</dd><dt>Persistencia / auditoría</dt><dd>{persistenceSummary.status}</dd><dt>Publicación</dt><dd>Manual en 1 clic por informe desde el panel admin autenticado; sin publicación automática.</dd><dt>Newsletter (Brevo)</dt><dd>{newsletterStatus}</dd><dt>Donaciones (Google)</dt><dd>{donationsStatus}</dd><dt>Google Search Console</dt><dd>{searchConsoleStatus}</dd><dt>RSS / IA automática / push</dt><dd>Desactivados.</dd><dt>Variables requeridas</dt><dd>{secretsConfigured === null ? 'Comprobación pendiente' : requiredVariablesStatus(secretsConfigured)}</dd></dl><p>{persistenceSummary.note}</p><p>{secretsConfigured === null ? REQUIRED_VARIABLES_STATUS_NOTE : requiredVariablesNote(secretsConfigured, persistenceState, runtimeCheck)}</p><div className="admin-actions"><button type="button" className="secondary" disabled={busy} onClick={() => void load()}>Volver a comprobar en vivo</button><button type="button" className="secondary" disabled={busy || newsletterConfigured !== true} onClick={() => void triggerNewsletter('test')}>Enviar correo de prueba</button><button type="button" disabled={busy || newsletterConfigured !== true} onClick={() => void triggerNewsletter('send')}>Enviar boletín ahora</button><button type="button" className="secondary" disabled={busy || searchConsoleConfigured !== true} onClick={() => void runSearchConsole('submit_sitemap')}>Enviar sitemap a Google</button><button type="button" className="secondary" disabled={busy || searchConsoleConfigured !== true} onClick={() => void runSearchConsole('list')}>Ver sitemaps en Google</button></div>{gscSitemaps.length > 0 && <div className="admin-draft-sources" style={{ marginTop: 18 }}><strong>Sitemaps registrados en Google Search Console</strong><ul>{gscSitemaps.map((entry) => <li key={entry.path}>{entry.path}{entry.lastSubmitted ? ` · enviado: ${entry.lastSubmitted}` : ''} · errores: {entry.errors}{gscCanonicalSitemap && entry.path !== gscCanonicalSitemap && <> · <button type="button" className="link-reset" disabled={busy} onClick={() => void runSearchConsole('delete_sitemap', entry.path)}>Quitar</button></>}</li>)}</ul></div>}</section>;
    })()}
    <p className="admin-footnote">El contenido de demostración es sintético. El service worker no almacena páginas privadas ni respuestas de API.</p>
  </main>;
}
