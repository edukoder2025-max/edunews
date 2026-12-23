'use client';

import { createClient, type Session } from '@supabase/supabase-js';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

const adminEmail = 'sarmientoisrael118@gmail.com';
const MIN_PASSWORD_LENGTH = 10;

function clearLegacyBrowserTokens() {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (/^sb-[a-z0-9-]+-auth-token(?:\.\d+)?$/.test(key)) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore restricted browser storage environments.
  }
}

export function AdminLogin({ supabaseUrl, anonKey }: { supabaseUrl: string; anonKey: string }) {
  const supabase = useMemo(
    () =>
      createClient(supabaseUrl, anonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: true,
        },
      }),
    [supabaseUrl, anonKey],
  );

  const [mode, setMode] = useState<'login' | 'recovery'>('login');
  const [email, setEmail] = useState(adminEmail);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [recoverySession, setRecoverySession] = useState<Session | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const recoveryRef = useRef(false);

  async function establishServerSession(session: Session) {
    const response = await fetch('/api/admin/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      }),
    });
    if (!response.ok) throw new Error('La sesión no corresponde al administrador autorizado.');
    clearLegacyBrowserTokens();
  }

  useEffect(() => {
    let alive = true;
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const isRecoveryHash = hash.includes('type=recovery');
    const hasAuthCallback = hash.includes('access_token=') || (typeof window !== 'undefined' && window.location.search.includes('code='));

    if (isRecoveryHash) {
      recoveryRef.current = true;
      setMode('recovery');
      setMessage('Enlace de recuperación validado. Definí tu nueva contraseña para entrar.');
    }

    if (!isRecoveryHash && !hasAuthCallback) {
      void fetch('/api/admin/session', { cache: 'no-store' })
        .then((res) => {
          if (alive && res.ok) window.location.replace('/admin');
        })
        .catch(() => undefined);
    }

    void supabase.auth.getSession().then(async ({ data }) => {
      if (!alive || !data.session) return;
      if (recoveryRef.current) {
        setRecoverySession(data.session);
        return;
      }
      try {
        await establishServerSession(data.session);
        if (alive) window.location.replace('/admin');
      } catch (cause) {
        if (alive) setError(cause instanceof Error ? cause.message : 'No se pudo validar la sesión.');
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive || !session) return;
      if (event === 'PASSWORD_RECOVERY' || recoveryRef.current) {
        recoveryRef.current = true;
        setRecoverySession(session);
        setMode('recovery');
        setError('');
        setMessage('Enlace de recuperación validado. Definí tu nueva contraseña para entrar.');
        return;
      }
      void establishServerSession(session)
        .then(() => {
          if (alive) window.location.replace('/admin');
        })
        .catch((cause) => {
          if (alive) setError(cause instanceof Error ? cause.message : 'No se pudo validar la sesión.');
        });
    });

    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, [supabase]);

  async function signInWithPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const normalizedEmail = email.trim().toLowerCase();
      if (normalizedEmail !== adminEmail) {
        throw new Error('Este acceso está limitado al correo administrador autorizado.');
      }
      if (!password) {
        throw new Error('Ingresá tu contraseña de administrador.');
      }
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (signInError || !data.session) {
        throw new Error('Correo o contraseña incorrectos, o cuenta sin contraseña definida.');
      }
      await establishServerSession(data.session);
      window.location.replace('/admin');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }

  async function saveNewPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        throw new Error(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`);
      }
      if (newPassword !== confirmPassword) {
        throw new Error('Las contraseñas no coinciden.');
      }
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) {
        throw new Error('No se pudo guardar la nueva contraseña. Solicitá un nuevo enlace de recuperación.');
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const activeSession = sessionData.session ?? recoverySession;
      if (!activeSession) {
        setMode('login');
        recoveryRef.current = false;
        setNewPassword('');
        setConfirmPassword('');
        setMessage('Contraseña actualizada. Ya podés iniciar sesión con tu nueva contraseña.');
        return;
      }
      await establishServerSession(activeSession);
      window.location.replace('/admin');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar la contraseña.');
    } finally {
      setBusy(false);
    }
  }

  async function sendPasswordSetupEmail() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (email.trim().toLowerCase() !== adminEmail) {
        throw new Error('Este acceso está limitado al correo administrador autorizado.');
      }
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(adminEmail, {
        redirectTo: `${window.location.origin}/login`,
      });
      if (resetError) throw resetError;
      setMessage('Si la cuenta está habilitada, enviamos un correo al administrador con el enlace seguro para definir o cambiar tu contraseña.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo enviar el correo para definir la contraseña.');
    } finally {
      setBusy(false);
    }
  }

  async function sendMagicLink() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (email.trim().toLowerCase() !== adminEmail) {
        throw new Error('Este acceso está limitado al correo administrador autorizado.');
      }
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: adminEmail,
        options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/login` },
      });
      if (otpError) throw otpError;
      setMessage('Si la cuenta está habilitada, recibirás un enlace único de acceso en el correo administrador.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo solicitar el enlace.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      await supabase.auth.signOut().catch(() => undefined);
      await fetch('/api/admin/session', { method: 'DELETE' });
      clearLegacyBrowserTokens();
      recoveryRef.current = false;
      setRecoverySession(null);
      setMode('login');
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError('');
      setMessage('Sesión cerrada.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="login-shell" aria-labelledby="login-heading">
      <div className="login-card">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">EI</span>
          <div>
            <p className="eyebrow">El Irónico · Área privada</p>
            <span className="login-meta">Sesión persistente HttpOnly · Preview aislado</span>
          </div>
        </div>

        <h1 id="login-heading">
          {mode === 'recovery' ? 'Definir contraseña de acceso' : 'Acceso de administración'}
        </h1>
        <p className="login-lead">
          {mode === 'recovery'
            ? 'Elegí una contraseña segura de al menos 10 caracteres. Luego se guardará una sesión persistente de hasta 30 días en este dispositivo.'
            : 'Solo se admite la identidad administradora autorizada. La sesión se renueva automáticamente mediante cookie segura HttpOnly.'}
        </p>

        {mode === 'recovery' ? (
          <form className="login-form" onSubmit={(event) => void saveNewPassword(event)}>
            <div className="login-field">
              <label htmlFor="admin-new-password">Nueva contraseña</label>
              <div className="password-row">
                <input
                  id="admin-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  required
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="Mínimo 10 caracteres"
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                >
                  {showNewPassword ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>
            </div>

            <div className="login-field">
              <label htmlFor="admin-confirm-password">Repetir contraseña</label>
              <input
                id="admin-confirm-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Volvé a escribir la contraseña"
              />
            </div>

            <div className="login-actions">
              <button disabled={busy} type="submit" className="login-submit">
                {busy ? 'Guardando contraseña…' : 'Guardar contraseña y entrar'}
              </button>
              <button
                type="button"
                className="login-secondary"
                disabled={busy}
                onClick={() => {
                  recoveryRef.current = false;
                  setMode('login');
                  setMessage('');
                  setError('');
                }}
              >
                Volver al ingreso
              </button>
            </div>
          </form>
        ) : (
          <form className="login-form" onSubmit={(event) => void signInWithPassword(event)}>
            <div className="login-field">
              <label htmlFor="admin-email">Correo administrador</label>
              <input
                id="admin-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>

            <div className="login-field">
              <label htmlFor="admin-password">Contraseña</label>
              <div className="password-row">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Ingresá tu contraseña"
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>
            </div>

            <div className="login-actions">
              <button disabled={busy} type="submit" className="login-submit">
                {busy ? 'Verificando…' : 'Iniciar sesión'}
              </button>
              <button
                type="button"
                className="login-secondary"
                disabled={busy}
                onClick={() => void sendPasswordSetupEmail()}
              >
                Crear o cambiar contraseña por correo
              </button>
            </div>
          </form>
        )}

        {message && <p className="login-status" role="status">{message}</p>}
        {error && <p className="login-alert" role="alert">{error}</p>}

        {mode === 'login' && (
          <details className="login-details">
            <summary>¿Preferís un enlace único al correo?</summary>
            <p>Podés solicitar un enlace temporal sin contraseña al correo administrador autorizado.</p>
            <button
              type="button"
              className="login-secondary"
              disabled={busy}
              onClick={() => void sendMagicLink()}
            >
              Enviar enlace de acceso al correo
            </button>
          </details>
        )}

        <div className="login-footer">
          <button type="button" className="login-signout" disabled={busy} onClick={() => void signOut()}>
            Cerrar sesión en este dispositivo
          </button>
        </div>
      </div>
    </section>
  );
}
