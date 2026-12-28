'use client';

import Link from 'next/link';
import Script from 'next/script';
import { buildSwgInitSnippet } from '@/lib/google-donations';

interface GoogleContributionProps {
  publicationId: string | null;
  label?: string;
  compact?: boolean;
}

export function GoogleContribution({
  publicationId,
  label = 'Contribuir con Google',
  compact = false,
}: GoogleContributionProps) {
  if (!publicationId) {
    return (
      <div className={compact ? 'support-pending-compact' : 'notice-card'} role="status">
        {compact
          ? 'La pasarela de contribuciones con Google aún no está activada en este entorno.'
          : <><b>Contribuciones en preparación.</b> La pasarela de Google Reader Revenue Manager aún no está activada en este entorno.</>}
      </div>
    );
  }

  return (
    <div className={compact ? 'google-rrm-wrap compact' : 'google-rrm-wrap'}>
      <Script
        src="https://news.google.com/swg/js/v1/swg-basic.js"
        strategy="afterInteractive"
      />
      <Script id="elironico-swg-init" strategy="afterInteractive">
        {buildSwgInitSnippet(publicationId)}
      </Script>
      <button
        {...({ 'swg-standard-button': 'contribution' } as Record<string, string>)}
        type="button"
        className="google-rrm-btn"
        aria-label={label}
      >
        <span className="rrm-btn-fallback">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M20 4H4c-1.11 0-2 .89-2 2v12c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z" />
          </svg>
          {label}
        </span>
      </button>
    </div>
  );
}

export function SupportCallout({ publicationId }: { publicationId: string | null }) {
  return (
    <aside className="support-callout" aria-label="Apoyar El Irónico">
      <div className="support-callout-copy">
        <p className="template-label">APOYÁ ESTE PROYECTO</p>
        <p>Sin pauta oficial ni patrocinios editoriales. Si te sirve tener los documentos a mano, podés aportar con Google para sostener el sitio.</p>
      </div>
      <div className="support-callout-actions">
        {publicationId && <GoogleContribution publicationId={publicationId} compact />}
        <Link className="text-link" href="/apoyar">Cómo funciona el apoyo <span aria-hidden="true">→</span></Link>
      </div>
    </aside>
  );
}
