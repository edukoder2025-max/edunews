import Link from 'next/link';
import { createPublicSupabaseClient } from '../lib/supabase-server';

type PublishedGroupRow = { id: string; slug: string; titulo: string; analisis: string; publicado_en: string | null };

export default async function ComparativasPage() {
  let groups: PublishedGroupRow[] = [];
  let available = true;
  try {
    const { data, error } = await createPublicSupabaseClient()
      .from('grupos').select('id, slug, titulo, analisis, publicado_en')
      .eq('estado', 'published').order('publicado_en', { ascending: false }).limit(50);
    if (error) available = false;
    else groups = (data ?? []) as unknown as PublishedGroupRow[];
  } catch {
    available = false;
  }

  return <main id="contenido">
    <section className="hero">
      <p className="eyebrow">Comparativas</p>
      <h1>Cómo difieren las coberturas</h1>
      <p className="lead">Relaciones documentadas entre tratamientos editoriales, con fuentes identificables y límites explícitos. La similitud de titulares por sí sola no confirma que se trate del mismo hecho.</p>
      <p className="method-note">Los grupos se proponen mediante similitud léxica determinista y permanecen como borradores hasta revisión editorial. Esta página solo muestra grupos publicados.</p>
    </section>
    {!available ? <section className="empty-state"><h2>Comparativas no disponibles</h2><p>El servicio de lectura pública no está configurado o respondió con un error. No se muestran datos sin verificar.</p></section> : groups.length === 0 ? <section className="empty-state"><h2>Aún no hay comparativas publicadas</h2><p>Las coincidencias automáticas no se presentan como análisis hasta completar la revisión editorial.</p></section> : <section className="headline-grid" aria-label="Comparativas publicadas">
      {groups.map((group) => <article className="headline-card" key={group.id}>
        <p className="eyebrow">Análisis comparativo</p>
        <h2><Link href={`/comparativas/${encodeURIComponent(group.slug)}`}>{group.titulo}</Link></h2>
        <p>{group.analisis}</p>
        {group.publicado_en && <time className="muted" dateTime={group.publicado_en}>{new Date(group.publicado_en).toLocaleDateString('es-AR')}</time>}
      </article>)}
    </section>}
  </main>;
}
