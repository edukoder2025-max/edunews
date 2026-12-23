import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

type EnvName = 'SUPABASE_URL' | 'SUPABASE_ANON_KEY' | 'SUPABASE_SERVICE_ROLE_KEY';

function requiredServerEnv(name: EnvName): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required server environment variable: ${name}`);
  return value;
}

function supabaseUrl(): string {
  const url = new URL(requiredServerEnv('SUPABASE_URL'));
  if (url.protocol !== 'https:') {
    throw new Error('SUPABASE_URL must use HTTPS');
  }
  return url.origin;
}

const authOptions = {
  auth: {
    autoRefreshToken: false,
    detectSessionInUrl: false,
    persistSession: false,
  },
};

/** Server-only client for public, RLS-filtered SELECT queries. */
export function createPublicSupabaseClient(): SupabaseClient {
  return createClient(supabaseUrl(), requiredServerEnv('SUPABASE_ANON_KEY'), authOptions);
}

/** Server-only privileged client. Never import this module from a client component. */
export function createAdminSupabaseClient(): SupabaseClient {
  return createClient(
    supabaseUrl(),
    requiredServerEnv('SUPABASE_SERVICE_ROLE_KEY'),
    authOptions,
  );
}
