import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { middleware } from '../src/middleware';
import { buildSwgInitSnippet, getGoogleSwgPublicationId, isGoogleDonationsConfigured } from '../src/lib/google-donations';
import { handleReaderRevenueWebhook } from '../src/lib/reader-revenue-webhook';
import {
  buildDigestEmail,
  isBrevoConfigured,
  isValidSubscriberEmail,
  sendBrevoCampaign,
  sendBrevoTestEmail,
  subscribeToBrevo,
} from '../src/lib/brevo-newsletter';
import {
  emptyDigestState,
  handleNewsletterDigestJob,
  type NewsletterDigestState,
  type NewsletterDigestStore,
} from '../src/lib/newsletter-digest-job';
import { handleNewsletterSubscribe } from '../src/lib/newsletter-subscribe-handler';
import type { PublishedReport } from '../src/lib/public-reports';

const sampleReports: PublishedReport[] = [
  {
    id: 'rep-1',
    slug: 'analisis-primera-prueba',
    title: 'Análisis sobre <presupuesto> "oficial"',
    formato: 'informe',
    genero: 'reportaje',
    bajada: 'Bajada de prueba sobre el presupuesto oficial.',
    titularAnalizado: 'Titular analizado sobre presupuesto oficial',
    parrafos: ['Texto analítico basado en documentos públicos verificables.'],
    tablaContraste: [],
    criteriosAplicados: [],
    criteriosExcluidos: [],
    reportText: 'Texto analítico basado en documentos públicos verificables.',
    comparisonText: 'Contraste entre documento y titular.',
    editor: 'Redacción El Irónico',
    approvedAt: '2026-12-22T14:50:00.000Z',
    publishedAt: '2026-12-22T15:00:00.000Z',
    queFalta: 'Falta el detalle por jurisdicción.',
    sources: [{ id: 's1', outlet: 'Boletín Oficial', url: 'https://www.boletinoficial.gob.ar/' }],
    citas: [],
    cifras: [],
    discoveryAttribution: null,
    wordCount: 7,
  },
  {
    id: 'rep-2',
    slug: 'analisis-segunda-prueba',
    title: 'Segundo informe de verificación',
    formato: 'nota_breve',
    genero: 'noticia_dura',
    bajada: 'Bajada breve de verificación.',
    titularAnalizado: null,
    parrafos: ['Segundo análisis con enlaces directos a registros públicos.'],
    tablaContraste: [],
    criteriosAplicados: [],
    criteriosExcluidos: [],
    reportText: 'Segundo análisis con enlaces directos a registros públicos.',
    comparisonText: '',
    editor: 'Redacción El Irónico',
    approvedAt: '2026-12-21T14:50:00.000Z',
    publishedAt: '2026-12-21T15:00:00.000Z',
    queFalta: '',
    sources: [],
    citas: [],
    cifras: [],
    discoveryAttribution: null,
    wordCount: 8,
  },
];

const brevoEnv = {
  BREVO_API_KEY: 'synthetic-brevo-key',
  BREVO_SENDER_EMAIL: 'boletin@elironico.com',
  BREVO_SENDER_NAME: 'El Irónico',
  BREVO_LIST_ID: '12',
  NEXT_PUBLIC_SITE_URL: 'https://elironico.com',
};

test('google SWG publication ID validation accepts valid IDs and rejects unsafe strings', () => {
  assert.equal(getGoogleSwgPublicationId({ NEXT_PUBLIC_GOOGLE_SWG_PUBLICATION_ID: 'CAowg7u3DA' }), 'CAowg7u3DA');
  assert.equal(isGoogleDonationsConfigured({ NEXT_PUBLIC_GOOGLE_SWG_PUBLICATION_ID: 'CAowg7u3DA' }), true);
  assert.equal(getGoogleSwgPublicationId({ NEXT_PUBLIC_GOOGLE_SWG_PUBLICATION_ID: '' }), null);
  assert.equal(getGoogleSwgPublicationId({ NEXT_PUBLIC_GOOGLE_SWG_PUBLICATION_ID: 'bad";alert(1)//' }), null);
  assert.equal(getGoogleSwgPublicationId({ NEXT_PUBLIC_GOOGLE_SWG_PUBLICATION_ID: 'ab' }), null);
  assert.equal(isGoogleDonationsConfigured({}), false);

  const snippet = buildSwgInitSnippet('CAowg7u3DA');
  assert.match(snippet, /"CAowg7u3DA:openaccess"/);
  assert.match(snippet, /basicSubscriptions\.init/);
  assert.throws(() => buildSwgInitSnippet('bad"<script>'), /Invalid Google SWG publication ID/);
});

