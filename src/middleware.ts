import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const SESSION_SECRET = process.env.SESSION_SECRET || 'furora_enterprise_saas_session_secret_2026';

interface EdgeSessionPayload {
  userId: string;
  role: string;
  exp: number;
  iat?: number;
}

function base64UrlToUint8Array(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64url.length + 3) % 4);
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

async function verifyEdgeSessionToken(token: string | undefined): Promise<EdgeSessionPayload | null> {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadStr, sigStr] = parts;
  if (!payloadStr || !sigStr) return null;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(SESSION_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToUint8Array(sigStr);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      encoder.encode(payloadStr)
    );
    if (!valid) return null;

    const payloadBytes = base64UrlToUint8Array(payloadStr);
    const payload: EdgeSessionPayload = JSON.parse(new TextDecoder().decode(payloadBytes));
    if (!payload.userId || !payload.role || !payload.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function getRoleHomePath(role: string): string {
  if (role === 'ADMIN') return '/admin';
  if (role === 'VENDOR') return '/vendor';
  if (role === 'SALES') return '/sales';
  if (role === 'DELIVERY_AGENT') return '/agent';
  if (role === 'CUSTOMER') return '/customer/order';
  return '/login';
}

export async function middleware(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const pathname = request.nextUrl.pathname;

  const sessionToken = request.cookies.get('furora_session')?.value;
  const session = await verifyEdgeSessionToken(sessionToken);
  const userId = session?.userId || null;
  const userRole = session?.role || null;

  // 1. Root '/' path routing based on authentication & domain
  if (pathname === '/') {
    if (userId && userRole) {
      return NextResponse.redirect(new URL(getRoleHomePath(userRole), request.url));
    }

    // Unauthenticated root visit:
    // If on breeder domain, send to partner onboarding; otherwise send to login
    if (host.startsWith('breeder.') || host.includes('breeder')) {
      return NextResponse.redirect(new URL('/partner/onboard', request.url));
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // 2. Strict Admin Security Guard: '/admin/*'
  if (pathname.startsWith('/admin')) {
    if (!userId || !userRole) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (userRole !== 'ADMIN') {
      return NextResponse.redirect(new URL(getRoleHomePath(userRole), request.url));
    }
  }

  // 4. Vendor Route Guard: '/vendor/*'
  if (pathname.startsWith('/vendor')) {
    if (!userId || !userRole) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (userRole !== 'VENDOR' && userRole !== 'ADMIN') {
      return NextResponse.redirect(new URL(getRoleHomePath(userRole), request.url));
    }
  }

  // 5. Sales Route Guard: '/sales/*' (strictly SALES or ADMIN only)
  if (pathname.startsWith('/sales')) {
    if (!userId || !userRole) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (userRole !== 'SALES' && userRole !== 'ADMIN') {
      return NextResponse.redirect(new URL(getRoleHomePath(userRole), request.url));
    }
  }

  // 6. Delivery Agent Route Guard: '/agent/*'
  if (pathname.startsWith('/agent')) {
    if (!userId || !userRole) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (userRole !== 'DELIVERY_AGENT' && userRole !== 'ADMIN') {
      return NextResponse.redirect(new URL(getRoleHomePath(userRole), request.url));
    }
  }

  // 7. Account Settings Route Guard: '/settings/*' (Accessible by all authenticated roles)
  if (pathname.startsWith('/settings')) {
    if (!userId || !userRole) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  // 8. Breeder / Seller Privacy Boundary: Never allow VENDOR accounts onto Customer QR / Tracking / Provenance pages
  if (
    userRole === 'VENDOR' &&
    (pathname.startsWith('/records') ||
      pathname.startsWith('/certificate') ||
      pathname.startsWith('/track') ||
      pathname.startsWith('/customer') ||
      pathname.startsWith('/pets'))
  ) {
    return NextResponse.redirect(new URL('/vendor', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - api (API routes handle their own RBAC)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, images, uploads
     */
    '/((?!api|_next/static|_next/image|favicon.ico|uploads).*)',
  ],
};
