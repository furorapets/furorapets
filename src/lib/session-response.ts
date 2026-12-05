import { NextRequest, NextResponse } from 'next/server';
import { createSessionToken } from '@/lib/auth';

export interface LoginSessionUserPayload {
  id: string;
  email: string;
  username?: string | null;
  name: string;
  role: string;
  assignedHub?: string | null;
  twoFactorEnabled?: boolean;
}

/**
 * Determine default landing route based on authenticated user role.
 */
export function getRedirectForRole(role: string): string {
  if (role === 'SALES') return '/sales';
  if (role === 'DELIVERY_AGENT') return '/agent';
  if (role === 'VENDOR') return '/vendor';
  if (role === 'CUSTOMER') return '/customer/order';
  return '/admin';
}

/**
 * Build the JSON login response and attach signed httpOnly session + client role cookies.
 */
export function buildAuthenticatedLoginResponse(
  req: NextRequest,
  user: LoginSessionUserPayload,
  message = 'Login successful'
): NextResponse {
  const redirectTo = getRedirectForRole(user.role);
  const sessionToken = createSessionToken({ id: user.id, role: user.role });

  const res = NextResponse.json({
    success: true,
    message,
    user: {
      id: user.id,
      email: user.email,
      username: user.username || null,
      name: user.name,
      role: user.role,
      assignedHub: user.assignedHub || null,
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
    },
    redirectTo,
  });

  const host = req.headers.get('host') || '';
  const isHttps =
    req.headers.get('x-forwarded-proto') === 'https' ||
    host.includes('breeder.furora.in') ||
    host.includes('furora.in');
  const isLocal = host.includes('localhost') || host.includes('127.0.0.1');
  const cookieSecure = isHttps && !isLocal;

  res.cookies.set('furora_session', sessionToken, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
    maxAge: 7 * 24 * 60 * 60,
  });

  res.cookies.set('furora_user_id', user.id, {
    path: '/',
    httpOnly: false,
    sameSite: 'lax',
    secure: cookieSecure,
    maxAge: 7 * 24 * 60 * 60,
  });

  res.cookies.set('furora_user_role', user.role, {
    path: '/',
    httpOnly: false,
    sameSite: 'lax',
    secure: cookieSecure,
    maxAge: 7 * 24 * 60 * 60,
  });

  return res;
}