test('reader revenue webhook enforces server-only RRM_WEBHOOK_SECRET and validates payload', async () => {
  const unconfigured = await handleReaderRevenueWebhook(
    new Request('https://example.invalid/api/reader-revenue/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    }),
    { env: { NEXT_PUBLIC_RRM_WEBHOOK_SECRET: 'must-be-ignored' } },
  );
  assert.equal(unconfigured.status, 503);

  const badSecret = await handleReaderRevenueWebhook(
    new Request('https://example.invalid/api/reader-revenue/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-rrm-secret': 'wrong' },
      body: JSON.stringify({ type: 'purchase', productId: 'p1', customerEmail: 'reader@example.com' }),
    }),
    { env: { RRM_WEBHOOK_SECRET: 'server-secret-value-123456' } },
  );
  assert.equal(badSecret.status, 401);

  const invalidPayload = await handleReaderRevenueWebhook(
    new Request('https://example.invalid/api/reader-revenue/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-rrm-secret': 'server-secret-value-123456' },
      body: JSON.stringify({ type: 'purchase', productId: '', customerEmail: 'not-an-email' }),
    }),
    { env: { RRM_WEBHOOK_SECRET: 'server-secret-value-123456' } },
  );
  assert.equal(invalidPayload.status, 400);

  let subscribedEmail = '';
  let subscribedPlan = '';
  const okRes = await handleReaderRevenueWebhook(
    new Request('https://example.invalid/api/reader-revenue/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-rrm-secret': 'server-secret-value-123456' },
      body: JSON.stringify({
        type: 'purchase',
        productId: 'SWGPD.test',
        customerEmail: 'Reader@Example.com',
        customerName: 'Lectora',
      }),
    }),
    {
      env: { RRM_WEBHOOK_SECRET: 'server-secret-value-123456' },
      subscribe: async (email, opts) => {
        subscribedEmail = email;
        subscribedPlan = opts?.planInterest ?? '';
        return { ok: true, listId: 12 };
      },
    },
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal(subscribedEmail, 'reader@example.com');
  assert.equal(subscribedPlan, 'SWGPD.test');
});

test('brevo helpers validate emails, handle existing contacts, and escape digest HTML', async () => {
  assert.equal(isValidSubscriberEmail('lector@example.com'), true);
  assert.equal(isValidSubscriberEmail('bad\r\n@example.com'), false);
  assert.equal(isValidSubscriberEmail('not-an-email'), false);
  assert.equal(isBrevoConfigured(brevoEnv), true);
  assert.equal(isBrevoConfigured({ BREVO_API_KEY: 'only-key' }), false);

  const missingCfg = await subscribeToBrevo('lector@example.com', undefined, { env: {} });
  assert.equal(missingCfg.ok, false);
  assert.equal(missingCfg.error, 'newsletter_not_configured');

  const okCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const created = await subscribeToBrevo(
    'lector@example.com',
    { name: 'Ana' },
    {
      env: brevoEnv,
      fetchImpl: async (url, init) => {
        okCalls.push({
          url: String(url),
          body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {},
        });
        return new Response(JSON.stringify({ id: 99 }), { status: 201 });
      },
    },
  );
  assert.equal(created.ok, true);
  assert.equal(created.listId, 12);
  assert.equal(okCalls.length, 1);
  assert.equal(okCalls[0]?.body.emailBlacklisted, false);

  const alreadyExists = await subscribeToBrevo(
    'lector@example.com',
    undefined,
    {
      env: brevoEnv,
      fetchImpl: async () => new Response(JSON.stringify({ message: 'Contact already exist' }), { status: 400 }),
    },
  );
  assert.equal(alreadyExists.ok, true);
  assert.equal(alreadyExists.alreadySubscribed, true);

  const digest = buildDigestEmail(sampleReports, { baseUrl: 'https://elironico.com', dateLabel: '22 de diciembre de 2026' });
  assert.match(digest.htmlContent, /&lt;presupuesto&gt; &quot;oficial&quot;/);
  assert.doesNotMatch(digest.htmlContent, /<presupuesto>/);
  assert.match(digest.htmlContent, /https:\/\/elironico\.com\/informes\/analisis-primera-prueba/);
  assert.match(digest.htmlContent, /\{\{ unsubscribe \}\}/);
  assert.match(digest.htmlContent, /https:\/\/elironico\.com\/apoyar/);
});

