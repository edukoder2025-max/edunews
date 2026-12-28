import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { createSitemapEntries } from '../src/lib/sitemap';
import { getPublicContactEmail, isProductionIndexingEnabled } from '../src/lib/seo-config';
import robots from '../src/app/robots';

const root = process.cwd();
const read = (path: string) => readFile(join(root, path), 'utf8');

test('homepage has nine editorial sections, dynamic published reports support, and an active newsletter form', async () => {
  const home = await read('src/app/page.tsx');
  assert.equal((home.match(/<section\b/g) || []).length, 9);
  for (const label of ['Hero', 'Editorial principle', 'Report', 'Latest compare', 'Qué es / Qué no es', 'Five critical questions', 'Transparency pillars', 'Newsletter', 'How I work']) {
    assert.ok(home.includes(label), `missing home block: ${label}`);
  }
  assert.match(home, /listPublishedInformes/);
  assert.match(home, /Aún no hay informes publicados/);
  assert.match(home, /NewsletterSubscribeForm/);
});

test('legacy prototype metric routes redirect instead of exposing synthetic rankings as reporting', async () => {
  for (const path of [
    'src/app/ranking/page.tsx', 'src/app/comparador/page.tsx', 'src/app/cambios/page.tsx',
    'src/app/comparativas/page.tsx', 'src/app/comparativas/[slug]/page.tsx', 'src/app/medio/[slug]/page.tsx',
  ]) {
    assert.match(await read(path), /redirect\('\/'\)/, `${path} should redirect to the new editorial home`);
  }
});

test('all requested public routes and report listing have implementations', async () => {
  const paths = [
    'src/app/page.tsx', 'src/app/apoyar/page.tsx', 'src/app/informes/page.tsx', 'src/app/informes/[fecha]/page.tsx',
    'src/app/metodologia/page.tsx', 'src/app/sobre/page.tsx', 'src/app/correcciones/page.tsx',
    'src/app/newsletter/page.tsx', 'src/app/privacidad/page.tsx', 'src/app/terminos/page.tsx',
    'src/app/contacto/page.tsx', 'src/app/404/page.tsx', 'src/app/not-found.tsx',
  ];
  await Promise.all(paths.map((path) => read(path)));
});

test('sitemap only admits clean core routes, large date reports, and valid published informe slugs', () => {
  const result = createSitemapEntries(
    [{ path: '/', title: 'Inicio' }, { path: '/admin', title: 'Admin' }, { path: '/login', title: 'Login' }, { path: '/404', title: '404' }, { path: '/informes', title: 'Informes' }],
    [
      { date: '2026-12-01', headlines: Array(20).fill('title') },
      { date: '2026-12-02', headlines: Array(19).fill('title') },
      { date: '2026-02-31', headlines: Array(30).fill('title') },
      { date: '../admin', headlines: Array(30).fill('title') },
    ],
    [
      { slug: 'revision-real-1', publishedAt: '2026-12-20T03:00:00.000Z' },
      { slug: '../admin', publishedAt: '2026-12-20T03:00:00.000Z' },
    ],
  );
  assert.deepEqual(result.map((entry) => entry.url), [
    'https://elironico.com/',
    'https://elironico.com/informes',
    'https://elironico.com/informes/2026-12-01',
    'https://elironico.com/informes/revision-real-1',
  ]);
});

test('SEO includes dynamic OG image routes, Article/BreadcrumbList JSON-LD, Preview noindex, and Production crawler controls', async () => {
  const layout = await read('src/app/layout.tsx');
  const article = await read('src/components/StructuredData.tsx');
  const report = await read('src/app/informes/[fecha]/page.tsx');
  const sitemap = await read('src/app/sitemap.ts');
  const robotsSource = await read('src/app/robots.ts');
  await read('src/app/opengraph-image.tsx');
  await read('src/app/informes/[fecha]/opengraph-image.tsx');
  assert.match(layout, /isProductionIndexingEnabled/);
  assert.match(layout, /index: false/);
  assert.match(layout, /opengraph-image/);
  assert.match(article, /BreadcrumbList/);
  assert.match(article, /'@type': 'Article'/);
  assert.match(report, /opengraph-image/);
  assert.match(sitemap, /force-dynamic/);
  assert.match(sitemap, /listPublishedInformes/);
  assert.match(robotsSource, /isProductionIndexingEnabled/);

  assert.equal(isProductionIndexingEnabled({ VERCEL_ENV: 'preview' }), false);
  assert.equal(isProductionIndexingEnabled({ VERCEL_ENV: 'production' }), true);

  const prevEnv = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = 'preview';
    assert.deepEqual(robots(), { rules: [{ userAgent: '*', disallow: '/' }] });

    process.env.VERCEL_ENV = 'production';
    const prodRobots = robots();
    assert.deepEqual(prodRobots.rules, [{ userAgent: '*', allow: '/', disallow: ['/admin', '/login', '/api'] }]);
    assert.match(String(prodRobots.sitemap), /sitemap\.xml$/);
  } finally {
    if (prevEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevEnv;
  }

  // Public contact email helper must never fall back to ADMIN_EMAIL.
  assert.equal(getPublicContactEmail({ ADMIN_EMAIL: 'private@example.com' }), null);
  assert.equal(getPublicContactEmail({ PUBLIC_CONTACT_EMAIL: 'contacto@elironico.com' }), 'contacto@elironico.com');
});

