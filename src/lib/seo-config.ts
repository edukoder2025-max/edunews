/** Production indexing stays off in Preview/development and enables only when VERCEL_ENV === 'production'. */
export function isProductionIndexingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === 'production';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const DEFAULT_EDITORIAL_OWNER_NAME = 'Israel Sarmiento';
export const DEFAULT_PUBLIC_CONTACT_EMAIL = 'edukoder2025@gmail.com';

export const SITE_TITLE_DEFAULT = 'El Irónico — Lectura crítica de las noticias, con las fuentes a la vista';
export const SITE_META_DESCRIPTION = 'Un lector compara lo que dicen las noticias con los documentos oficiales. Con ayuda de inteligencia artificial declarada y todas las fuentes enlazadas.';

export interface InternalEditorialNotice {
  id: string;
  area: string;
  label: string;
  detail: string;
}

/** Notas internas para /admin y docs/; nunca se renderizan en el sitio público. */
export const INTERNAL_EDITORIAL_NOTICES: readonly InternalEditorialNotice[] = [
  {
    id: 'sobre-por-que-existe',
    area: '/sobre · Por qué existe',
    label: '[COMPLETAR POR EL EDITOR]',
    detail: 'Oculto en la página pública hasta que configures PUBLIC_ABOUT_WHY_TEXT.',
  },
  {
    id: 'legal-privacidad-terminos',
    area: '/privacidad y /terminos',
    label: 'Pendiente de revisión legal por el dueño',
    detail: 'El contenido está publicado sin aviso público de borrador; revisalo antes de habilitar publicidad o cambios legales.',
  },
];

/** Resolves the configured public editorial owner name without reading private auth variables. */
export function resolveEditorialOwnerName(env: Record<string, string | undefined> = process.env): string {
  const raw = env.PUBLIC_EDITORIAL_OWNER_NAME?.trim() || env.EDITORIAL_OWNER_NAME?.trim();
  return raw && raw.length <= 120 ? raw : DEFAULT_EDITORIAL_OWNER_NAME;
}

/** Optional paragraph for /sobre ("Por qué existe"). Returns null when unset so it stays hidden publicly. */
export function resolvePublicAboutWhyText(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.PUBLIC_ABOUT_WHY_TEXT?.trim();
  return raw ? raw : null;
}

/** Reads an explicitly configured public contact inbox; never reads ADMIN_EMAIL. */
export function getPublicContactEmail(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.PUBLIC_CONTACT_EMAIL?.trim();
  if (!raw || raw.length > 254 || !EMAIL_PATTERN.test(raw)) return null;
  return raw;
}

/** Resolves the public contact inbox falling back to the configured owner email when needed. */
export function resolveEditorialContactEmail(env: Record<string, string | undefined> = process.env): string {
  return getPublicContactEmail(env) ?? DEFAULT_PUBLIC_CONTACT_EMAIL;
}