test('newsletter digest cron enforces secret, enable flag, and skips already-sent reports', async () => {
  const cronSecret = 'synthetic-cron-secret-with-32-chars';
  let state: NewsletterDigestState = emptyDigestState();
  let sendCalls = 0;

  const store: NewsletterDigestStore = {
    async getState() { return state; },
    async saveState(next) { state = next; },
    async listPublished() { return sampleReports; },
  };

  const makeReq = (bearer?: string) => new Request('https://example.invalid/api/jobs/newsletter', {
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
  });

  const noSecret = await handleNewsletterDigestJob(makeReq(cronSecret), { cronSecret: '', enabled: true, env: brevoEnv, store });
  assert.equal(noSecret.status, 503);

  const badBearer = await handleNewsletterDigestJob(makeReq('wrong-secret'), { cronSecret, enabled: true, env: brevoEnv, store });
  assert.equal(badBearer.status, 401);

  const disabled = await handleNewsletterDigestJob(makeReq(cronSecret), { cronSecret, enabled: false, env: brevoEnv, store });
  assert.equal(disabled.status, 403);

  const emptyStore: NewsletterDigestStore = {
    async getState() { return emptyDigestState(); },
    async saveState() { throw new Error('should not save'); },
    async listPublished() { return []; },
  };
  const noReports = await handleNewsletterDigestJob(makeReq(cronSecret), {
    cronSecret,
    enabled: true,
    env: brevoEnv,
    store: emptyStore,
    sendCampaign: async () => { sendCalls += 1; return { ok: true, campaignId: 1 }; },
  });
  assert.equal(noReports.status, 200);
  assert.deepEqual(await noReports.json(), { ok: true, skipped: true, reason: 'no_new_reports', sentCount: 0 });
  assert.equal(sendCalls, 0);

  const firstRun = await handleNewsletterDigestJob(makeReq(cronSecret), {
    cronSecret,
    enabled: true,
    env: brevoEnv,
    store,
    sendCampaign: async () => { sendCalls += 1; return { ok: true, campaignId: 77 }; },
    now: () => new Date('2026-12-22T18:00:00.000Z'),
  });
  assert.equal(firstRun.status, 200);
  assert.deepEqual(await firstRun.json(), { ok: true, skipped: false, sentCount: 2, campaignId: 77 });
  assert.equal(sendCalls, 1);
  assert.deepEqual(state.sentInformeIds, ['rep-1', 'rep-2']);
  assert.equal(state.lastCampaignId, 77);

  const secondRun = await handleNewsletterDigestJob(makeReq(cronSecret), {
    cronSecret,
    enabled: true,
    env: brevoEnv,
    store,
    sendCampaign: async () => { sendCalls += 1; return { ok: true, campaignId: 78 }; },
  });
  assert.equal(secondRun.status, 200);
  assert.deepEqual(await secondRun.json(), { ok: true, skipped: true, reason: 'no_new_reports', sentCount: 0 });
  assert.equal(sendCalls, 1);
});

