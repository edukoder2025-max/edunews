import type { DemoMedium } from '../lib/clickbait-demo';
export function GraficoTendencia({ data, title = 'Comparación sintética de puntajes' }: { data: Array<{ label: string; value: number }>; title?: string }) {
  const max = 100;
  return <section className="chart-panel" aria-labelledby="chart-title">
    <h2 id="chart-title">{title}</h2><p className="muted">Escala 0–100. Datos demostrativos, no mediciones reales.</p>
    <div className="chart" role="img" aria-label={`${title}. Las barras comparan los puntajes sintéticos que se presentan en la tabla accesible.`}>
      {data.length ? data.map((item, index) => <div className="chart-column" key={`${item.label}-${index}`}>
        <span className="chart-number">{item.value}</span><div className="chart-track"><div className="chart-bar" style={{ height: `${Math.max(0, Math.min(100, item.value))}%` }} /></div><span className="chart-label">{item.label}</span>
      </div>) : <p>No hay puntos para el período elegido.</p>}
    </div>
    <table className="sr-only"><caption>Datos de la gráfica: {title}</caption><thead><tr><th scope="col">Serie</th><th scope="col">Puntaje</th></tr></thead>
      <tbody>{data.map((item, index) => <tr key={`${item.label}-table-${index}`}><th scope="row">{item.label}</th><td>{item.value} de 100</td></tr>)}</tbody>
    </table>
  </section>;
}

export function GraficoComparacionMedios({ media, averages }: { media: DemoMedium[]; averages: Record<string, number> }) {
  return <GraficoTendencia title="Comparación de medios — puntaje promedio" data={media.map((medium) => ({ label: medium.name, value: averages[medium.slug] ?? 0 }))} />;
}
