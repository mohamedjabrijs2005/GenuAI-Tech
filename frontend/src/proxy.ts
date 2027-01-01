import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const SESSION_COOKIE = 'genuai_session';

function shouldEnforceServerCookieCheck(request: NextRequest): boolean {
  const configuredApiUrl = (process.env.NEXT_PUBLIC_API_URL || '').trim();
  if (!configuredApiUrl) return true;
  if (configuredApiUrl.startsWith('/')) return true;
  try {
    const apiHost = new URL(configuredApiUrl).host.toLowerCase();
    const requestHost = (request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host)
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(apiHost && requestHost && apiHost === requestHost);
  } catch {
    return true;
  }
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const isCompanyRoute = pathname === '/company' || pathname.startsWith('/company/');
  const isCandidateRoute = pathname === '/candidate' || pathname.startsWith('/candidate/');
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');

  if (!isCompanyRoute && !isCandidateRoute && !isAdminRoute) {
    return NextResponse.next();
  }

  // Canonicalize common singular typo route after enforcing session check
  const normalizedPath = pathname === '/company/interview' ? '/company/interviews' : pathname;

  if (shouldEnforceServerCookieCheck(request)) {
    const sessionCookie = request.cookies.get(SESSION_COOKIE)?.value;
    if (!sessionCookie) {
      const role = isAdminRoute ? 'admin' : isCompanyRoute ? 'company' : 'candidate';
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('role', role);
      const nextPath = `${normalizedPath}${search || ''}`;
      if (nextPath.startsWith('/') && !nextPath.startsWith('//') && !nextPath.includes('\\')) {
        loginUrl.searchParams.set('next', nextPath);
      }
      return NextResponse.redirect(loginUrl);
    }
  }

  if (normalizedPath !== pathname) {
    const targetUrl = request.nextUrl.clone();
    targetUrl.pathname = normalizedPath;
    return NextResponse.redirect(targetUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/company', '/company/:path*', '/candidate', '/candidate/:path*', '/admin', '/admin/:path*'],
};
