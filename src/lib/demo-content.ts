/** Static, explicitly synthetic content for visual review only. No reporting or source copy. */
export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://elironico.com').replace(/\/$/, '');

export const corePages = [
  { path: '/', title: 'Inicio' },
  { path: '/apoyar', title: 'Apoyar' },
  { path: '/metodologia', title: 'Metodología' },
  { path: '/sobre', title: 'Sobre el proyecto' },
  { path: '/correcciones', title: 'Correcciones' },
  { path: '/newsletter', title: 'Newsletter' },
  { path: '/privacidad', title: 'Privacidad' },
  { path: '/terminos', title: 'Términos' },
  { path: '/contacto', title: 'Contacto' },
] as const;

// Reports remain out of the public sitemap until an approved page has 20+ headlines.
// This Phase 6 build deliberately contains no real report records.
export const approvedReports: ReadonlyArray<{ date: string; headlines: string[] }> = [];
export const MIN_HEADLINES_FOR_SITEMAP = 20;

export const demoBadge = 'MAQUETA · CONTENIDO SINTÉTICO';
