import { formatReportDate, reportExcerpt, type PublishedReport } from './public-reports';

const BREVO_API_BASE = 'https://api.brevo.com/v3';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_LIST_NAME = 'Boletín El Irónico';
const DEFAULT_FOLDER_NAME = 'El Irónico';

export interface BrevoDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

export interface BrevoSubscribeResult {
  ok: boolean;
  alreadySubscribed?: boolean;
  listId?: number | null;
  status?: number;
  error?: string;
  detail?: string;
}

export interface BrevoSendResult {
  ok: boolean;
  campaignId?: number;
  status?: number;
  error?: string;
  detail?: string;
}

async function extractBrevoErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `HTTP ${response.status}`;
    const data = JSON.parse(text) as { code?: unknown; message?: unknown };
    const code = typeof data.code === 'string' && data.code.trim() ? data.code.trim() : '';
    const message = typeof data.message === 'string' && data.message.trim()
      ? data.message.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
      : '';
    return `HTTP ${response.status}${code ? ` (${code})` : ''}${message ? `: ${message}` : ''}`.slice(0, 180);
  } catch {
    return `HTTP ${response.status}`;
  }
}

export function isValidSubscriberEmail(email: string): boolean {
  if (typeof email !== 'string') return false;
  if (/[\r\n]/.test(email)) return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return EMAIL_PATTERN.test(trimmed);
}

export function isBrevoConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const apiKey = env.BREVO_API_KEY?.trim();
  const senderEmail = env.BREVO_SENDER_EMAIL?.trim();
  return Boolean(apiKey && senderEmail && isValidSubscriberEmail(senderEmail));
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function brevoHeaders(env: Record<string, string | undefined>): Record<string, string> {
  return {
    'api-key': env.BREVO_API_KEY?.trim() ?? '',
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

function brevoSender(env: Record<string, string | undefined>): { name: string; email: string } {
  return {
    name: env.BREVO_SENDER_NAME?.trim() || 'El Irónico',
    email: env.BREVO_SENDER_EMAIL?.trim() ?? '',
  };
}

function parseConfiguredListId(env: Record<string, string | undefined>): number | null {
  const raw = env.BREVO_LIST_ID?.trim();
  if (!raw || !/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export interface BrevoListSummary {
  id: number;
  name: string;
  totalSubscribers: number;
  uniqueSubscribers: number;
  totalBlacklisted: number;
}

export async function listBrevoLists(deps?: BrevoDeps): Promise<BrevoListSummary[]> {
  const env = deps?.env ?? process.env;
  const fetchImpl = deps?.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${BREVO_API_BASE}/contacts/lists?limit=50`, {
      method: 'GET',
      headers: brevoHeaders(env),
    });
    if (!response.ok) return [];
    const data = (await response.json().catch(() => ({}))) as {
      lists?: Array<{
        id?: unknown;
        name?: unknown;
        totalSubscribers?: unknown;
        uniqueSubscribers?: unknown;
        totalBlacklisted?: unknown;
      }>;
    };
    if (!Array.isArray(data.lists)) return [];
    return data.lists
      .filter((item) => typeof item.id === 'number' && Number.isSafeInteger(item.id) && item.id > 0)
      .map((item) => ({
        id: item.id as number,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Lista ${item.id}`,
        totalSubscribers: Number(item.totalSubscribers ?? 0) || 0,
        uniqueSubscribers: Number(item.uniqueSubscribers ?? 0) || 0,
        totalBlacklisted: Number(item.totalBlacklisted ?? 0) || 0,
      }));
  } catch {
    return [];
  }
}

function summarizeBrevoLists(lists: readonly BrevoListSummary[]): string {
  if (lists.length === 0) return 'Listas en Brevo: ninguna encontrada.';
  const items = lists.slice(0, 6).map(
    (list) => `#${list.id} ${list.name} (${Math.max(list.totalSubscribers, list.uniqueSubscribers)} total, ${list.totalBlacklisted} en lista negra)`,
  );
  return `Listas en Brevo: ${items.join(', ')}.`;
}

