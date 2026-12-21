import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { checkLoginRateLimit, resetRateLimit } from '@/lib/rate-limiter';
import { verifyPassword, hashPassword } from '@/lib/password';
import { generateOtp } from '@/lib/otp';
import { sendLoginTwoFactorOtpEmail } from '@/lib/email';
import { encryptVaultValue, maskEmailAddress } from '@/lib/crypto-vault';
import { attachOnboardingCookie, buildAuthenticatedLoginResponse } from '@/lib/session-response';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, identifier, password } = body;
    const rawLogin = typeof email === 'string' && email.trim() ? email : identifier;

    if (!rawLogin || !String(rawLogin).trim()) {
      return NextResponse.json(
        { success: false, error: 'Email address is required.' },
        { status: 400 }
      );
    }

    if (!password) {
      return NextResponse.json(
        { success: false, error: 'Password is required' },
        { status: 400 }
      );
    }

    const cleanInput = String(rawLogin).trim();
    const cleanPassword = String(password).trim();

    // 1. Sliding window rate limit check (max 5 attempts per 5 minutes)
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const rateLimitKey = `${cleanInput.toLowerCase()}:${ip}`;
    const rateLimit = checkLoginRateLimit(rateLimitKey);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many login attempts. Please wait ${rateLimit.retryAfterSeconds} seconds before trying again.`,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const emailQuery = cleanInput.toLowerCase();
    const usernameQuery = cleanInput.startsWith('@') ? cleanInput.slice(1).toLowerCase() : emailQuery;

    // 2. Lookup account primarily by Email (silent fallback for legacy handles)
    let user: any = null;
    let dbLookupFailed = false;
    const authSelect = {
      id: true,
      email: true,
      username: true,
      password: true,
      tempPassword: true,
      name: true,
      role: true,
      assignedHub: true,
      onboardingStatus: true,
      twoFactorEnabled: true,
    };

    try {
      user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: emailQuery },
            { username: usernameQuery },
            { id: cleanInput },
          ],
        },
        select: authSelect,
      });
    } catch (findErr: any) {
      console.warn('[Login] findFirst query failed, trying raw query fallback:', findErr?.message);
      try {
        const rawUsers: any = await prisma.$queryRawUnsafe(
          `SELECT id, email, username, password, tempPassword, name, role, assignedHub, onboardingStatus, twoFactorEnabled FROM "User" WHERE LOWER(email) = ? OR LOWER(username) = ? OR id = ? LIMIT 1`,
          emailQuery,
          usernameQuery,
          cleanInput
        );
        if (Array.isArray(rawUsers) && rawUsers.length > 0) {
          user = rawUsers[0];
        }
      } catch (rawErr) {
        console.error('[Login] Raw query fallback failed:', rawErr);
        dbLookupFailed = true;
      }
    }

    if (dbLookupFailed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Authentication database is unavailable. Please try again shortly.',
        },
        { status: 503 }
      );
    }

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Invalid email address or password.' },
        { status: 401 }
      );
    }

    // 4. Cryptographic Password Verification (Scrypt strictly enforced)
    const passwordToCheck = user.password || user.tempPassword;
    const { valid, needsUpgrade } = await verifyPassword(cleanPassword, passwordToCheck);

    if (!valid) {
      return NextResponse.json(
        { success: false, error: 'Invalid email address or password.' },
        { status: 401 }
      );
    }

    // Vendor approval gate: Allow DRAFT / CHANGES_REQUESTED breeders with valid password
    // to resume document upload directly (scoped onboarding cookie only, never full session).
    if (user.role === 'VENDOR' && user.onboardingStatus !== 'APPROVED') {
      if (user.onboardingStatus === 'DRAFT' || user.onboardingStatus === 'CHANGES_REQUESTED') {
        if (needsUpgrade) {
          try {
            const newHash = await hashPassword(cleanPassword);
            await prisma.user.update({
              where: { id: user.id },
              data: { password: newHash, tempPassword: null },
            });
          } catch (upgradeErr) {
            console.error('[Login] Failed to upgrade vendor password hash:', upgradeErr);
          }
        }
        resetRateLimit(rateLimitKey);
        const redirectTo = `/partner/onboard?email=${encodeURIComponent(user.email)}&resume=true`;
        const res = NextResponse.json({
          success: true,
          onboardingRedirect: true,
          onboardingStatus: user.onboardingStatus,
          redirectTo,
          message:
            user.onboardingStatus === 'CHANGES_REQUESTED'
              ? 'Signed in! Opening your onboarding wizard to update flagged documents.'
              : 'Signed in! Opening your onboarding wizard to complete document uploads.',
        });
        return attachOnboardingCookie(res, req, user.id);
      }

      return NextResponse.json(
        {
          success: false,
          error:
            user.onboardingStatus === 'REJECTED'
              ? 'Your breeder application was declined. Check Track Application for details.'
              : 'Your vendor account is pending review by Furora Admin HQ. You will receive an approval email once your account is activated.',
          onboardingStatus: user.onboardingStatus,
          email: user.email,
        },
        { status: 403 }
      );
    }

    // 5. Zero-downtime password upgrade: migrate legacy password to scrypt hash and clear tempPassword
    if (needsUpgrade) {
      try {
        const newHash = await hashPassword(cleanPassword);
        await prisma.user.update({
          where: { id: user.id },
          data: {
            password: newHash,
            tempPassword: null,
          },
        });
      } catch (upgradeErr) {
        console.error('[Login] Failed to upgrade legacy password hash:', upgradeErr);
      }
    }

    // 6. Enforce 2-Factor Verification (Email OTP) when enabled
    if (user.twoFactorEnabled) {
      const { otp, token: otpToken } = generateOtp(user.email, '2FA_LOGIN');
      const mailResult = await sendLoginTwoFactorOtpEmail(user.email, user.name, otp);
      if (!(mailResult as any)?.success) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Unable to deliver your 2-Factor verification code email. Please retry or check SMTP configuration.',
          },
          { status: 500 }
        );
      }

      const challengePayload = JSON.stringify({
        userId: user.id,
        email: user.email,
        otpToken,
        exp: Date.now() + 10 * 60 * 1000,
        rateLimitKey,
      });
      const challengeToken = encryptVaultValue(challengePayload);

      return NextResponse.json({
        success: true,
        requiresTwoFactor: true,
        challengeToken,
        maskedEmail: maskEmailAddress(user.email),
        message: `2-Factor Verification required. Enter the 6-digit code sent to ${maskEmailAddress(user.email)}.`,
      });
    }

    // 7. Reset rate limit counter & issue signed session
    resetRateLimit(rateLimitKey);
    return buildAuthenticatedLoginResponse(req, user, 'Login successful');
  } catch (error: any) {
    console.error('Login API error:', error);
    return NextResponse.json(
      { success: false, error: 'An unexpected error occurred during login. Please try again.' },
      { status: 500 }
    );
  }
}
