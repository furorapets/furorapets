import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { decryptVaultValue } from '@/lib/crypto-vault';
import { verifyOtp } from '@/lib/otp';
import { checkRateLimit, resetRateLimit } from '@/lib/rate-limiter';
import { buildAuthenticatedLoginResponse } from '@/lib/session-response';

export const dynamic = 'force-dynamic';

interface TwoFactorChallengePayload {
  userId: string;
  email: string;
  otpToken: string;
  exp: number;
  rateLimitKey?: string;
}

/**
 * Verify 2-Factor Email OTP challenge and issue authenticated session cookies.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { challengeToken, otp } = body;

    if (!challengeToken || !otp || !String(otp).trim()) {
      return NextResponse.json(
        { success: false, error: '2-Factor challenge token and 6-digit OTP code are required.' },
        { status: 400 }
      );
    }

    const decryptedJson = decryptVaultValue(String(challengeToken));
    if (!decryptedJson) {
      return NextResponse.json(
        { success: false, error: '2-Factor verification session is invalid or tampered. Please sign in again.' },
        { status: 401 }
      );
    }

    let challenge: TwoFactorChallengePayload;
    try {
      challenge = JSON.parse(decryptedJson);
    } catch {
      return NextResponse.json(
        { success: false, error: 'Malformed 2-Factor challenge payload.' },
        { status: 400 }
      );
    }

    if (!challenge.exp || Date.now() > challenge.exp) {
      return NextResponse.json(
        { success: false, error: '2-Factor verification code expired. Please sign in again.' },
        { status: 401 }
      );
    }

    const twoFaLimitKey = `2fa_verify:${challenge.userId}:${challenge.email}`;
    const twoFaLimit = checkRateLimit(twoFaLimitKey, 5, 10 * 60 * 1000);
    if (!twoFaLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many invalid 2-Factor OTP attempts. Please sign in again after ${twoFaLimit.retryAfterSeconds}s.`,
        },
        { status: 429 }
      );
    }

    const otpCheck = verifyOtp(challenge.otpToken, challenge.email, String(otp).trim(), '2FA_LOGIN');
    if (!otpCheck.valid) {
      return NextResponse.json(
        { success: false, error: otpCheck.error || 'Invalid 2-Factor verification code.' },
        { status: 401 }
      );
    }
    resetRateLimit(twoFaLimitKey);

    const user = await prisma.user.findUnique({
      where: { id: challenge.userId },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        role: true,
        assignedHub: true,
        onboardingStatus: true,
        twoFactorEnabled: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Account no longer exists.' },
        { status: 404 }
      );
    }

    if (user.role === 'VENDOR' && user.onboardingStatus && user.onboardingStatus !== 'APPROVED') {
      return NextResponse.json(
        {
          success: false,
          error:
            'Your vendor account is still pending verification by Furora Admin HQ. You will be notified once approved.',
        },
        { status: 403 }
      );
    }

    if (challenge.rateLimitKey) {
      resetRateLimit(challenge.rateLimitKey);
    }

    await prisma.auditLog.create({
      data: {
        action: 'LOGIN_2FA_VERIFIED',
        userId: user.id,
        metadata: JSON.stringify({
          email: user.email,
          role: user.role,
          method: 'EMAIL_OTP_2FA',
        }),
      },
    });

    return buildAuthenticatedLoginResponse(req, user, '2-Factor verification successful. Signing you in.');
  } catch (error: any) {
    console.error('[LOGIN_2FA_VERIFY_ERROR]:', error);
    return NextResponse.json(
      { success: false, error: error.message || '2-Factor verification failed.' },
      { status: 500 }
    );
  }
}
