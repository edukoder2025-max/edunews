import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const migration = await readFile(join(root, '../supabase/migrations/0001_init.sql'), 'utf8');

const tables = [
  'medios', 'titulares', 'puntajes', 'cambios_titular', 'grupos', 'grupo_titulares',
  'informes', 'correcciones', 'revisiones', 'push_subscriptions', 'config', 'api_usage',
];

test('migration is additive and enables RLS on all twelve new tables', () => {
  for (const table of tables) {
    assert.match(migration, new RegExp(`create table public\\.${table}\\s*\\(`, 'i'), `${table} table missing`);
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`, 'i'), `${table} RLS missing`);
  }
  assert.doesNotMatch(migration, /(?:alter|drop|truncate)\s+(?:table\s+)?public\.(?:news_articles|articles)\b/i);
  assert.doesNotMatch(migration, /app_private\./i);
});

test('public reads are published-only and browser roles receive no write grant', () => {
  assert.match(migration, /titulares_published_read[\s\S]*?estado = 'published'/i);
  assert.match(migration, /informes_published_read[\s\S]*?estado = 'published'/i);
  assert.match(migration, /revoke all on public\.medios[\s\S]*?from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert, update, delete on public\.medios[\s\S]*?to service_role/i);
  assert.match(migration, /grant execute on function public\.registrar_titular_rss[\s\S]*?to service_role/i);
  assert.match(migration, /admin_email/);
  assert.match(migration, /'ingesta_habilitada', 'false'::jsonb/);
});

test('review RPC is atomic, admin-checked, pending-only, and service-role-only', async () => {
  const review = await readFile(join(root, '../supabase/migrations/0002_editorial_review_rpc.sql'), 'utf8');
  assert.match(review, /create or replace function public\.decide_editorial_item/i);
  assert.match(review, /for update/i);
  assert.match(review, /current_state is distinct from 'pending'/i);
  assert.match(review, /lower\(trim\(p_admin_email\)\) <> configured_admin/i);
  assert.match(review, /insert into public\.revisiones/i);
  assert.match(review, /revoke all on function public\.decide_editorial_item[\s\S]*?from public, anon, authenticated/i);
  assert.match(review, /grant execute on function public\.decide_editorial_item[\s\S]*?to service_role/i);
  assert.doesNotMatch(review, /published|registrar_titular_rss|ingesta_habilitada/i);
});

test('editorial notes migration enables RLS, enforces constraints, and guards published state', async () => {
  const notesMigration = await readFile(join(root, '../supabase/migrations/0003_editorial_notes_and_structure.sql'), 'utf8');
  for (const table of ['notas_editor', 'fuentes_informe', 'citas_informe', 'cifras_informe']) {
    assert.match(notesMigration, new RegExp(`create table if not exists public\\.${table}`, 'i'), `${table} table missing`);
    assert.match(notesMigration, new RegExp(`alter table public\\.${table} enable row level security`, 'i'), `${table} RLS missing`);
  }
  assert.match(notesMigration, /constraint observaciones_3_a_8/i);
  assert.match(notesMigration, /constraint cita_max_15_palabras/i);
  assert.match(notesMigration, /exigir_requisitos_de_publicacion/i);
  assert.match(notesMigration, /new\.estado\s*=\s*'published'/i);
  assert.match(notesMigration, /clase\s*=\s*'fuente_primaria'/i);
  assert.match(notesMigration, /revisada_por is not null/i);
  assert.match(notesMigration, /aprobado_por/i);
  assert.match(notesMigration, /aprobado_en/i);
});

test('genre migration adds genero, Regla 0 metadata, and format-aware trigger guard', async () => {
  const genreMigration = await readFile(join(root, '../supabase/migrations/0004_genre_classification_and_nota_breve_guard.sql'), 'utf8');
  assert.match(genreMigration, /add column if not exists genero/i);
  assert.match(genreMigration, /lectura_completa/i);
  assert.match(genreMigration, /titular_analizado/i);
  assert.match(genreMigration, /actores_clave/i);
  assert.match(genreMigration, /v_formato\s*:=\s*coalesce\(new\.formato,\s*'informe'\)/i);
  assert.match(genreMigration, /clase in \('fuente_primaria', 'cobertura_analizada'\)/i);
});

test('migration 0005 removes nota_breve primary-source exception, creates criticas_informe, unpublishes Eastwood Perfil row, and enforces rules 3a-3g', async () => {
  const strictMigration = await readFile(join(root, '../supabase/migrations/0005_strict_publish_guards_and_criticas.sql'), 'utf8');
  assert.match(strictMigration, /check \(estado in \('draft', 'pending', 'approved', 'rejected', 'published', 'despublicado'\)\)/i);
  assert.match(strictMigration, /create table if not exists public\.criticas_informe/i);
  assert.match(strictMigration, /alter table public\.criticas_informe enable row level security/i);
  assert.match(strictMigration, /que_afirma_nota/i);
  assert.match(strictMigration, /cita_texto/i);
  assert.match(strictMigration, /cita_url/i);
  assert.match(strictMigration, /dato_correcto/i);
  assert.match(strictMigration, /fuente_donde_se_comprueba/i);
  assert.match(strictMigration, /revision-2f14b6f9-a3c7-4f57-b4b1-637622c2d11f/i);
  assert.match(strictMigration, /Sin fuente primaria; crítica central incorrecta; género mal clasificado; posible error sobre una persona/i);
  assert.match(strictMigration, /es_nombre_revisor_humano/i);
  assert.match(strictMigration, /entretenimiento_celebridades/i);
  assert.match(strictMigration, /> 0\.40/);
  assert.doesNotMatch(strictMigration, /clase in \('fuente_primaria', 'cobertura_analizada'\)/i);
});

test('migration 0007 adds Master Instructions states, fuente_declarativa, and editorial_operaciones with RLS', async () => {
  const m7 = await readFile(join(root, '../supabase/migrations/0007_master_instructions_alignment.sql'), 'utf8');
  for (const state of ['candidata', 'aprobada_por_humano', 'borrador', 'fuente_no_localizada']) {
    assert.match(m7, new RegExp(`'${state}'`, 'i'));
  }
  assert.match(m7, /'fuente_declarativa'/i);
  assert.match(m7, /create table if not exists public\.editorial_operaciones/i);
  assert.match(m7, /alter table public\.editorial_operaciones enable row level security/i);
  assert.match(m7, /puntaje_radar/i);
  assert.match(m7, /derecho_a_replica/i);
  assert.match(m7, /meta_descripcion/i);
  assert.doesNotMatch(m7, /drop table\s+public\.(informes|pipeline_ejecuciones)/i);
});
