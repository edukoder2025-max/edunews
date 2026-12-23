/** Production indexing stays off in Preview/development and enables only when VERCEL_ENV === 'production'. */
export function isProductionIndexingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === 'production';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Reads an explicitly configured public contact inbox; never reads ADMIN_EMAIL. */
export function getPublicContactEmail(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.PUBLIC_CONTACT_EMAIL?.trim();
  if (!raw || raw.length > 254 || !EMAIL_PATTERN.test(raw)) return null;
  return raw;
}
