export function EstadoVacio({ title = 'Todavía no hay datos', message = 'Cuando existan análisis disponibles, aparecerán aquí.' }: { title?: string; message?: string }) {
  return <section className="empty-state" role="status"><span aria-hidden="true" className="empty-icon">◌</span><h2>{title}</h2><p>{message}</p></section>;
}
