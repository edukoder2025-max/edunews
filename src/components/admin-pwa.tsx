'use client';

import { useEffect } from 'react';

export function AdminPwa() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).catch(() => undefined);
    }
  }, []);
  return null;
}