test('public site navigation and pages keep admin and login routes completely hidden', async () => {
  const publicFiles = [
    'src/components/SiteChrome.tsx',
    'src/app/page.tsx',
    'src/app/apoyar/page.tsx',
    'src/app/informes/page.tsx',
    'src/app/metodologia/page.tsx',
    'src/app/sobre/page.tsx',
    'src/app/correcciones/page.tsx',
    'src/app/contacto/page.tsx',
    'src/app/privacidad/page.tsx',
    'src/app/terminos/page.tsx',
    'src/app/newsletter/page.tsx',
    'src/middleware.ts',
  ];
  for (const file of publicFiles) {
    const content = await read(file);
    if (file !== 'src/middleware.ts') {
      assert.doesNotMatch(content, /\/admin\b|\/login\b|Iniciar sesión/i, `${file} must not expose admin/login links`);
    } else {
      assert.doesNotMatch(content, /href=|Iniciar sesión/i, 'middleware 401 page must not render any login link');
    }
  }
});

test('advertising is hard-disabled with a reserved slot and honest contrast notice', async () => {
  const ads = await read('src/lib/ads.ts');
  const css = await read('src/app/globals.css');
  const home = await read('src/app/page.tsx');
  assert.match(ads, /ADS_ENABLED = false/);
  assert.match(home, /Espacio publicitario reservado/);
  assert.match(css, /\.ad-slot\s*\{[^}]*height:\s*90px/s);
  assert.match(home, /no copio ni republico/i);
});

test('admin PWA manifest points to existing PNG icons with matching dimensions', async () => {
  const manifest = JSON.parse(await read('public/admin/manifest.webmanifest'));
  assert.equal(manifest.start_url, '/admin/');
  assert.equal(manifest.scope, '/admin/');
  assert.equal(manifest.icons.length, 2);
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('/admin/'), `${icon.src} must remain under the admin resource path`);
    assert.equal(icon.type, 'image/png');
    const match = /^(\d+)x\1$/.exec(icon.sizes);
    assert.ok(match, `unsupported icon dimensions: ${icon.sizes}`);
    const image = await readFile(join(root, 'public', icon.src.slice(1)));
    assert.deepEqual(image.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    assert.equal(image.readUInt32BE(16), Number(match[1]));
    assert.equal(image.readUInt32BE(20), Number(match[1]));
  }
});


test('admin primary navigation marks the current section for assistive technology', async () => {
  const workspace = await read('src/components/admin-workspace.tsx');
  assert.match(workspace, /href=\"\/admin\" aria-current=\{view === 'dashboard' \? 'page' : undefined\}/);
  assert.match(workspace, /href=\"\/admin\/settings\" aria-current=\{view === 'settings' \? 'page' : undefined\}/);
});


test('admin review announces while a demo decision is being recorded', async () => {
  const workspace = await read('src/components/admin-workspace.tsx');
  assert.match(workspace, /setBusy\(true\);\s*setError\(''\);\s*setMessage\('Registrando decisión…'\);/);
});


test('ingestion, crons and background jobs remain disabled behind JOBS_ENABLED=false', async () => {
  const route = await read('src/app/api/jobs/ingesta/route.ts');
  const newsletterJob = await read('src/app/api/jobs/newsletter/route.ts');
  const vercel = JSON.parse(await read('vercel.json')) as { crons?: Array<{ path: string; schedule: string }> };
  assert.match(route, /INGESTION_ENABLED !== 'true'/);
  assert.match(route, /isJobsEnabled/);
  assert.match(route, /ingestion_disabled/);
  assert.match(newsletterJob, /isJobsEnabled/);
  assert.ok(Array.isArray(vercel.crons));
  assert.deepEqual(vercel.crons, []);
});
