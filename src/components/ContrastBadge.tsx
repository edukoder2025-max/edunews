'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';

export interface ContrastBadgeProps {
  verified: boolean;
  fallbackLabel?: string;
  compact?: boolean;
}

/** Accessible badge preserving the exact verified conditional logic while updating public wording. */
export function ContrastBadge({ verified, fallbackLabel = 'Informe', compact = false }: ContrastBadgeProps) {
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (wrapRef.current && target && !wrapRef.current.contains(target)) {
        setOpen(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  if (!verified) {
    return <span className={compact ? 'pill pill-compact' : 'pill'}>{fallbackLabel}</span>;
  }

  return (
    <span className={compact ? 'contrast-badge-wrap is-compact' : 'contrast-badge-wrap'} ref={wrapRef}>
      <span className={compact ? 'pill pill-compact verified-pill' : 'pill verified-pill'}>
        Contrastado con fuentes primarias
      </span>
      <button
        ref={triggerRef}
        type="button"
        className="badge-help-trigger"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((prev) => !prev)}
      >
        ¿Qué significa?
      </button>
      {open && (
        <span
          id={popoverId}
          role="region"
          aria-label="Qué significa Contrastado con fuentes primarias"
          className="badge-help-popover"
        >
          <span>
            Cada dato central se comparó con un documento oficial y una persona revisó el informe.
            No garantiza que no haya errores: si encontrás uno, avisame.
          </span>
          <Link href="/metodologia#que-significa" onClick={() => setOpen(false)}>
            Ver metodología
          </Link>
        </span>
      )}
    </span>
  );
}
