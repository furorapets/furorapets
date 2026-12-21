import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hashPassword, verifyPassword } from '@/lib/password';
import { sendPasswordUpdatedNotificationEmail } from '@/lib/email';
import { checkRateLimit, resetRateLimit } from '@/lib/rate-limiter';

export const dynamic = 'force-dynamic';

function parseDocArray(raw: string | null | undefined) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * GET /api/auth/settings
 * Returns authenticated user profile, 2FA status, attached documents, and security posture.
 */
export async function GET(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: currentUser.id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        address: true,
        assignedHub: true,
        twoFactorEnabled: true,
        staffDocs: true,
        otherDocs: true,
        kennelRegNumber: true,
        kennelRegExpiry: true,
        onboardingStatus: true,
        bankAccountName: true,
        bankName: true,
        bankAccountNumber: true,
        bankIfsc: true,
        bankVerified: true,
        bankVerifiedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Account not found' },
        { status: 404 }
      );
    }

    const attachedDocuments = await prisma.document.findMany({
      where: { uploadedById: user.id, orderId: null, petId: null },
      orderBy: { uploadedAt: 'desc' },
    });

    const { bankAccountNumber, ...safeUser } = user;
    const cleanAccDigits = String(bankAccountNumber || '').replace(/\D/g, '');
    const bankAccountMasked = cleanAccDigits.length >= 4 ? `••••${cleanAccDigits.slice(-4)}` : null;

    return NextResponse.json({
      success: true,
      data: {
        ...safeUser,
        bankAccountMasked,
        hasBankAccountNumber: Boolean(cleanAccDigits),
        bankAccountLength: cleanAccDigits.length,
        parsedStaffDocs: parseDocArray(user.staffDocs),
        parsedOtherDocs: parseDocArray(user.otherDocs),
        attachedDocuments,
        encryptionScheme: 'Salted Scrypt Password Hash + AES-256-GCM 2FA Vault + HMAC-SHA256 Session',
      },
    });
  } catch (error: any) {
    console.error('[SETTINGS_GET_ERROR]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to load account settings' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/auth/settings
 * Update authenticated user profile fields or 2-Factor Verification toggle.
 */
export async function PUT(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { name, phone, address, twoFactorEnabled } = body;

    const existing = await prisma.user.findUnique({
      where: { id: currentUser.id },
      select: { id: true, email: true, name: true, twoFactorEnabled: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Account not found' },
        { status: 404 }
      );
    }

    const twoFactorChanged =
      typeof twoFactorEnabled === 'boolean' &&
      twoFactorEnabled !== Boolean(existing.twoFactorEnabled);

    const updated = await prisma.user.update({
      where: { id: currentUser.id },
      data: {
        ...(typeof name === 'string' && name.trim() ? { name: name.trim() } : {}),
        ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
        ...(address !== undefined ? { address: address ? String(address).trim() : null } : {}),
        ...(typeof twoFactorEnabled === 'boolean' ? { twoFactorEnabled } : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        address: true,
        assignedHub: true,
        twoFactorEnabled: true,
        updatedAt: true,
      },
    });

    if (twoFactorChanged) {
      const actionLabel = twoFactorEnabled
        ? '2-Factor Verification (Email OTP) Enabled'
        : '2-Factor Verification (Email OTP) Disabled';
      await prisma.auditLog.create({
        data: {
          action: 'USER_2FA_SETTING_UPDATED',
          userId: currentUser.id,
          metadata: JSON.stringify({
            email: existing.email,
            twoFactorEnabled,
          }),
        },
      });
      await sendPasswordUpdatedNotificationEmail(
        existing.email,
        updated.name || existing.name,
        actionLabel
      ).catch((e) => console.warn('[SETTINGS_2FA_EMAIL_WARN]:', e?.message));
    }

    return NextResponse.json({
      success: true,
      data: updated,
      message: twoFactorChanged
        ? `2-Factor Authentication ${twoFactorEnabled ? 'enabled' : 'disabled'} cleanly.`
        : 'Account settings saved successfully.',
    });
  } catch (error: any) {
    console.error('[SETTINGS_PUT_ERROR]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to update settings' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/auth/settings
 * Change authenticated user's password by verifying their current encrypted password.
 */
export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { currentPassword, newPassword, confirmPassword } = body;

    if (!currentPassword || !String(currentPassword).trim()) {
      return NextResponse.json(
        { success: false, error: 'Current password is required.' },
        { status: 400 }
      );
    }

    const cleanNew = String(newPassword || '').trim();
    if (cleanNew.length < 6) {
      return NextResponse.json(
        { success: false, error: 'New password must be at least 6 characters long.' },
        { status: 400 }
      );
    }

    if (cleanNew !== String(confirmPassword || '').trim()) {
      return NextResponse.json(
        { success: false, error: 'New password and confirmation do not match.' },
        { status: 400 }
      );
    }

    const userRecord = await prisma.user.findUnique({
      where: { id: currentUser.id },
      select: { id: true, email: true, name: true, role: true, password: true },
    });

    if (!userRecord || !userRecord.password) {
      return NextResponse.json(
        { success: false, error: 'Password authentication is not configured for this account.' },
        { status: 400 }
      );
    }

    const settingsPwKey = `settings_pw:${currentUser.id}`;
    const settingsPwLimit = checkRateLimit(settingsPwKey, 5, 10 * 60 * 1000);
    if (!settingsPwLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many incorrect current password attempts. Try again in ${settingsPwLimit.retryAfterSeconds}s.`,
        },
        { status: 429 }
      );
    }

    const check = await verifyPassword(String(currentPassword).trim(), userRecord.password);
    if (!check.valid) {
      return NextResponse.json(
        { success: false, error: 'Current password is incorrect.' },
        { status: 401 }
      );
    }
    resetRateLimit(settingsPwKey);

    const hashedPassword = await hashPassword(cleanNew);
    await prisma.user.update({
      where: { id: userRecord.id },
      data: {
        password: hashedPassword,
        tempPassword: null,
      },
    });

    await prisma.auditLog.create({
      data: {
        action: 'USER_PASSWORD_CHANGED_SETTINGS',
        userId: userRecord.id,
        metadata: JSON.stringify({
          email: userRecord.email,
          role: userRecord.role,
          algorithm: 'scrypt',
        }),
      },
    });

    await sendPasswordUpdatedNotificationEmail(
      userRecord.email,
      userRecord.name,
      'Your account password was changed and re-encrypted via Account Settings'
    ).catch((e) => console.warn('[SETTINGS_PW_EMAIL_WARN]:', e?.message));

    return NextResponse.json({
      success: true,
      message: 'Your password has been updated and encrypted cleanly.',
    });
  } catch (error: any) {
    console.error('[SETTINGS_PW_POST_ERROR]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to update password' },
      { status: 500 }
    );
  }
}
