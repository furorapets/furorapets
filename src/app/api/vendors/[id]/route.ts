import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { sendVendorApprovalEmail, sendVendorDocumentUpdateEmail } from '@/lib/email';
import { generatePasswordProtectedVendorPdf } from '@/lib/vendor-credential-pdf';
import { hashPassword } from '@/lib/password';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const vendor = await prisma.user.findUnique({
      where: { id },
      include: {
        vendorOrders: {
          select: {
            id: true,
            status: true,
            createdAt: true,
            procurementCost: true,
            pet: {
              select: {
                id: true,
                petId: true,
                breed: { select: { name: true } },
              },
            },
          },
        },
        vendorPets: {
          select: {
            id: true,
            petId: true,
            status: true,
            breed: { select: { name: true } },
            category: { select: { name: true } },
          },
        },
      },
    });

    if (!vendor || vendor.role !== 'VENDOR') {
      return NextResponse.json({ success: false, error: 'Vendor partner not found' }, { status: 404 });
    }

    const { password: _pw, tempPassword: _tpw, ...safeVendor } = vendor as any;
    return NextResponse.json({ success: true, data: safeVendor });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch vendor' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser || currentUser.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Only Furora Admins can verify or update vendor status' },
        { status: 403 }
      );
    }

    const { id } = await params;
    const body = await req.json();
    const {
      action,
      onboardingStatus,
      onboardingNotes,
      name,
      email,
      username,
      password,
      phone,
      address,
      mapUrl,
      secondaryAddress,
      secondaryMapUrl,
      kennelRegNumber,
      kennelRegExpiry,
      kennelRegDoc,
      govIdDoc,
      tradeLicenseDoc,
      vetAffiliationDoc,
      bankDetailsDoc,
      bankAccountName,
      bankAccountNumber,
      bankIfsc,
      bankName,
      otherDocs,
      assignedCategories,
    } = body;

    const vendor = await prisma.user.findUnique({
      where: { id },
    });

    if (!vendor || vendor.role !== 'VENDOR') {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
    }

    // Check email / username uniqueness if Admin is overwriting them
    let cleanEmail: string | undefined;
    if (email !== undefined && email.trim().toLowerCase() !== vendor.email.toLowerCase()) {
      cleanEmail = email.trim().toLowerCase();
      const takenEmail = await prisma.user.findUnique({ where: { email: cleanEmail } });
      if (takenEmail && takenEmail.id !== id) {
        return NextResponse.json(
          { success: false, error: `Email "${cleanEmail}" is already in use by another account.` },
          { status: 400 }
        );
      }
    }

    let cleanUsername: string | undefined;
    if (username !== undefined && username.trim()) {
      const formattedUsername = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (formattedUsername && formattedUsername !== vendor.username) {
        const takenUsername = await prisma.user.findUnique({ where: { username: formattedUsername } });
        if (takenUsername && takenUsername.id !== id) {
          return NextResponse.json(
            { success: false, error: `Username "${formattedUsername}" is already taken.` },
            { status: 400 }
          );
        }
      }
      cleanUsername = formattedUsername;
    }

    let newStatus = vendor.onboardingStatus;
    let updatedNotes = onboardingNotes !== undefined ? onboardingNotes : vendor.onboardingNotes;

    // Prepare credentials if approving
    const baseUsername = (vendor.name || name || 'breeder')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    const phoneDigits = (vendor.phone || phone || '').replace(/[^0-9]/g, '');
    const phoneSuffix = phoneDigits.slice(-4) || '2026';
    let candidateUsername = cleanUsername || vendor.username;
    if (!candidateUsername) {
      const randTag = Date.now().toString(36).slice(-3);
      candidateUsername = `${baseUsername.slice(0, 10)}_${phoneSuffix}_${randTag}`;
      const existingUser = await prisma.user.findUnique({ where: { username: candidateUsername } });
      if (existingUser) {
        candidateUsername = `${baseUsername.slice(0, 8)}_${phoneSuffix}_${Math.random().toString(36).slice(-4)}`;
      }
    }
    const randDigits = Math.floor(1000 + Math.random() * 9000);
    const hasExistingEncryptedPassword = Boolean(vendor.password && vendor.password.startsWith('scrypt$'));
    const explicitPassword = password?.trim() || null;
    const generatedTempPassword =
      explicitPassword || (!hasExistingEncryptedPassword ? `Furora@${randDigits}` : null);
    const emailPasswordDisplay =
      generatedTempPassword || 'Your registered password (already set by you during onboarding)';

    if (action === 'APPROVE') {
      newStatus = 'APPROVED';
      updatedNotes = onboardingNotes || null;
    } else if (action === 'REQUEST_CHANGES') {
      if (!onboardingNotes || !onboardingNotes.trim()) {
        return NextResponse.json(
          { success: false, error: 'Please provide clear feedback/notes on what documents or details need correction' },
          { status: 400 }
        );
      }
      newStatus = 'CHANGES_REQUESTED';
      updatedNotes = onboardingNotes.trim();
    } else if (action === 'REJECT') {
      newStatus = 'REJECTED';
      updatedNotes = onboardingNotes?.trim() || 'Application does not meet Furora ethical breeder compliance guidelines';
    } else if (onboardingStatus) {
      newStatus = onboardingStatus;
    }

    const assignedCategoriesData =
      assignedCategories !== undefined
        ? Array.isArray(assignedCategories)
          ? JSON.stringify(assignedCategories)
          : String(assignedCategories)
        : undefined;

    const parsedExpiry = kennelRegExpiry !== undefined ? (kennelRegExpiry ? new Date(kennelRegExpiry) : null) : undefined;
    const stringifiedOtherDocs =
      otherDocs !== undefined
        ? typeof otherDocs === 'string'
          ? otherDocs
          : JSON.stringify(otherDocs)
        : undefined;

    const passwordHashUpdate = explicitPassword
      ? {
          password: await hashPassword(explicitPassword),
          tempPassword: null,
        }
      : {};

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(action && ['APPROVE', 'REQUEST_CHANGES', 'REJECT'].includes(action)
          ? { onboardingStatus: newStatus }
          : onboardingStatus
          ? { onboardingStatus: newStatus }
          : {}),
        ...(action === 'APPROVE' && generatedTempPassword
          ? {
              username: candidateUsername,
              password: await hashPassword(generatedTempPassword),
              tempPassword: null,
            }
          : action === 'APPROVE'
          ? { username: candidateUsername, tempPassword: null }
          : {}),
        ...(!action && cleanUsername ? { username: cleanUsername } : {}),
        ...(!action ? passwordHashUpdate : {}),
        ...(cleanEmail ? { email: cleanEmail } : {}),
        ...(updatedNotes !== undefined ? { onboardingNotes: updatedNotes || null } : {}),
        ...(name !== undefined && name.trim() ? { name: name.trim() } : {}),
        ...(phone !== undefined ? { phone: phone ? phone.trim() : null } : {}),
        ...(address !== undefined ? { address: address ? address.trim() : null } : {}),
        ...(mapUrl !== undefined ? { mapUrl: mapUrl ? mapUrl.trim() : null } : {}),
        ...(secondaryAddress !== undefined ? { secondaryAddress: secondaryAddress ? secondaryAddress.trim() : null } : {}),
        ...(secondaryMapUrl !== undefined ? { secondaryMapUrl: secondaryMapUrl ? secondaryMapUrl.trim() : null } : {}),
        ...(kennelRegNumber !== undefined ? { kennelRegNumber: kennelRegNumber ? kennelRegNumber.trim() : null } : {}),
        ...(parsedExpiry !== undefined ? { kennelRegExpiry: parsedExpiry } : {}),
        ...(kennelRegDoc !== undefined ? { kennelRegDoc: kennelRegDoc ? kennelRegDoc.trim() : null } : {}),
        ...(govIdDoc !== undefined ? { govIdDoc: govIdDoc ? govIdDoc.trim() : null } : {}),
        ...(tradeLicenseDoc !== undefined ? { tradeLicenseDoc: tradeLicenseDoc ? tradeLicenseDoc.trim() : null } : {}),
        ...(vetAffiliationDoc !== undefined ? { vetAffiliationDoc: vetAffiliationDoc ? vetAffiliationDoc.trim() : null } : {}),
        ...(bankDetailsDoc !== undefined ? { bankDetailsDoc: bankDetailsDoc ? bankDetailsDoc.trim() : null } : {}),
        ...(bankAccountName !== undefined ? { bankAccountName: bankAccountName ? bankAccountName.trim() : null } : {}),
        ...(bankAccountNumber !== undefined ? { bankAccountNumber: bankAccountNumber ? bankAccountNumber.trim() : null } : {}),
        ...(bankIfsc !== undefined ? { bankIfsc: bankIfsc ? bankIfsc.trim().toUpperCase() : null } : {}),
        ...(bankName !== undefined ? { bankName: bankName ? bankName.trim() : null } : {}),
        ...(stringifiedOtherDocs !== undefined ? { otherDocs: stringifiedOtherDocs } : {}),
        ...(assignedCategoriesData !== undefined ? { assignedCategories: assignedCategoriesData } : {}),
      },
    });

    await prisma.auditLog.create({
      data: {
        action: `VENDOR_${action || 'UPDATED'}`,
        userId: currentUser.id,
        metadata: JSON.stringify({
          vendorId: vendor.id,
          vendorName: vendor.name,
          previousStatus: vendor.onboardingStatus,
          newStatus: updated.onboardingStatus,
          notes: updatedNotes,
        }),
      },
    });

    // Send email notification via Hostinger SMTP (properly awaited to prevent serverless drop)
    if (action === 'APPROVE') {
      const cleanPhone = (updated.phone || '').replace(/[^0-9]/g, '').slice(-10) || '1234567890';
      const pdfPassword = cleanPhone;

      try {
        let pdfBuffer: Buffer | undefined;
        try {
          pdfBuffer = await generatePasswordProtectedVendorPdf({
            vendorName: updated.name,
            email: updated.email,
            phone: updated.phone || cleanPhone,
            kennelRegNumber: updated.kennelRegNumber,
            address: updated.address,
            username: updated.email,
            tempPassword: emailPasswordDisplay,
            loginUrl: 'https://breeder.furora.in/vendor',
            pdfPassword,
          });
        } catch (pdfErr: any) {
          console.warn('[APPROVAL] PDF generation skipped/fallback:', pdfErr.message);
        }

        await sendVendorApprovalEmail({
          vendorEmail: updated.email,
          vendorName: updated.name,
          phone: updated.phone,
          username: updated.email,
          tempPassword: emailPasswordDisplay,
          loginUrl: 'https://breeder.furora.in/vendor',
          attachmentBuffer: pdfBuffer,
          pdfPassword,
        });
        console.log(`[APPROVAL] Dispatched approval email with credentials to ${updated.email}`);
      } catch (err: any) {
        console.error('Failed to dispatch vendor approval email:', err.message);
      }
    } else if (action === 'REQUEST_CHANGES') {
      try {
        await sendVendorDocumentUpdateEmail(vendor.email, vendor.name, updatedNotes || '');
        console.log(`[REQUEST_CHANGES] Dispatched update email to ${vendor.email}`);
      } catch (err: any) {
        console.error('Failed to dispatch vendor document update email:', err.message);
      }
    }

    return NextResponse.json({
      success: true,
      data: updated,
      message: `Vendor status updated to ${newStatus}`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to update vendor' },
      { status: 500 }
    );
  }
}
