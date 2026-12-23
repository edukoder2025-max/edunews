import { requireAdmin } from '../../../../lib/admin-auth';
import {
  buildDigestEmail,
  isBrevoConfigured,
  sendBrevoCampaign,
  sendBrevoTestEmail,
} from '../../../../lib/brevo-newsletter';
import {
  createSupabaseNewsletterStore,
  mergeSentIds,
  selectUnsentReports,
} from '../../../../lib/newsletter-digest-job';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'x-content-type-options': 'nosniff',
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  const adminEmail = await requireAdmin(request);
  if (!adminEmail) return json({ error: 'admin_authentication_required' }, 401);

  if (!isBrevoConfigured()) {
    return json({ error: 'newsletter_not_configured' }, 503);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  const action = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as { action?: unknown }).action
    : undefined;
  if (action !== 'test' && action !== 'send') {
    return json({ error: 'invalid_action' }, 400);
  }

  try {
    const store = createSupabaseNewsletterStore();
    const published = await store.listPublished(15);
    if (published.length === 0) {
      return json({ ok: true, skipped: true, reason: 'no_published_reports', sentCount: 0 });
    }

    if (action === 'test') {
      const sample = published.slice(0, 5);
      const email = buildDigestEmail(sample, { baseUrl: process.env.NEXT_PUBLIC_SITE_URL });
      const res = await sendBrevoTestEmail({
        toEmail: adminEmail,
        subject: `[PRUEBA] ${email.subject}`,
        htmlContent: email.htmlContent,
      });
      if (!res.ok) {
        return json({
          ok: false,
          error: res.error ?? 'test_email_failed',
          ...(res.status ? { status: res.status } : {}),
          ...(res.detail ? { detail: res.detail } : {}),
        }, 502);
      }
      return json({ ok: true, action: 'test', sentCount: sample.length });
    }

    const state = await store.getState();
    const unsent = selectUnsentReports(published, state, 5);
    if (unsent.length === 0) {
      return json({ ok: true, skipped: true, reason: 'no_new_reports', sentCount: 0 });
    }

    const email = buildDigestEmail(unsent, { baseUrl: process.env.NEXT_PUBLIC_SITE_URL });
    const res = await sendBrevoCampaign(email);
    if (!res.ok) {
      return json({
        ok: false,
        error: res.error ?? 'campaign_send_failed',
        ...(res.status ? { status: res.status } : {}),
        ...(res.detail ? { detail: res.detail } : {}),
      }, 502);
    }

    await store.saveState({
      lastSentAt: new Date().toISOString(),
      sentInformeIds: mergeSentIds(state.sentInformeIds, unsent.map((item) => item.id)),
      lastCampaignId: res.campaignId ?? null,
    });
    return json({
      ok: true,
      action: 'send',
      skipped: false,
      sentCount: unsent.length,
      campaignId: res.campaignId ?? null,
    });
  } catch (error) {
    const detail = error instanceof Error
      ? `${error.name}: ${error.message}`.replace(/[\r\n\t]+/g, ' ').slice(0, 140)
      : 'Error inesperado al ejecutar el envío.';
    console.error('[admin-newsletter]', detail);
    return json({ ok: false, error: 'newsletter_action_failed', detail }, 503);
  }
}
