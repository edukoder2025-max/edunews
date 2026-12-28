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
          <span>ARGENTINA · LECTURA CRÍTICA DE NOTICIAS</span>
          <span>DOCUMENTOS OFICIALES · IA DECLARADA · FUENTES A LA VISTA</span>
          <span>EDICIÓN DIGITAL</span>
        </div>
      </div>

      <div className="header-inner">
        <div className="masthead-aside masthead-aside-left" aria-hidden="true">
          <span className="masthead-aside-label">Cómo se hace</span>
          <span className="masthead-aside-copy">Hecho por un lector · IA declarada · Fuentes a la vista</span>
        </div>

        <Link className="brand" href="/" aria-label="El Irónico, inicio">
          <span className="brand-name">EL IRÓNICO</span>
          <span className="brand-sub">Un lector contrasta las noticias con los documentos</span>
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
            Hecho por una persona con ayuda de inteligencia artificial.{' '}
            <Link href="/metodologia">Cómo lo hago</Link>.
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
        <small>El Irónico · Lectura crítica de las noticias, con las fuentes a la vista.</small>
        <small>Sin republicación de artículos ajenos ni venta de datos personales.</small>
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
