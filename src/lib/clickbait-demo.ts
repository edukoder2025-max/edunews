/** Synthetic UI fixtures only: no live RSS, database, or real-world headline data. */
export type DemoMedium = { slug: string; name: string; country: string; url: string };
export type DemoHeadline = {
  id: string; title: string; sourceUrl: string; publishedAt: string; mediumSlug: string;
  score: number; criteria: Record<string, number>;
};
export const DEMO_MEDIA: DemoMedium[] = [
  { slug: 'diario-prueba', name: 'Diario de prueba', country: 'AR', url: 'https://example.test/diario-prueba' },
  { slug: 'noticias-demo', name: 'Noticias demo', country: 'AR', url: 'https://example.test/noticias-demo' },
  { slug: 'boletin-sintetico', name: 'Boletín sintético', country: 'AR', url: 'https://example.test/boletin-sintetico' },
];
export const DEMO_HEADLINES: DemoHeadline[] = [
  { id: 'demo-1', title: 'Una decisión inesperada sorprende a la ciudad', sourceUrl: 'https://example.test/diario-prueba/h1', publishedAt: '2026-12-05T23:30:00-03:00', mediumSlug: 'diario-prueba', score: 86, criteria: { sensacionalismo: 82, curiosidad_forzada: 91, omision_contextual: 88, carga_emocional: 79, exageracion_promesa: 90 } },
  { id: 'demo-2', title: 'Lo que se sabe hasta ahora sobre el cambio anunciado', sourceUrl: 'https://example.test/noticias-demo/h2', publishedAt: '2026-12-05T22:15:00-03:00', mediumSlug: 'noticias-demo', score: 38, criteria: { sensacionalismo: 24, curiosidad_forzada: 48, omision_contextual: 41, carga_emocional: 35, exageracion_promesa: 42 } },
  { id: 'demo-3', title: 'El plan tendrá nuevas etapas durante el próximo mes', sourceUrl: 'https://example.test/boletin-sintetico/h3', publishedAt: '2026-12-05T18:45:00-03:00', mediumSlug: 'boletin-sintetico', score: 18, criteria: { sensacionalismo: 10, curiosidad_forzada: 14, omision_contextual: 25, carga_emocional: 16, exageracion_promesa: 25 } },
  { id: 'demo-4', title: 'La medida que podría cambiarlo todo: las claves del anuncio', sourceUrl: 'https://example.test/diario-prueba/h4', publishedAt: '2026-12-05T16:00:00-03:00', mediumSlug: 'diario-prueba', score: 72, criteria: { sensacionalismo: 70, curiosidad_forzada: 76, omision_contextual: 74, carga_emocional: 69, exageracion_promesa: 71 } },
  { id: 'demo-5', title: 'La comisión publicó el calendario de reuniones', sourceUrl: 'https://example.test/noticias-demo/h5', publishedAt: '2026-12-04T14:20:00-03:00', mediumSlug: 'noticias-demo', score: 12, criteria: { sensacionalismo: 8, curiosidad_forzada: 8, omision_contextual: 18, carga_emocional: 10, exageracion_promesa: 16 } },
];
