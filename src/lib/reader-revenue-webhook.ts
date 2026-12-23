import { timingSafeEqual } from 'node:crypto';
import { isBrevoConfigured, isValidSubscriberEmail, subscribeToBrevo, type BrevoDeps, type BrevoSubscribeResult } from './brevo-newsletter';

export interface ReaderRevenueWebhookDeps {
  env?: Record<string, string | undefined>;
  subscribe?: (email: string, options?: { name?: string; planInterest?: string }, deps?: BrevoDeps) => Promise<BrevoSubscribeResult>;
  fetchImpl?: typeof fetch;
}

function constantTimeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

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

export async function handleReaderRevenueWebhook(
  request: Request,
  deps?: ReaderRevenueWebhookDeps,
): Promise<Response> {
  const env = deps?.env ?? process.env;
  const secret = env.RRM_WEBHOOK_SECRET?.trim() ?? '';
  if (!secret) {
    return json({ error: 'webhook_not_configured' }, 503);
  }

  const provided = request.headers.get('x-rrm-secret')?.trim() ?? '';
  if (!provided || !constantTimeMatch(secret, provided)) {
    return json({ error: 'unauthorized' }, 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: 'invalid_payload' }, 400);
  }

  const payload = body as {
    type?: unknown;
    productId?: unknown;
    customerEmail?: unknown;
    customerName?: unknown;
  };
  const type = typeof payload.type === 'string' ? payload.type.trim() : '';
  const productId = typeof payload.productId === 'string' ? payload.productId.trim() : '';
  const customerEmail = typeof payload.customerEmail === 'string' ? payload.customerEmail.trim().toLowerCase() : '';
  const customerName = typeof payload.customerName === 'string' ? payload.customerName.trim().slice(0, 120) : undefined;

  if (!type || !productId || !isValidSubscriberEmail(customerEmail)) {
    return json({ error: 'invalid_payload' }, 400);
  }

  const subscribeFn = deps?.subscribe ?? subscribeToBrevo;
  if (deps?.subscribe || isBrevoConfigured(env)) {
    const result = await subscribeFn(
      customerEmail,
      { name: customerName, planInterest: productId },
      { env, fetchImpl: deps?.fetchImpl },
    );
    if (!result.ok) {
      return json({ error: result.error ?? 'provider_error' }, 502);
    }
  }

  return json({ ok: true });
}
