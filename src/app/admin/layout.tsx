import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Administración · El Irónico',
  manifest: '/admin/manifest.webmanifest',
  robots: { index: false, follow: false, noarchive: true },
};

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) { return children; }
