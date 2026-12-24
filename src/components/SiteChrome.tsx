import Link from 'next/link';
import type { ReactNode } from 'react';

const nav = [
  ['Portada', '/'],
  ['Informes', '/informes'],
  ['Apoyar', '/apoyar'],
  ['Metodología', '/metodologia'],
  ['Sobre', '/sobre'],
  ['Correcciones', '/correcciones'],
] as const;

export function Header() {
  return (
    <header className="site-header">
      <div className="masthead-topstrip">
        <div className="masthead-topstrip-inner">
          <span>REPÚBLICA ARGENTINA · OBSERVATORIO DE MEDIOS</span>
          <span>HECHOS · DOCUMENTOS PRIMARIOS · TRAZABILIDAD</span>
          <span>EDICIÓN DIGITAL</span>
        </div>
      </div>

      <div className="header-inner">
        <div className="masthead-aside masthead-aside-left" aria-hidden="true">
          <span className="masthead-aside-label">Criterio editorial</span>
          <span className="masthead-aside-copy">Sin copia de terceros · Fuente primaria verificada</span>
        </div>

        <Link className="brand" href="/" aria-label="El Irónico, inicio">
          <span className="brand-name">EL IRÓNICO</span>
          <span className="brand-sub">CRÍTICA PERIODÍSTICA Y CONTRAPESO DOCUMENTAL</span>
        </Link>

        <div className="masthead-aside masthead-aside-right">
          <Link className="header-cta" href="/newsletter">
            Newsletter <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </div>

      <div className="masthead-nav-bar">
        <nav aria-label="Navegación principal">
          {nav.map(([label, href]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <div className="footer-brand-head">
            <span className="brand-mark">EI</span>
            <span className="brand-name">EL IRÓNICO</span>
          </div>
          <p>
            Mirar cómo se cuenta.
            <br />
            Preguntar qué queda afuera.
          </p>
          <span className="footer-note">
            Publicación independiente de crítica periodística y trazabilidad documental de encuadres mediáticos.
          </span>
        </div>
        <div className="footer-col">
          <h3>Secciones</h3>
          <div className="footer-links">
            <Link href="/">Portada</Link>
            <Link href="/informes">Informes</Link>
            <Link href="/apoyar">Apoyar el proyecto</Link>
            <Link href="/metodologia">Metodología</Link>
            <Link href="/sobre">Sobre el proyecto</Link>
            <Link href="/newsletter">Newsletter</Link>
          </div>
        </div>
        <div className="footer-col">
          <h3>Transparencia</h3>
          <div className="footer-links">
            <Link href="/correcciones">Correcciones</Link>
            <Link href="/privacidad">Privacidad</Link>
            <Link href="/terminos">Términos de uso</Link>
            <Link href="/contacto">Contacto</Link>
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <small>El Irónico · Crítica periodística y trazabilidad de fuentes.</small>
        <small>Sin republicación automática ni venta de datos personales.</small>
      </div>
    </footer>
  );
}

export function SiteFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main>{children}</main>
      <Footer />
    </>
  );
}

export function PageIntro({ eyebrow, title, lead }: { eyebrow: string; title: string; lead: string }) {
  return (
    <div className="page-intro">
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      <p className="page-lead">{lead}</p>
    </div>
  );
}
