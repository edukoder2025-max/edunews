import type { Metadata } from 'next';
import { AdminLogin } from '../../components/admin-login';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Acceso privado · El Irónico',
  robots: { index: false, follow: false, noarchive: true },
};

export default function LoginPage() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return (
      <section className="login-shell">
        <div className="login-card">
          <p className="eyebrow">El Irónico · Área privada</p>
          <h1>Acceso no configurado</h1>
          <p className="login-lead">El Preview no tiene las claves públicas necesarias para iniciar sesión.</p>
        </div>
      </section>
    );
  }
  return <AdminLogin supabaseUrl={supabaseUrl} anonKey={anonKey} />;
}
