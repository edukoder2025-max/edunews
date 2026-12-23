import {
  isBrevoConfigured,
  isValidSubscriberEmail,
  subscribeToBrevo,
  type BrevoDeps,
  type BrevoSubscribeResult,
} from './brevo-newsletter';

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 5;
const MAX_TRACKED_IPS = 2000;

export interface SubscribeRateEntry {
  count: number;
  resetAt: number;
}

export interface NewsletterSubscribeDeps {
  env?: Record<string, string | undefined>;
  subscribe?: (email: string, options?: { name?: string; planInterest?: string }, deps?: BrevoDeps) => Promise<BrevoSubscribeResult>;
  fetchImpl?: typeof fetch;
  rateLimiter?: Map<string, SubscribeRateEntry>;
  now?: () => number;
}

const defaultRateLimiter = new Map<string, SubscribeRateEntry>();

function clientIpKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp ? realIp.slice(0, 64) : 'unknown';
}

function isRateLimited(
  limiter: Map<string, SubscribeRateEntry>,
  key: string,
  nowMs: number,
): boolean {
  const existing = limiter.get(key);
  if (!existing || existing.resetAt <= nowMs) {
    if (limiter.size >= MAX_TRACKED_IPS) {
      for (const [entryKey, entry] of limiter.entries()) {
        if (entry.resetAt <= nowMs) limiter.delete(entryKey);
      }
      if (limiter.size >= MAX_TRACKED_IPS) {
        const oldest = limiter.keys().next().value;
        if (oldest) limiter.delete(oldest);
      }
    }
    limiter.set(key, { count: 1, resetAt: nowMs + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  existing.count += 1;
  return existing.count > RATE_LIMIT_MAX_REQUESTS;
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

export async function handleNewsletterSubscribe(
  request: Request,
  deps?: NewsletterSubscribeDeps,
): Promise<Response> {
  const env = deps?.env ?? process.env;
  const nowMs = deps?.now ? deps.now() : Date.now();
  const limiter = deps?.rateLimiter ?? defaultRateLimiter;

  if (isRateLimited(limiter, clientIpKey(request), nowMs)) {
    return json({ ok: false, error: 'Demasiados intentos. Probá de nuevo en unos minutos.' }, 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Solicitud inválida.' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ ok: false, error: 'Solicitud inválida.' }, 400);
  }

  const { email, name, website } = body as { email?: unknown; name?: unknown; website?: unknown };
  // Honeypot: silently accept automated submissions without touching Brevo.
  if (typeof website === 'string' && website.trim().length > 0) {
    return json({ ok: true, message: 'Suscripción registrada.' }, 200);
  }

  if (typeof email !== 'string' || !isValidSubscriberEmail(email)) {
    return json({ ok: false, error: 'Ingresá un correo electrónico válido.' }, 400);
  }

  if (!isBrevoConfigured(env) && !deps?.subscribe) {
    return json({ ok: false, error: 'El proveedor de newsletter todavía no está configurado en este entorno.' }, 503);
  }

  const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : undefined;
  const subscribeFn = deps?.subscribe ?? subscribeToBrevo;
  const result = await subscribeFn(
    email,
    { name: cleanName || undefined },
    { env, fetchImpl: deps?.fetchImpl },
  );

  if (!result.ok) {
    const status = result.error === 'newsletter_not_configured' ? 503 : 502;
    return json({ ok: false, error: 'No se pudo completar la suscripción en este momento.' }, status);
  }

  return json({
    ok: true,
    alreadySubscribed: Boolean(result.alreadySubscribed),
    message: result.alreadySubscribed
      ? 'Este correo ya está suscrito al boletín de El Irónico.'
      : 'Suscripción confirmada. Te avisaremos solo cuando haya informes nuevos publicados.',
  });
}
