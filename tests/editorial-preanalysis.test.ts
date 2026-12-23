import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertSafePublicHttpsUrl,
  buildPreAnalysisPrompt,
  extractEphemeralArticleSignals,
  handleEditorialPreanalysisRequest,
  runEditorialPreanalysis,
} from '../src/lib/editorial-preanalysis';

const LONG_WORDS = Array.from({ length: 185 }, (_, i) => `termino${i}`).join(' ');

function sampleInterviewHtml(): string {
  return `<!doctype html>
  <html lang="es">
    <head>
      <title>Entrevista a Flavia Liberona - Medio Demo</title>
      <meta name="author" content="Equipo Medio Demo" />
      <meta property="article:section" content="Entrevistas" />
      <meta property="article:published_time" content="2026-12-22T14:00:00Z" />
      <script type="application/ld+json">
        {"@type":"Interview","headline":"Flavia Liberona: El acuerdo deja dudas","datePublished":"2026-12-22","author":{"name":"Periodista Demo"}}
      </script>
      <script>window.__SECRET_SCRIPT = 'ignored';</script>
    </head>
    <body>
      <nav>Menú principal navegación</nav>
      <article>
        <h1>Flavia Liberona: "El acuerdo deja dudas"</h1>
        <p>${LONG_WORDS} Además señaló pérdidas por 80 millones de dólares en una primera mirada.</p>
      </article>
      <footer>Copyright medio</footer>
    </body>
  </html>`;
}

test('preanalyze endpoint fails closed without admin session and enforces no-store cache control', async () => {
  const req = new Request('https://example.invalid/api/admin/editorial/preanalyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://medio.example.org/entrevista', title: 'Nota demo' }),
  });
  const unauthorized = await handleEditorialPreanalysisRequest(req, null, {
    VERCEL_ENV: 'production',
    EDITORIAL_GENERATION_ENABLED: 'true',
  });
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get('cache-control'), 'no-store, max-age=0');
  assert.deepEqual(await unauthorized.json(), { error: 'admin_authentication_required' });
});

test('assertSafePublicHttpsUrl blocks localhost, private IPv4/IPv6 ranges, non-HTTPS, and internal DNS', async () => {
  for (const blocked of [
    'http://medio.example.org/nota',
    'https://localhost/admin',
    'https://127.0.0.1/internal',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/nota',
    'https://192.168.1.2/nota',
    'https://[::1]/nota',
    'https://user:pass@medio.example.org/nota',
    'https://medio.example.org:8443/nota',
  ]) {
    await assert.rejects(() => assertSafePublicHttpsUrl(blocked, { skipDnsLookup: true }), /unsafe_/);
  }

  await assert.rejects(
    () =>
      assertSafePublicHttpsUrl('https://evil.example.org/nota', {
        lookupHost: async () => [{ address: '127.0.0.1', family: 4 }] as never,
      }),
    /unsafe_resolved_ip/,
  );

  const safe = await assertSafePublicHttpsUrl('https://medio.example.org/nota', { skipDnsLookup: true });
  assert.equal(safe.hostname, 'medio.example.org');
});

test('extractEphemeralArticleSignals classifies completa, incompleta, and bloqueada accurately', () => {
  const ok = extractEphemeralArticleSignals(sampleInterviewHtml(), 'Fallback');
  assert.equal(ok.estadoLectura, 'completa');
  assert.ok(ok.palabrasUtiles >= 150);
  assert.equal(ok.seccionExtraida, 'Entrevistas');
  assert.equal(ok.autorExtraido, 'Periodista Demo');
  assert.equal(ok.fechaExtraida, '2026-12-22');
  assert.equal(ok.textoEphemero.includes('window.__SECRET_SCRIPT'), false);

  const prePrompt = buildPreAnalysisPrompt({
    url: 'https://medio.example.org/test',
    title: 'Titular de prueba',
    publisher: 'Medio Demo',
    fecha: '2026-12-23',
    signals: ok,
  });
  assert.match(prePrompt, /base_comparativa/);
  assert.match(prePrompt, /veinte mil inscriptos/);

  const shortHtml = '<html><body><article><p>Solo veinte palabras breves de adelanto insuficiente para auditar.</p></article></body></html>';
  const shortRes = extractEphemeralArticleSignals(shortHtml, 'Corta');
  assert.equal(shortRes.estadoLectura, 'incompleta');

  const paywallHtml = `<html><body><article><p>${LONG_WORDS} Contenido exclusivo para suscriptores. Suscríbete para seguir leyendo.</p></article></body></html>`;
  const blockedRes = extractEphemeralArticleSignals(paywallHtml, 'Paywall');
  assert.equal(blockedRes.estadoLectura, 'bloqueada');
  assert.equal(blockedRes.textoEphemero, '');
});

