import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hashPassword } from '@/lib/password';
import { sendStaffAccountCreatedEmail } from '@/lib/email';
import { evaluateBreederCompliance } from '@/lib/breeder-compliance';

function normalizeStaffDocs(input: any): Array<{
  id: string;
  name: string;
  category?: string;
  url: string;
  fileSize?: number;
  uploadedAt?: string;
}> {
  if (!input) return [];
  let arr = input;
  if (typeof input === 'string') {
    try {
      arr = JSON.parse(input);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item) => item && typeof item.url === 'string' && item.url.trim())
    .map((item, idx) => ({
      id: item.id || `sdoc_${Date.now()}_${idx}`,
      name: String(item.name || `Staff Document ${idx + 1}`).trim(),
      category: item.category ? String(item.category).trim() : 'Staff Document',
      url: String(item.url).trim(),
      fileSize: typeof item.fileSize === 'number' ? item.fileSize : undefined,
      uploadedAt: item.uploadedAt || new Date().toISOString(),
    }));
}

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }
    if (currentUser.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Only Furora Admins can list staff and customer accounts' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const role = searchParams.get('role');
    const type = searchParams.get('type');
    const excludeRole = searchParams.get('excludeRole');
    const minimal = searchParams.get('minimal') === 'true';

    const where: any = {};
    if (type === 'staff') {
      where.role = { in: ['ADMIN', 'SALES', 'DELIVERY_AGENT', 'VENDOR'] };
    } else if (role && role !== 'ALL') {
      where.role = role;
    } else if (excludeRole) {
      where.role = { not: excludeRole };
    }

    if (minimal) {
      const compactUsers = await prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          assignedHub: true,
          onboardingStatus: true,
        },
      });
      return NextResponse.json({ success: true, data: compactUsers });
    }

    const users = await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            agentOrders: true,
            vendorOrders: true,
            vendorPets: true,
            petsCreated: true,
            inspectionRecords: true,
            deliveryRecords: true,
            customerOrders: true,
          },
        },
      },
    });

    // Never expose raw password hashes or tempPassword fields over API responses
    const sanitizedUsers = users.map((u) => {
      const { password: storedPw, tempPassword: _tempPw, ...rest } = u as any;
      return {
        ...rest,
        hasPassword: Boolean(storedPw),
        isPasswordEncrypted: Boolean(storedPw && String(storedPw).startsWith('scrypt$')),
        parsedStaffDocs: normalizeStaffDocs((u as any).staffDocs),
        ...(u.role === 'VENDOR' ? { compliance: evaluateBreederCompliance(u as any) } : {}),
      };
    });

    return NextResponse.json({
      success: true,
      data: sanitizedUsers,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch users' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser || currentUser.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Only Furora Admins can create staff and agent accounts' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      name,
      email,
      username,
      password,
      assignedHub,
      role,
      phone,
      address,
      kennelRegNumber,
      kennelRegDoc,
      govIdDoc,
      tradeLicenseDoc,
      vetAffiliationDoc,
      bankDetailsDoc,
      onboardingStatus,
      staffDocs,
      twoFactorEnabled,
      sendCredentialsEmail,
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json(
        { success: false, error: 'Full name is required' },
        { status: 400 }
      );
    }

    if (!email || !email.trim()) {
      return NextResponse.json(
        { success: false, error: 'Email address is required' },
        { status: 400 }
      );
    }

    if (role === 'ADMIN') {
      return NextResponse.json(
        {
          success: false,
          error: 'Single-Admin Policy: Creating additional Administrator accounts is disabled.',
        },
        { status: 403 }
      );
    }

    const validRoles = ['SALES', 'DELIVERY_AGENT', 'VENDOR', 'CUSTOMER'];
    if (!role || !validRoles.includes(role)) {
      return NextResponse.json(
        { success: false, error: `Invalid role. Must be one of: ${validRoles.join(', ')}` },
        { status: 400 }
      );
    }

    // Strict Vendor Onboarding Compliance Validation
    if (role === 'VENDOR') {
      if (!kennelRegNumber || !kennelRegNumber.trim()) {
        return NextResponse.json(
          { success: false, error: 'Kennel Club / AWBI registration number is mandatory before vendor onboarding.' },
          { status: 400 }
        );
      }
      if (!kennelRegDoc || !kennelRegDoc.trim()) {
        return NextResponse.json(
          { success: false, error: 'Kennel registration certificate document is mandatory before onboarding.' },
          { status: 400 }
        );
      }
      if (!govIdDoc || !govIdDoc.trim()) {
        return NextResponse.json(
          { success: false, error: 'Breeder Government ID proof (Aadhaar/PAN) is mandatory before onboarding.' },
          { status: 400 }
        );
      }
      if (!tradeLicenseDoc || !tradeLicenseDoc.trim()) {
        return NextResponse.json(
          { success: false, error: 'Breeder municipal / AWBI trade license document is mandatory before onboarding.' },
          { status: 400 }
        );
      }
      if (!bankDetailsDoc || !bankDetailsDoc.trim()) {
        return NextResponse.json(
          { success: false, error: 'Bank account proof / canceled cheque is mandatory before onboarding.' },
          { status: 400 }
        );
      }
    }

    const existing = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (existing) {
      return NextResponse.json(
        { success: false, error: `An account with email ${email} already exists.` },
        { status: 400 }
      );
    }

    // Username validation / generation
    let finalUsername = username ? username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') : null;
    if (finalUsername) {
      const existingUsername = await prisma.user.findUnique({ where: { username: finalUsername } });
      if (existingUsername) {
        return NextResponse.json(
          { success: false, error: `Username "${finalUsername}" is already taken.` },
          { status: 400 }
        );
      }
    } else if (role === 'SALES' || role === 'DELIVERY_AGENT' || role === 'ADMIN') {
      finalUsername = email.trim().split('@')[0].toLowerCase().replace(/[^a-z0-9_-]/g, '');
    }

    // Always hash password cleanly using salted scrypt; never persist plaintext passwords
    const initialPassword =
      password && password.trim()
        ? password.trim()
        : `Furora@${Math.floor(1000 + Math.random() * 9000)}`;
    const hashedPassword = await hashPassword(initialPassword);
    const normalizedStaffDocs = normalizeStaffDocs(staffDocs);

    // Auto-generate consistent ID prefix based on role
    const prefixMap: Record<string, string> = {
      ADMIN: 'usr_admin_',
      SALES: 'usr_sales_',
      DELIVERY_AGENT: 'usr_agent_',
      VENDOR: 'usr_vendor_',
      CUSTOMER: 'usr_cust_',
    };
    const prefix = prefixMap[role] || 'usr_';
    const customId = `${prefix}${Date.now().toString(36)}`;

    const newUser = await prisma.user.create({
      data: {
        id: customId,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        username: finalUsername,
        password: hashedPassword,
        tempPassword: null,
        twoFactorEnabled: Boolean(twoFactorEnabled),
        staffDocs: JSON.stringify(normalizedStaffDocs),
        assignedHub: assignedHub ? assignedHub.trim() : null,
        role,
        phone: phone ? phone.trim() : null,
        address: address ? address.trim() : null,
        kennelRegNumber: kennelRegNumber ? kennelRegNumber.trim() : null,
        kennelRegDoc: kennelRegDoc ? kennelRegDoc.trim() : null,
        govIdDoc: govIdDoc ? govIdDoc.trim() : null,
        tradeLicenseDoc: tradeLicenseDoc ? tradeLicenseDoc.trim() : null,
        vetAffiliationDoc: vetAffiliationDoc ? vetAffiliationDoc.trim() : null,
        bankDetailsDoc: bankDetailsDoc ? bankDetailsDoc.trim() : null,
        onboardingStatus: onboardingStatus || 'APPROVED',
      },
    });

    // Save Admin-uploaded Staff/Account Compliance Documents into Document audit table
    for (const sdoc of normalizedStaffDocs) {
      await prisma.document.create({
        data: {
          type: sdoc.category || 'STAFF_ACCOUNT_DOCUMENT',
          visibility: 'ADMIN_ONLY',
          fileName: sdoc.name,
          fileUrl: sdoc.url,
          uploadedById: currentUser.id,
        },
      });
    }

    // Automatically record onboarding documents in Document visibility engine (Admin Only)
    if (role === 'VENDOR') {
      const docsToInsert = [
        { type: 'KENNEL_REGISTRATION_CERTIFICATE', fileName: `Kennel-Reg-${name.trim()}.pdf`, fileUrl: kennelRegDoc },
        { type: 'BREEDER_GOVT_ID', fileName: `Govt-ID-${name.trim()}.pdf`, fileUrl: govIdDoc },
        { type: 'BREEDER_TRADE_LICENSE', fileName: `Trade-License-${name.trim()}.pdf`, fileUrl: tradeLicenseDoc },
        { type: 'VET_AFFILIATION_MOU', fileName: `Vet-Affiliation-${name.trim()}.pdf`, fileUrl: vetAffiliationDoc },
        { type: 'BANK_ACCOUNT_PROOF', fileName: `Bank-Proof-${name.trim()}.pdf`, fileUrl: bankDetailsDoc },
      ];

      for (const d of docsToInsert) {
        if (d.fileUrl) {
          await prisma.document.create({
            data: {
              type: d.type,
              visibility: 'ADMIN_ONLY', // Strict backend visibility protection
              fileName: d.fileName,
              fileUrl: d.fileUrl,
              uploadedById: currentUser.id,
            },
          });
        }
      }
    }

    // Record audit log
    await prisma.auditLog.create({
      data: {
        action: 'CREATE_USER_ACCOUNT',
        userId: currentUser.id,
        metadata: JSON.stringify({
          createdUserId: newUser.id,
          name: newUser.name,
          email: newUser.email,
          role: newUser.role,
          phone: newUser.phone,
          address: newUser.address,
          twoFactorEnabled: newUser.twoFactorEnabled,
          staffDocsCount: normalizedStaffDocs.length,
        }),
      },
    });

    // Dispatch credential welcome email using Email + Password
    let emailSent = false;
    if (sendCredentialsEmail !== false) {
      try {
        const emailResult = await sendStaffAccountCreatedEmail({
          email: newUser.email,
          name: newUser.name,
          role: newUser.role,
          password: initialPassword,
          assignedHub: newUser.assignedHub,
          twoFactorEnabled: newUser.twoFactorEnabled,
          isPasswordReset: false,
        });
        emailSent = Boolean((emailResult as any)?.success);
      } catch (emailErr: any) {
        console.error('[CREATE_USER_EMAIL_ERROR]:', emailErr?.message);
      }
    }

    const { password: _pw, tempPassword: _tpw, ...safeCreatedUser } = newUser as any;

    return NextResponse.json(
      {
        success: true,
        emailSent,
        data: {
          ...safeCreatedUser,
          hasPassword: true,
          isPasswordEncrypted: true,
          parsedStaffDocs: normalizedStaffDocs,
        },
        message: emailSent
          ? `Account for ${newUser.name} created and credentials emailed to ${newUser.email}.`
          : `Account for ${newUser.name} (${newUser.role}) successfully created.`,
      },
      { status: 201 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to create user account' },
      { status: 500 }
    );
  }
}
