import { NextResponse, type NextRequest } from 'next/server';
import {
  isExactAdmin,
  verifyAndRefreshAdminSession,
  withUpdatedCookieHeader,
} from './lib/admin-auth';

const LEGACY_GONE_PREFIXES = ['/noticias', '/news', '/categoria', '/category', '/search'] as const;

function isLegacyGonePath(pathname: string): boolean {
  return LEGACY_GONE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export async function middleware(request: NextRequest) {
  if (isLegacyGonePath(request.nextUrl.pathname)) {
    const goneHeaders = new Headers({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=86400',
      'x-robots-tag': 'noindex',
      'x-content-type-options': 'nosniff',
    });
    return new Response(
      '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>410 · Contenido retirado · El Irónico</title><body><main><h1>410 — Contenido retirado</h1><p>Esta dirección pertenecía a una edición anterior de El Irónico y fue eliminada de forma permanente.</p></main></body></html>',
      { status: 410, headers: goneHeaders },
    );
  }

  // Only safe retrieval methods for exact, data-free PWA shell assets bypass the admin gate.
  const publicShellResources = new Set([
    '/admin/sw.js', '/admin/manifest.webmanifest', '/admin/icon-192.png', '/admin/icon-512.png',
  ]);
  const publicShellResource = publicShellResources.has(request.nextUrl.pathname);
  if (request.nextUrl.pathname === '/admin/login' && (request.method === 'GET' || request.method === 'HEAD')) return NextResponse.next();
  if (request.nextUrl.pathname === '/api/admin/session' && ['POST', 'DELETE', 'OPTIONS'].includes(request.method)) return NextResponse.next();
  if (publicShellResource && (request.method === 'GET' || request.method === 'HEAD')) return NextResponse.next();

  const verified = await verifyAndRefreshAdminSession(request);
  if (isExactAdmin(verified.email)) {
    if (verified.refreshedCookieValue && verified.setCookieHeader) {
      const requestHeaders = new Headers(request.headers);
      requestHeaders.set(
        'cookie',
        withUpdatedCookieHeader(request.headers.get('cookie'), verified.cookieName, verified.refreshedCookieValue),
      );
      const response = NextResponse.next({ request: { headers: requestHeaders } });
      response.headers.append('set-cookie', verified.setCookieHeader);
      return response;
    }
    return NextResponse.next();
  }

  const headers = new Headers({
    'cache-control': 'no-store, max-age=0',
    'x-content-type-options': 'nosniff',
  });
  if (verified.setCookieHeader) headers.append('set-cookie', verified.setCookieHeader);

  if (request.nextUrl.pathname.startsWith('/api/admin/')) {
    headers.set('content-type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify({ error: 'admin_authentication_required' }), { status: 401, headers });
  }
  headers.set('content-type', 'text/html; charset=utf-8');
  return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Acceso administrativo no disponible</title><body><main><h1>Acceso administrativo no disponible</h1><p>La autenticación verificada no está configurada. El panel permanece cerrado de forma segura.</p></main></body></html>', { status: 401, headers });
}

export const config = {
  matcher: [
    '/admin/:path*',
    '/api/admin/:path*',
    '/noticias/:path*',
    '/noticias',
    '/news/:path*',
    '/news',
    '/categoria/:path*',
    '/categoria',
    '/category/:path*',
    '/category',
    '/search',
  ],
};
