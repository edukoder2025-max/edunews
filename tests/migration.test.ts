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
