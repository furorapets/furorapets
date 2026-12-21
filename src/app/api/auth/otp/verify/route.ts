import { NextRequest, NextResponse } from 'next/server';
import { verifyOtp } from '@/lib/otp';
import prisma from '@/lib/prisma';
import { sendVendorWelcomeEmail } from '@/lib/email';
import { hashPassword } from '@/lib/password';
import { checkRateLimit, resetRateLimit } from '@/lib/rate-limiter';
import { attachOnboardingCookie } from '@/lib/session-response';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, otp, otpToken, registrationData } = body;

    if (!email || !otp || !otpToken) {
      return NextResponse.json(
        { success: false, error: 'Email, verification code, and token are required.' },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();
    const otpLimitKey = `onboard_otp:${cleanEmail}`;
    const otpLimit = checkRateLimit(otpLimitKey, 5, 10 * 60 * 1000);
    if (!otpLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many failed OTP attempts. Please request a fresh verification code in ${otpLimit.retryAfterSeconds}s.`,
        },
        { status: 429 }
      );
    }

    // 1. Verify OTP scoped for PARTNER_ONBOARD
    const check = verifyOtp(otpToken, cleanEmail, otp, 'PARTNER_ONBOARD');
    if (!check.valid) {
      return NextResponse.json(
        { success: false, error: check.error || 'Invalid verification code.' },
        { status: 400 }
      );
    }
    resetRateLimit(otpLimitKey);

    // 2. Fetch existing user and strictly guard against modifying non-VENDOR or already APPROVED accounts
    const existing = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });

    if (existing && existing.role !== 'VENDOR') {
      return NextResponse.json(
        { success: false, error: 'An account with this email already exists under another role.' },
        { status: 403 }
      );
    }
    if (existing && existing.onboardingStatus === 'APPROVED') {
      return NextResponse.json(
        {
          success: false,
          isApproved: true,
          error: 'This kennel account is already approved. Please sign in instead.',
        },
        { status: 403 }
      );
    }

    const rawKennelName = registrationData?.kennelName ? registrationData.kennelName.trim() : '';
    const contactName = registrationData?.contactName ? registrationData.contactName.trim() : '';
    const providedName = rawKennelName
      ? (contactName ? `${rawKennelName} (${contactName})` : rawKennelName)
      : (registrationData?.name ? registrationData.name.trim() : '');
    const fullName = providedName || 'Verified Kennel';
    const phone = registrationData?.phone ? registrationData.phone.trim() : null;
    const city = registrationData?.city ? registrationData.city.trim() : '';
    const streetAddress = registrationData?.address ? registrationData.address.trim() : '';
    const formattedAddress = streetAddress && city && !streetAddress.includes(city)
      ? `${streetAddress}, ${city}`
      : (streetAddress || city || null);
    const mapUrl = registrationData?.mapUrl ? registrationData.mapUrl.trim() : null;
    const secondaryAddress = registrationData?.secondaryAddress ? registrationData.secondaryAddress.trim() : null;
    const secondaryMapUrl = registrationData?.secondaryMapUrl ? registrationData.secondaryMapUrl.trim() : null;

    // Credentials provided during registration
    let desiredUsername = registrationData?.username ? registrationData.username.trim().toLowerCase() : null;
    const rawPassword = registrationData?.password ? registrationData.password.trim() : null;
    let hashedPassword: string | null = null;
    if (rawPassword) {
      hashedPassword = await hashPassword(rawPassword);
    }

    // Check if desired username is taken by another user
    if (desiredUsername) {
      const existingUserWithUsername = await prisma.user.findFirst({
        where: {
          username: desiredUsername,
          ...(existing ? { NOT: { id: existing.id } } : {}),
        },
      });
      if (existingUserWithUsername) {
        return NextResponse.json(
          { success: false, error: 'This username is already taken. Please choose another username.' },
          { status: 400 }
        );
      }
    }

    let partner = existing;

    if (!partner) {
      const customId = `usr_partner_${Date.now().toString(36)}`;
      partner = await prisma.user.create({
        data: {
          id: customId,
          name: fullName,
          email: cleanEmail,
          phone,
          username: desiredUsername,
          password: hashedPassword,
          tempPassword: null,
          address: formattedAddress,
          mapUrl,
          secondaryAddress,
          secondaryMapUrl,
          role: 'VENDOR',
          onboardingStatus: 'DRAFT',
          onboardingNotes: null,
        },
      });

      // Await welcome email cleanly so serverless execution does not terminate before SMTP resolves
      await sendVendorWelcomeEmail(partner.email, partner.name).catch((err) =>
        console.error('Failed to dispatch welcome email:', err.message)
      );
    } else {
      // Update phone/name/address/mapUrl/credentials if provided
      partner = await prisma.user.update({
        where: { id: partner.id },
        data: {
          name: providedName || partner.name,
          phone: phone || partner.phone,
          address: formattedAddress || partner.address,
          ...(desiredUsername ? { username: desiredUsername } : {}),
          ...(hashedPassword ? { password: hashedPassword, tempPassword: null } : {}),
          ...(mapUrl ? { mapUrl } : {}),
          ...(secondaryAddress ? { secondaryAddress } : {}),
          ...(secondaryMapUrl ? { secondaryMapUrl } : {}),
        },
      });
    }

    // 3. Log Audit Record
    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_EMAIL_VERIFIED_OTP',
        userId: partner.id,
        metadata: JSON.stringify({
          vendorId: partner.id,
          name: partner.name,
          email: partner.email,
          verifiedAt: new Date().toISOString(),
        }),
      },
    });

    const {
      password: _pw,
      tempPassword: _tpw,
      staffDocs: _sd,
      ...safePartner
    } = partner as any;

    const res = NextResponse.json({
      success: true,
      data: safePartner,
      message: 'Email verified successfully! Welcome to Furora onboarding.',
    });
    return attachOnboardingCookie(res, req, partner.id);
  } catch (error: any) {
    console.error('[OTP Verify Error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Verification failed. Please try again.' },
      { status: 500 }
    );
  }
}