test('newsletter subscribe endpoint validates input, traps honeypot, and fails closed when unconfigured', async () => {
  const rateLimiter = new Map();
  let calls = 0;

  const invalid = await handleNewsletterSubscribe(
    new Request('https://example.invalid/api/newsletter/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '1.2.3.4' },
      body: JSON.stringify({ email: 'mal-formato' }),
    }),
    { env: brevoEnv, rateLimiter },
  );
  assert.equal(invalid.status, 400);

  const honeypot = await handleNewsletterSubscribe(
    new Request('https://example.invalid/api/newsletter/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '1.2.3.4' },
      body: JSON.stringify({ email: 'bot@example.com', website: 'https://spam.invalid' }),
    }),
    {
      env: brevoEnv,
      rateLimiter,
      subscribe: async () => { calls += 1; return { ok: true }; },
    },
  );
  assert.equal(honeypot.status, 200);
  assert.equal(calls, 0);

  const unconfigured = await handleNewsletterSubscribe(
    new Request('https://example.invalid/api/newsletter/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '5.6.7.8' },
      body: JSON.stringify({ email: 'lector@example.com' }),
    }),
    { env: {}, rateLimiter },
  );
  assert.equal(unconfigured.status, 503);
});

test('admin newsletter route stays closed behind middleware without verified session', async () => {
  const res = await middleware(new NextRequest('https://example.invalid/api/admin/newsletter', { method: 'POST' }));
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'admin_authentication_required' });
});

test('sendBrevoTestEmail returns sanitized provider detail on error without leaking api key', async () => {
  const res = await sendBrevoTestEmail(
    { toEmail: 'admin@elironico.com', subject: 'Prueba', htmlContent: '<p>Hola</p>' },
    {
      env: brevoEnv,
      fetchImpl: async () => Response.json(
        { code: 'unauthorized', message: 'Key not found or IP not authorized' },
        { status: 401 },
      ),
    },
  );
  assert.equal(res.ok, false);
  assert.equal(res.status, 401);
  assert.match(String(res.detail), /HTTP 401 \(unauthorized\): Key not found or IP not authorized/);
  assert.doesNotMatch(String(res.detail), /synthetic-brevo-key/);
});

test('sendBrevoCampaign targets populated non-blacklisted lists automatically when BREVO_LIST_ID is unset', async () => {
  let sentListIds: number[] = [];
  let sentNowCalled = false;
  const envWithoutList = {
    BREVO_API_KEY: 'synthetic-brevo-key',
    BREVO_SENDER_EMAIL: 'boletin@elironico.com',
    BREVO_SENDER_NAME: 'El Irónico',
  };
  const result = await sendBrevoCampaign(
    { subject: 'Resumen', htmlContent: '<p>Contenido</p>' },
    {
      env: envWithoutList,
      fetchImpl: async (url, init) => {
        const u = String(url);
        if (u.includes('/contacts/lists')) {
          return Response.json({
            lists: [
              { id: 5, name: 'Boletín El Irónico', totalSubscribers: 0, uniqueSubscribers: 0, totalBlacklisted: 0 },
              { id: 7, name: 'El Irónico - Plan Básico', totalSubscribers: 2, uniqueSubscribers: 2, totalBlacklisted: 0 },
            ],
          });
        }
        if (u.endsWith('/emailCampaigns') && init?.method === 'POST') {
          const payload = JSON.parse(String(init.body)) as { recipients?: { listIds?: number[] } };
          sentListIds = payload.recipients?.listIds ?? [];
          return Response.json({ id: 55 }, { status: 201 });
        }
        if (u.endsWith('/emailCampaigns/55/sendNow') && init?.method === 'POST') {
          sentNowCalled = true;
          return new Response(null, { status: 204 });
        }
        return new Response('unexpected', { status: 500 });
      },
    },
  );
  assert.equal(result.ok, true);
  assert.equal(result.campaignId, 55);
  assert.deepEqual(sentListIds, [7]);
  assert.equal(sentNowCalled, true);
});