test('runEditorialPreanalysis performs ephemeral read + 1 Gemini call without returning raw article body', async () => {
  let usageRecorded = 0;
  let geminiCalls = 0;
  const aiPayload = {
    estado_lectura: 'completa',
    genero: 'entrevista',
    confianza: 0.94,
    evidencia_clasificacion: 'Titular con cita directa, sección Entrevistas y diálogo centrado en Flavia Liberona.',
    titular_exacto: 'Flavia Liberona: "El acuerdo deja dudas"',
    autor_pieza: 'Periodista Demo',
    fecha_pieza: '2026-12-22',
    actores_clave: ['Flavia Liberona', 'Medio Demo'],
    puntos_critica: [
      {
        dimension: 'Repregunta ante acusaciones',
        punto: 'Evaluar si el cuestionario repregunta sobre el sustento documental de las dudas.',
        por_que_importa: 'En entrevistas, la ausencia de otra voz no es error; la falta de repregunta sí.',
      },
      {
        dimension: 'Datos numéricos',
        punto: 'Comprobar autoría y metodología de la pérdida citada de 80 millones de dólares.',
        por_que_importa: 'Cifras millonarias citadas por el entrevistado requieren respaldo técnico.',
      },
    ],
    observaciones_sugeridas: [
      'La entrevista a Flavia Liberona recoge críticas sobre el acuerdo sin repreguntar por el documento exacto.',
      'Se mencionan pérdidas de 80 millones de dólares en una primera mirada sin aclarar la fuente metodológica.',
      'El titular destaca una cita de la entrevistada como eje central sin aclarar su interés institucional.',
    ],
    que_falta_sugerido: 'Falta repregunta sobre la metodología de los 80 millones de dólares y cita documental del acuerdo.',
    citas_sugeridas: [
      'en una primera mirada',
      'esta frase inventada no existe en la nota',
    ],
    cifras_sugeridas: [
      { valor: '80', unidad: 'millones de dólares', periodo: 'estimación citada', base_comparativa: 'pérdidas mencionadas' },
      { valor: '9999', unidad: 'inventada', periodo: '2026', base_comparativa: null },
    ],
    fuente_primaria_recomendada: 'Documento oficial del acuerdo o informe técnico del organismo ambiental.',
  };

  const result = await runEditorialPreanalysis(
    {
      url: 'https://medio.example.org/entrevista?utm_source=rss&#038;utm_medium=social',
      title: 'Flavia Liberona: "El acuerdo deja dudas"',
      publisher: 'Medio Demo',
      fecha_documento: '2026-12-22',
      origin: 'rss',
    },
    { VERCEL_ENV: 'production', EDITORIAL_GENERATION_ENABLED: 'true' },
    {
      recordAttempt: () => {
        usageRecorded += 1;
      },
      fetcher: async () => new Response(sampleInterviewHtml(), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
      generator: async (_prompt, role) => {
        geminiCalls += 1;
        assert.equal(role, 'GENERADORA');
        return JSON.stringify(aiPayload);
      },
    },
  );

  assert.equal(usageRecorded, 0);
  assert.equal(geminiCalls, 1);
  assert.equal(result.estado_lectura, 'completa');
  assert.equal(result.analisis_modo, 'ia_y_lectura');
  assert.equal(result.genero, 'entrevista');
  assert.equal(result.puntos_critica.length, 2);
  // Verifies fabricated quote and fabricated number are stripped against ephemeral read text:
  assert.deepEqual(result.citas_sugeridas.map((c) => c.texto), ['en una primera mirada']);
  assert.deepEqual(result.cifras_sugeridas.map((cf) => cf.valor), ['80']);
  // Ensures raw article body never leaks in returned JSON payload:
  assert.equal(JSON.stringify(result).includes('termino100'), false);
  assert.equal('textoEphemero' in result, false);
});

test('runEditorialPreanalysis blocks complete reading override on HTTP 403 and supports heuristic fallback when AI is disabled', async () => {
  const blocked = await runEditorialPreanalysis(
    {
      url: 'https://medio.example.org/entrevista-bloqueada',
      title: 'Ministro: "No habrá cambios"',
      publisher: 'Medio Demo',
    },
    { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' },
    {
      fetcher: async () => new Response('Forbidden', { status: 403 }),
      generator: async () => JSON.stringify({
        estado_lectura: 'completa',
        genero: 'entrevista',
        confianza: 0.9,
        evidencia_clasificacion: 'Titular tipo entrevista.',
        actores_clave: ['Ministro'],
        puntos_critica: [{ dimension: 'Lectura', punto: 'Leer manualmente', por_que_importa: 'HTTP 403 bloqueó acceso.' }],
        citas_sugeridas: ['No habrá cambios'],
      }),
    },
  );
  assert.equal(blocked.estado_lectura, 'bloqueada');
  assert.equal(blocked.publicable, false);
  assert.deepEqual(blocked.citas_sugeridas, []);
  assert.match(String(blocked.aviso_lectura), /403/);

  const heuristic = await runEditorialPreanalysis(
    {
      url: 'https://medio.example.org/opinion/columna-demo',
      title: 'Por qué falla la regla fiscal | Opinión',
      publisher: 'Medio Demo',
    },
    { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'false' },
    {
      fetcher: async () => {
        throw new Error('Must not fetch or call AI when disabled');
      },
    },
  );
  assert.equal(heuristic.analisis_modo, 'heuristico');
  assert.equal(heuristic.genero, 'opinion');
  assert.equal(heuristic.estado_lectura, 'incompleta');
  assert.ok(heuristic.puntos_critica.length >= 1);
});

test('runEditorialPreanalysis fails over to backup Gemini model when primary returns HTTP 503', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-preanalyze-key';
  const requestedUrls: string[] = [];
  const recordedModels: Array<string | undefined> = [];
  try {
    const res = await runEditorialPreanalysis(
      {
        url: 'https://medio.example.org/entrevista-respaldo',
        title: 'Flavia Liberona: "El acuerdo deja dudas"',
        publisher: 'Medio Demo',
      },
      { VERCEL_ENV: 'production', EDITORIAL_GENERATION_ENABLED: 'true' },
      {
        sleeper: async () => undefined,
        recordAttempt: (model) => { recordedModels.push(model); },
        fetcher: async (input) => {
          const url = String(input);
          if (!url.includes('generativelanguage.googleapis.com')) {
            return new Response(sampleInterviewHtml(), {
              status: 200,
              headers: { 'content-type': 'text/html; charset=utf-8' },
            });
          }
          requestedUrls.push(url);
          if (requestedUrls.length === 1) return new Response('model overloaded', { status: 503 });
          return Response.json({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        estado_lectura: 'completa',
                        genero: 'entrevista',
                        confianza: 0.91,
                        evidencia_clasificacion: 'Clasificada por entrevista.',
                        actores_clave: ['Flavia Liberona'],
                        puntos_critica: [
                          {
                            dimension: 'Repregunta',
                            punto: 'Verificar repregunta sobre acusaciones.',
                            por_que_importa: 'En entrevista no se exige otra voz.',
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          });
        },
      },
    );
    assert.equal(res.analisis_modo, 'ia_y_lectura');
    assert.equal(res.genero, 'entrevista');
    assert.match(requestedUrls[0]!, /gemini-2\.5-flash/);
    assert.match(requestedUrls[1]!, /gemini-3\.5-flash-lite/);
    assert.deepEqual(recordedModels, ['gemini-2.5-flash', 'gemini-3.5-flash-lite']);
  } finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
  }
});

test('handleEditorialPreanalysisRequest walks 5+ keys one by one using gemini-2.5-flash', async () => {
  const keysList = [
    'GEMINI_GENERADORA_API_KEY',
    'GEMINI_BACKUP_API_KEY_1',
    'GEMINI_BACKUP_API_KEY_2',
    'GEMINI_BACKUP_API_KEY_3',
    'GEMINI_BACKUP_API_KEY_4',
    'GEMINI_BACKUP_API_KEY_5',
  ] as const;
  const prev: Record<string, string | undefined> = {};
  for (const k of keysList) prev[k] = process.env[k];
  process.env.GEMINI_GENERADORA_API_KEY = 'pre-key-0';
  process.env.GEMINI_BACKUP_API_KEY_1 = 'pre-key-1';
  process.env.GEMINI_BACKUP_API_KEY_2 = 'pre-key-2';
  process.env.GEMINI_BACKUP_API_KEY_3 = 'pre-key-3';
  process.env.GEMINI_BACKUP_API_KEY_4 = 'pre-key-4';
  process.env.GEMINI_BACKUP_API_KEY_5 = 'pre-key-5';
  const keysTried: string[] = [];
  const modelsTried: string[] = [];
  try {
    const fakeFetch = async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (!url.includes('generativelanguage.googleapis.com')) {
        return new Response(sampleInterviewHtml(), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
      const key = new Headers(init?.headers).get('x-goog-api-key') ?? '';
      keysTried.push(key);
      const m = /models\/([^:]+):generateContent/.exec(url)?.[1] ?? '';
      modelsTried.push(m);
      if (keysTried.length < 3) return new Response('overloaded', { status: 503 });
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    estado_lectura: 'completa',
                    genero: 'entrevista',
                    confianza: 0.92,
                    evidencia_clasificacion: 'Clasificada con clave de respaldo.',
                    actores_clave: ['Flavia Liberona'],
                    puntos_critica: [
                      { dimension: 'Encuadre', punto: 'Evaluar titular de entrevista.', por_que_importa: 'Separar cita de hecho.' },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      });
    };

    const makeReq = (keySlot: number) => new Request('https://preview.example.test/api/admin/editorial/preanalyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://medio.example.org/entrevista-pool', title: 'Entrevista pool', publisher: 'Medio Demo', keySlot }),
    });

    const env = { VERCEL_ENV: 'production', EDITORIAL_GENERATION_ENABLED: 'true' };
    const r0 = await handleEditorialPreanalysisRequest(makeReq(0), 'admin@example.test', env, { fetcher: fakeFetch, sleeper: async () => undefined });
    assert.equal(r0.status, 503);
    const b0 = await r0.json() as { retryNextKey: boolean; nextKeySlot: number; totalKeySlots: number };
    assert.equal(b0.retryNextKey, true);
    assert.equal(b0.nextKeySlot, 1);
    assert.equal(b0.totalKeySlots, 6);

    const r1 = await handleEditorialPreanalysisRequest(makeReq(1), 'admin@example.test', env, { fetcher: fakeFetch, sleeper: async () => undefined });
    assert.equal(r1.status, 503);
    const b1 = await r1.json() as { retryNextKey: boolean; nextKeySlot: number };
    assert.equal(b1.retryNextKey, true);
    assert.equal(b1.nextKeySlot, 2);

    const r2 = await handleEditorialPreanalysisRequest(makeReq(2), 'admin@example.test', env, { fetcher: fakeFetch, sleeper: async () => undefined });
    assert.equal(r2.status, 200);
    const b2 = await r2.json() as { ok: boolean; keySlotUsed: number; totalKeySlots: number };
    assert.equal(b2.ok, true);
    assert.equal(b2.keySlotUsed, 2);
    assert.equal(b2.totalKeySlots, 6);
    assert.deepEqual(keysTried, ['pre-key-0', 'pre-key-1', 'pre-key-2']);
    assert.deepEqual(modelsTried, ['gemini-2.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash']);
  } finally {
    for (const k of keysList) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
});
