'use client';

import { useState, type FormEvent } from 'react';

interface NewsletterSubscribeFormProps {
  variant?: 'band' | 'card';
}

export function NewsletterSubscribeForm({ variant = 'band' }: NewsletterSubscribeFormProps) {
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const inputId = variant === 'band' ? 'newsletter-email' : 'newsletter-page-email';
  const honeypotId = variant === 'band' ? 'newsletter-website' : 'newsletter-page-website';

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setStatus('');
    setError('');
    try {
      const response = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, website }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!response.ok || !result.ok) {
        throw new Error(result.error || 'No se pudo completar la suscripción.');
      }
      setStatus(result.message || 'Suscripción confirmada.');
      setEmail('');
      setWebsite('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la suscripción.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={variant === 'band' ? 'newsletter-form' : 'newsletter-form newsletter-card-form'}
      onSubmit={(event) => void onSubmit(event)}
      aria-label="Suscripción al newsletter"
    >
      <label htmlFor={inputId}>Correo electrónico</label>
      <input
        id={inputId}
        type="email"
        name="email"
        placeholder="tu@correo.com"
        autoComplete="email"
        required
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <input
        id={honeypotId}
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hp-field"
        value={website}
        onChange={(event) => setWebsite(event.target.value)}
      />
      <button className={variant === 'band' ? 'button button-light' : 'button button-dark'} type="submit" disabled={busy}>
        {busy ? 'Enviando…' : 'Suscribirme'}
      </button>
      <small>Un correo cuando hay informes nuevos, con las fuentes consultadas. Baja en un clic.</small>
      {status && <p className="newsletter-feedback-ok" role="status">{status}</p>}
      {error && <p className="newsletter-feedback-err" role="alert">{error}</p>}
    </form>
  );
}
