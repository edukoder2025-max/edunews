import type { AdminDecision } from './admin-auth';

export type QueueItem = {
  id: string;
  title: string;
  kind: 'analysis' | 'comparison';
  status: 'pending' | 'approved' | 'rejected';
  summary: string;
  sourceLabel: string;
  submittedAt: string;
};

export type AuditEntry = {
  itemId: string;
  decision: AdminDecision;
  adminEmail: string;
  decidedAt: string;
  note: string | null;
};

// Synthetic fixture only. Module memory is volatile and is never presented as durable audit.
const items = new Map<string, QueueItem>([
  ['demo-analysis-01', { id: 'demo-analysis-01', title: 'Cómo se encuadra una noticia local', kind: 'analysis', status: 'pending', summary: 'Borrador de prueba sintético. No contiene material RSS ni texto de terceros.', sourceLabel: 'Fuente de ejemplo no enlazada', submittedAt: '2026-12-06T00:00:00.000Z' }],
  ['demo-comparison-01', { id: 'demo-comparison-01', title: 'Comparación de titulares (demo)', kind: 'comparison', status: 'pending', summary: 'Fixture de interfaz para validar la revisión humana; no representa una publicación real.', sourceLabel: 'Sin fuente asociada', submittedAt: '2026-12-05T20:00:00.000Z' }],
]);
const audit: AuditEntry[] = [];

export const adminAdapter = {
  mode: 'mock-volatile' as const,
  list(): QueueItem[] { return [...items.values()].sort((a, b) => a.status === b.status ? b.submittedAt.localeCompare(a.submittedAt) : a.status === 'pending' ? -1 : 1); },
  get(id: string): QueueItem | null { return items.get(id) ?? null; },
  history(): AuditEntry[] { return audit.map((entry) => ({ ...entry })); },
  decide(id: string, decision: AdminDecision, adminEmail: string, note: string | null): { item: QueueItem; audit: AuditEntry } | null {
    const current = items.get(id);
    if (!current || current.status !== 'pending') return null;
    const entry: AuditEntry = { itemId: id, decision, adminEmail, decidedAt: new Date().toISOString(), note };
    const updated = { ...current, status: decision === 'approve' ? 'approved' as const : 'rejected' as const };
    // Append-only within this process; no content mutation, publishing, or durable-write claim.
    audit.push(entry);
    items.set(id, updated);
    return { item: updated, audit: { ...entry } };
  },
};