export async function resolveBrevoListId(deps?: BrevoDeps): Promise<number | null> {
  const env = deps?.env ?? process.env;
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const configured = parseConfiguredListId(env);
  if (configured) return configured;

  const headers = brevoHeaders(env);
  const listsRes = await fetchImpl(`${BREVO_API_BASE}/contacts/lists?limit=20`, {
    method: 'GET',
    headers,
  });
  if (listsRes.ok) {
    const data = (await listsRes.json()) as { lists?: Array<{ id?: number; name?: string }> };
    const lists = Array.isArray(data.lists) ? data.lists : [];
    const preferred = lists.find(
      (item) => typeof item.name === 'string' && item.name.trim().toLowerCase() === DEFAULT_LIST_NAME.toLowerCase(),
    );
    if (typeof preferred?.id === 'number' && preferred.id > 0) return preferred.id;
    const firstValid = lists.find((item) => typeof item.id === 'number' && item.id > 0);
    if (typeof firstValid?.id === 'number') return firstValid.id;
  }

  let folderId = 1;
  const foldersRes = await fetchImpl(`${BREVO_API_BASE}/contacts/folders?limit=10`, {
    method: 'GET',
    headers,
  });
  if (foldersRes.ok) {
    const folderData = (await foldersRes.json()) as { folders?: Array<{ id?: number }> };
    const existingFolder = Array.isArray(folderData.folders)
      ? folderData.folders.find((item) => typeof item.id === 'number' && item.id > 0)
      : undefined;
    if (typeof existingFolder?.id === 'number') {
      folderId = existingFolder.id;
    } else {
      const createFolderRes = await fetchImpl(`${BREVO_API_BASE}/contacts/folders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: DEFAULT_FOLDER_NAME }),
      });
      if (createFolderRes.ok) {
        const created = (await createFolderRes.json()) as { id?: number };
        if (typeof created.id === 'number' && created.id > 0) folderId = created.id;
      }
    }
  }

  const createListRes = await fetchImpl(`${BREVO_API_BASE}/contacts/lists`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: DEFAULT_LIST_NAME, folderId }),
  });
  if (!createListRes.ok) return null;
  const createdList = (await createListRes.json()) as { id?: number };
  return typeof createdList.id === 'number' && createdList.id > 0 ? createdList.id : null;
}

export async function subscribeToBrevo(
  email: string,
  options?: { name?: string; planInterest?: string },
  deps?: BrevoDeps,
): Promise<BrevoSubscribeResult> {
  const env = deps?.env ?? process.env;
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const normalizedEmail = email.trim().toLowerCase();

  if (!isValidSubscriberEmail(normalizedEmail)) {
    return { ok: false, error: 'invalid_email' };
  }
  if (!isBrevoConfigured(env)) {
    return { ok: false, error: 'newsletter_not_configured' };
  }

  try {
    const listId = await resolveBrevoListId({ env, fetchImpl });
    if (!listId) {
      return { ok: false, error: 'list_unavailable' };
    }

    const attributes: Record<string, string> = {};
    const cleanName = options?.name?.trim().slice(0, 120);
    const cleanPlan = options?.planInterest?.trim().slice(0, 120);
    if (cleanName) attributes.FIRSTNAME = cleanName;
    if (cleanPlan) attributes.PLAN_INTEREST = cleanPlan;

    const payload: Record<string, unknown> = {
      email: normalizedEmail,
      updateEnabled: true,
      emailBlacklisted: false,
      listIds: [listId],
    };
    if (Object.keys(attributes).length > 0) payload.attributes = attributes;

    const response = await fetchImpl(`${BREVO_API_BASE}/contacts`, {
      method: 'POST',
      headers: brevoHeaders(env),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = (await response.json().catch(() => ({}))) as { message?: unknown };
      const message = typeof errorData.message === 'string' ? errorData.message : '';
      if (response.status === 400 && message.toLowerCase().includes('already exist')) {
        try {
          await fetchImpl(`${BREVO_API_BASE}/contacts/${encodeURIComponent(normalizedEmail)}`, {
            method: 'PUT',
            headers: brevoHeaders(env),
            body: JSON.stringify({
              emailBlacklisted: false,
              listIds: [listId],
              ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
            }),
          });
        } catch {
          // Best-effort refresh for existing contacts.
        }
        return { ok: true, alreadySubscribed: true, listId };
      }
      return { ok: false, error: 'provider_error' };
    }

    return { ok: true, listId };
  } catch {
    return { ok: false, error: 'provider_unavailable' };
  }
}

export function buildDigestEmail(
  reports: PublishedReport[],
  options?: { baseUrl?: string; dateLabel?: string },
): { subject: string; htmlContent: string } {
  const baseUrl = (options?.baseUrl ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'https://elironico.com').replace(/\/$/, '');
  const selected = reports.slice(0, 5);
  const dateLabel = options?.dateLabel
    ?? new Intl.DateTimeFormat('es-AR', { dateStyle: 'long' }).format(new Date());
  const subject = selected.length === 1
    ? `El Irónico · ${selected[0]!.title}`
    : `El Irónico · ${selected.length} nuevos informes (${dateLabel})`;

  const allHumanReviewed = selected.every((report) =>
    report.sources.some(
      (s) =>
        s.clase === 'fuente_primaria'
        && typeof s.revisadaPor === 'string'
        && s.revisadaPor.trim().length >= 4
        && !/redacci[oó]n|el ir[oó]nico/i.test(s.revisadaPor),
    ),
  );

  const cardsHtml = selected.map((report) => {
    const url = `${baseUrl}/informes/${encodeURIComponent(report.slug)}`;
    const date = formatReportDate(report.publishedAt);
    const primaryCount = report.sources.filter((s) => s.clase === 'fuente_primaria').length;
    const sourceLabel = primaryCount === 1 ? '1 fuente primaria' : `${primaryCount} fuentes primarias`;
    const formatLabel = report.formato === 'nota_breve' ? 'Nota breve' : 'Informe';
    const excerpt = escapeHtml(report.bajada || reportExcerpt(report.reportText, 240));
    const title = escapeHtml(report.title);
    const meta = escapeHtml([formatLabel, date, sourceLabel].filter(Boolean).join(' · '));
    return `
      <tr>
        <td style="padding: 18px 0; border-bottom: 1px solid #dbd5c8;">
          <p style="margin: 0 0 6px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #6c6860;">${meta}</p>
          <h2 style="margin: 0 0 8px; font-family: Georgia, 'Times New Roman', serif; font-size: 21px; line-height: 1.25; color: #141413;">
            <a href="${escapeHtml(url)}" style="color: #141413; text-decoration: none;">${title}</a>
          </h2>
          <p style="margin: 0 0 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; font-size: 14px; line-height: 1.6; color: #4a4741;">${excerpt}</p>
          <a href="${escapeHtml(url)}" style="display: inline-block; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; font-weight: 700; color: #e0482b; text-decoration: none; border-bottom: 2px solid #e0482b; padding-bottom: 2px;">Leer informe completo →</a>
        </td>
      </tr>`;
  }).join('');

  const htmlContent = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #f6f3ec; color: #141413;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f6f3ec; padding: 28px 14px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 620px; background-color: #fffdf9; border: 1px solid #dbd5c8; border-top: 4px solid #e0482b; border-radius: 12px; padding: 28px 26px;">
            <tr>
              <td style="padding-bottom: 18px; border-bottom: 1px solid #dbd5c8;">
                <p style="margin: 0 0 4px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #e0482b;">EL IRÓNICO · BOLETÍN EDITORIAL</p>
                <h1 style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 26px; line-height: 1.15; color: #141413;">Informes recientes con documentación enlazada</h1>
                <p style="margin: 8px 0 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; font-size: 14px; line-height: 1.55; color: #4f4c46;">${escapeHtml(dateLabel)}${allHumanReviewed ? ' · Fuentes primarias revisadas por firma humana.' : ''}</p>
              </td>
            </tr>
            ${cardsHtml}
            <tr>
              <td style="padding-top: 22px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; font-size: 13px; line-height: 1.6; color: #6c6860;">
                <p style="margin: 0 0 12px;">
                  <a href="${escapeHtml(`${baseUrl}/metodologia`)}" style="color: #141413; text-decoration: underline;">Metodología</a>
                  &nbsp;·&nbsp;
                  <a href="${escapeHtml(`${baseUrl}/apoyar`)}" style="color: #e0482b; font-weight: 700; text-decoration: underline;">Apoyar el proyecto</a>
                </p>
                <p style="margin: 0; font-size: 12px;">Recibís este correo porque te suscribiste al boletín de El Irónico. Podés darte de baja en un clic: <a href="{{ unsubscribe }}" style="color: #4f4c46; text-decoration: underline;">Cancelar suscripción</a>.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, htmlContent };
}

export async function sendBrevoCampaign(
  params: { subject: string; htmlContent: string; listId?: number },
  deps?: BrevoDeps,
): Promise<BrevoSendResult> {
  const env = deps?.env ?? process.env;
  const fetchImpl = deps?.fetchImpl ?? fetch;

  if (!isBrevoConfigured(env)) {
    return { ok: false, error: 'newsletter_not_configured' };
  }

  try {
    const configuredListId = params.listId ?? parseConfiguredListId(env);
    let inspectedLists: BrevoListSummary[] = [];
    let listIds: number[] = [];

    if (configuredListId) {
      listIds = [configuredListId];
    } else {
      inspectedLists = await listBrevoLists({ env, fetchImpl });
      const activeWithNonBlacklisted = inspectedLists.filter(
        (list) => Math.max(list.uniqueSubscribers, list.totalSubscribers) > list.totalBlacklisted,
      );
      const anyPopulated = inspectedLists.filter(
        (list) => Math.max(list.uniqueSubscribers, list.totalSubscribers) > 0,
      );
      if (activeWithNonBlacklisted.length > 0) {
        listIds = activeWithNonBlacklisted.map((list) => list.id);
      } else if (anyPopulated.length > 0) {
        listIds = anyPopulated.map((list) => list.id);
      } else {
        const fallbackId = await resolveBrevoListId({ env, fetchImpl });
        if (fallbackId) listIds = [fallbackId];
      }
    }

    if (listIds.length === 0) {
      const detail = 'No se encontró ni pudo crearse una lista en Brevo (verificá permisos de la clave o IP autorizada).';
      console.error('[brevo]', detail);
      return { ok: false, error: 'list_unavailable', detail };
    }

    const headers = brevoHeaders(env);
    const campaignName = `El Irónico Digest - ${new Date().toISOString().slice(0, 10)}`;
    const createRes = await fetchImpl(`${BREVO_API_BASE}/emailCampaigns`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sender: brevoSender(env),
        name: campaignName,
        subject: params.subject,
        htmlContent: params.htmlContent,
        recipients: { listIds },
      }),
    });

    if (!createRes.ok) {
      let detail = await extractBrevoErrorDetail(createRes);
      if (createRes.status === 400 && /no contacts|recipients/i.test(detail)) {
        const lists = inspectedLists.length > 0 ? inspectedLists : await listBrevoLists({ env, fetchImpl });
        detail = `${detail} · ${summarizeBrevoLists(lists)}`;
      }
      console.error('[brevo] campaign_create_failed:', detail);
      return { ok: false, error: 'campaign_create_failed', status: createRes.status, detail };
    }
    const created = (await createRes.json()) as { id?: number };
    if (typeof created.id !== 'number' || created.id <= 0) {
      return { ok: false, error: 'campaign_create_failed', detail: 'Brevo no devolvió un ID de campaña válido.' };
    }

    const sendRes = await fetchImpl(`${BREVO_API_BASE}/emailCampaigns/${created.id}/sendNow`, {
      method: 'POST',
      headers,
    });
    if (!sendRes.ok) {
      let detail = await extractBrevoErrorDetail(sendRes);
      if (sendRes.status === 400 && /no contacts|recipients/i.test(detail)) {
        const lists = inspectedLists.length > 0 ? inspectedLists : await listBrevoLists({ env, fetchImpl });
        detail = `${detail} · ${summarizeBrevoLists(lists)}`;
      }
      console.error('[brevo] campaign_send_failed:', detail);
      return { ok: false, error: 'campaign_send_failed', campaignId: created.id, status: sendRes.status, detail };
    }

    return { ok: true, campaignId: created.id };
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 140) : 'Error de red con Brevo';
    console.error('[brevo] provider_unavailable:', detail);
    return { ok: false, error: 'provider_unavailable', detail };
  }
}

export async function sendBrevoTestEmail(
  params: { toEmail: string; subject: string; htmlContent: string },
  deps?: BrevoDeps,
): Promise<{ ok: boolean; status?: number; error?: string; detail?: string }> {
  const env = deps?.env ?? process.env;
  const fetchImpl = deps?.fetchImpl ?? fetch;

  if (!isBrevoConfigured(env)) {
    return { ok: false, error: 'newsletter_not_configured' };
  }
  if (!isValidSubscriberEmail(params.toEmail)) {
    return { ok: false, error: 'invalid_email' };
  }

  try {
    const response = await fetchImpl(`${BREVO_API_BASE}/smtp/email`, {
      method: 'POST',
      headers: brevoHeaders(env),
      body: JSON.stringify({
        sender: brevoSender(env),
        to: [{ email: params.toEmail.trim().toLowerCase() }],
        subject: params.subject,
        htmlContent: params.htmlContent,
      }),
    });
    if (!response.ok) {
      const detail = await extractBrevoErrorDetail(response);
      console.error('[brevo] test_email_failed:', detail);
      return { ok: false, error: 'test_email_failed', status: response.status, detail };
    }
    return { ok: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 140) : 'Error de red con Brevo';
    console.error('[brevo] provider_unavailable:', detail);
    return { ok: false, error: 'provider_unavailable', detail };
  }
}
