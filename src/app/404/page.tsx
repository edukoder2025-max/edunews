import Link from 'next/link';
export default function NotFoundPage() {
  return <div className="not-found"><p className="eyebrow">404 · PÁGINA NO ENCONTRADA</p><h1>Por acá no era.</h1><p>El enlace no existe o el informe solicitado ya no está disponible en esta ruta.</p><Link className="button button-dark" href="/">Volver a la portada <span aria-hidden="true">→</span></Link></div>;
}
