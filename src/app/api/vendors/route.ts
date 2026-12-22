import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hashPassword } from '@/lib/password';
import { sendVendorApprovalEmail } from '@/lib/email';
import { generatePasswordProtectedVendorPdf } from '@/lib/vendor-credential-pdf';
import { evaluateBreederCompliance, checkAndSendBreederExpiryAlerts, parseDocReviewStatus } from '@/lib/breeder-compliance';
import {
  normalizeAccountNumber,
  normalizeIfsc,
  validateBankAccountFields,
} from '@/lib/bank-validation';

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
    if (!['ADMIN', 'SALES', 'DELIVERY_AGENT', 'VENDOR'].includes(currentUser.role)) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized to browse breeder directory' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const search = searchParams.get('q');
    const idParam = searchParams.get('id');
    const minimal = searchParams.get('minimal') === 'true';

    const where: any = {
      role: 'VENDOR',
      ...(currentUser.role === 'VENDOR' ? { id: currentUser.id } : {}),
    };

    if (idParam && idParam.trim()) {
      where.id = currentUser.role === 'VENDOR' ? currentUser.id : idParam.trim();
    }

    if (status && status !== 'ALL') {
      where.onboardingStatus = status;
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { name: { contains: q } },
        { email: { contains: q } },
        { phone: { contains: q } },
        { address: { contains: q } },
        { kennelRegNumber: { contains: q } },
        { tradeLicenseNumber: { contains: q } },
      ];
    }

    if (minimal) {
      const vendors = await prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          onboardingStatus: true,
          assignedCategories: true,
          kennelRegExpiry: true,
          kciExpiryDate: true,
          tradeLicenseExpiry: true,
          kennelRegDoc: true,
          tradeLicenseDoc: true,
          otherDocs: true,
        },
      });
      return NextResponse.json({
        success: true,
        data: vendors.map((v: any) => ({
          id: v.id,
          name: v.name,
          email: v.email,
          phone: v.phone,
          onboardingStatus: v.onboardingStatus,
          assignedCategories: v.assignedCategories,
          compliance: evaluateBreederCompliance(v),
        })),
      });
    }

    const vendors = await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            vendorOrders: true,
            vendorPets: true,
            petsCreated: true,
          },
        },
      },
    });

    const sanitizedVendors = vendors.map((v: any) => {
      const {
        password: _pw,
        tempPassword: _tpw,
        bankAccountNumber: _ban,
        bankAccountName: _banm,
        bankIfsc: _bi,
        bankName: _bn,
        bankDetailsDoc: _bdd,
        govIdDoc: _gid,
        ...rest
      } = v;
      const compliance = evaluateBreederCompliance(v);
      const canViewSensitive = currentUser.role === 'ADMIN' || currentUser.id === v.id;
      return {
        ...rest,
        docReviewStatus: parseDocReviewStatus(rest.docReviewStatus),
        ...(canViewSensitive
          ? {
              bankAccountNumber: _ban,
              bankAccountName: _banm,
              bankIfsc: _bi,
              bankName: _bn,
              bankDetailsDoc: _bdd,
              govIdDoc: _gid,
            }
          : {}),
        hasPassword: Boolean(_pw),
        isPasswordEncrypted: Boolean(_pw && String(_pw).startsWith('scrypt$')),
        compliance,
      };
    });

    return NextResponse.json(
      {
        success: true,
        data: sanitizedVendors,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch vendors' },
      { status: 500 }
    );
  }
}

// POST /api/vendors - Direct Admin Onboarding of Vendor
export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser || currentUser.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Only Furora Admins can onboard vendor partners directly' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      name,
      email,
      phone,
      address,
      mapUrl,
      secondaryAddress,
      secondaryMapUrl,
      kennelRegNumber,
      kennelRegExpiry,
      kciExpiryDate,
      tradeLicenseNumber,
      tradeLicenseExpiry,
      kennelRegDoc,
      govIdDoc,
      tradeLicenseDoc,
      vetAffiliationDoc,
      otherDocs,
      bankDetailsDoc,
      bankAccountName,
      bankName,
      bankAccountNumber,
      bankIfsc,
      bankVerifiedConfirmed,
      onboardingStatus = 'APPROVED',
      onboardingNotes,
      assignedCategories = [],
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ success: false, error: 'Kennel / Breeder name is required' }, { status: 400 });
    }
    if (!email || !email.trim()) {
      return NextResponse.json({ success: false, error: 'Email address is required' }, { status: 400 });
    }
    if (!kennelRegNumber || !kennelRegNumber.trim()) {
      return NextResponse.json({ success: false, error: 'AWBI registration number is required' }, { status: 400 });
    }
    if (!kennelRegDoc || !govIdDoc || !tradeLicenseDoc || !bankDetailsDoc) {
      return NextResponse.json(
        { success: false, error: 'Kennel registration, government ID, trade license, and bank proof documents are mandatory before vendor onboarding' },
        { status: 400 }
      );
    }

    const hasBankNumberOrIfsc = Boolean(
      (bankAccountNumber && String(bankAccountNumber).trim()) ||
        (bankIfsc && String(bankIfsc).trim())
    );
    if (hasBankNumberOrIfsc) {
      const bankCheck = validateBankAccountFields({
        bankAccountNumber,
        bankIfsc,
        requireConfirm: false,
      });
      if (!bankCheck.valid) {
        return NextResponse.json(
          { success: false, error: bankCheck.error || 'Invalid bank account details' },
          { status: 400 }
        );
      }
    }

    const cleanBankAccountNumber = bankAccountNumber ? normalizeAccountNumber(bankAccountNumber) : null;
    const cleanBankIfsc = bankIfsc ? normalizeIfsc(bankIfsc) : null;
    const markBankVerified = Boolean(bankVerifiedConfirmed === true);

    const existing = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (existing) {
      return NextResponse.json(
        { success: false, error: `An account with email ${email} already exists.` },
        { status: 400 }
      );
    }

    const customId = `usr_vendor_${Date.now().toString(36)}`;
    const baseUsername = name.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
    const phoneDigits = (phone ? phone.trim() : '').replace(/[^0-9]/g, '');
    const phoneSuffix = phoneDigits.slice(-4) || '2026';
    const randTag = Date.now().toString(36).slice(-3);
    const vendorUsername = `${baseUsername.slice(0, 10)}_${phoneSuffix}_${randTag}`;
    const randDigits = Math.floor(1000 + Math.random() * 9000);
    const vendorTempPassword = `Furora@${randDigits}`;
    const hashedVendorPassword = await hashPassword(vendorTempPassword);

    const newVendor = await prisma.user.create({
      data: {
        id: customId,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        username: vendorUsername,
        password: hashedVendorPassword,
        tempPassword: null,
        role: 'VENDOR',
        phone: phone ? phone.trim() : null,
        address: address ? address.trim() : null,
        mapUrl: mapUrl ? mapUrl.trim() : null,
        secondaryAddress: secondaryAddress ? secondaryAddress.trim() : null,
        secondaryMapUrl: secondaryMapUrl ? secondaryMapUrl.trim() : null,
        kennelRegNumber: kennelRegNumber.trim(),
        kennelRegExpiry: kennelRegExpiry ? new Date(kennelRegExpiry) : null,
        kciExpiryDate: kciExpiryDate ? new Date(kciExpiryDate) : null,
        tradeLicenseNumber: tradeLicenseNumber ? String(tradeLicenseNumber).trim() : null,
        tradeLicenseExpiry: tradeLicenseExpiry ? new Date(tradeLicenseExpiry) : null,
        kennelRegDoc: kennelRegDoc.trim(),
        govIdDoc: govIdDoc.trim(),
        tradeLicenseDoc: tradeLicenseDoc.trim(),
        vetAffiliationDoc: vetAffiliationDoc ? vetAffiliationDoc.trim() : null,
        otherDocs: Array.isArray(otherDocs) ? JSON.stringify(otherDocs) : (otherDocs || '[]'),
        bankDetailsDoc: bankDetailsDoc.trim(),
        bankAccountName: bankAccountName ? bankAccountName.trim() : name.trim(),
        bankName: bankName ? bankName.trim() : null,
        bankAccountNumber: cleanBankAccountNumber,
        bankIfsc: cleanBankIfsc,
        bankVerified: markBankVerified,
        bankVerifiedAt: markBankVerified ? new Date() : null,
        bankVerifiedBy: markBankVerified ? currentUser.id : null,
        onboardingStatus,
        onboardingNotes: onboardingNotes || null,
        assignedCategories: Array.isArray(assignedCategories) ? JSON.stringify(assignedCategories) : String(assignedCategories || '[]'),
      },
    });

    // Insert compliance documents into Document table with ADMIN_ONLY visibility
    const docsToInsert = [
      { type: 'KENNEL_REGISTRATION_CERTIFICATE', fileName: `Kennel-Reg-${name.trim()}.pdf`, fileUrl: kennelRegDoc },
      { type: 'BREEDER_GOVT_ID', fileName: `Govt-ID-${name.trim()}.pdf`, fileUrl: govIdDoc },
      { type: 'BREEDER_TRADE_LICENSE', fileName: `Trade-License-${name.trim()}.pdf`, fileUrl: tradeLicenseDoc },
      ...(vetAffiliationDoc ? [{ type: 'VET_AFFILIATION_MOU', fileName: `Vet-Affiliation-${name.trim()}.pdf`, fileUrl: vetAffiliationDoc }] : []),
      { type: 'BANK_ACCOUNT_PROOF', fileName: `Bank-Proof-${name.trim()}.pdf`, fileUrl: bankDetailsDoc },
    ];

    for (const d of docsToInsert) {
      await prisma.document.create({
        data: {
          type: d.type,
          visibility: 'ADMIN_ONLY',
          fileName: d.fileName,
          fileUrl: d.fileUrl,
          uploadedById: currentUser.id,
        },
      });
    }

    await prisma.auditLog.create({
      data: {
        action: 'VENDOR_ONBOARDED_ADMIN',
        userId: currentUser.id,
        metadata: JSON.stringify({
          vendorId: newVendor.id,
          name: newVendor.name,
          kennelRegNumber: newVendor.kennelRegNumber,
          onboardingStatus: newVendor.onboardingStatus,
        }),
      },
    });

    if (onboardingStatus === 'APPROVED') {
      const cleanPhone = (newVendor.phone || '').replace(/[^0-9]/g, '').slice(-10) || '1234567890';
      const pdfPassword = cleanPhone;

      try {
        const pdfBuffer = await generatePasswordProtectedVendorPdf({
          vendorName: newVendor.name,
          email: newVendor.email,
          phone: newVendor.phone || cleanPhone,
          kennelRegNumber: newVendor.kennelRegNumber,
          address: newVendor.address,
          username: newVendor.email,
          tempPassword: vendorTempPassword,
          loginUrl: 'https://breeder.furora.in/vendor',
          pdfPassword,
        });

        await sendVendorApprovalEmail({
          vendorEmail: newVendor.email,
          vendorName: newVendor.name,
          phone: newVendor.phone,
          username: newVendor.email,
          tempPassword: vendorTempPassword,
          loginUrl: 'https://breeder.furora.in/vendor',
          attachmentBuffer: pdfBuffer,
          pdfPassword,
        });
        console.log(`[ONBOARDING] Dispatched password-protected credentials PDF to ${newVendor.email}`);
      } catch (err: any) {
        console.error('Failed to dispatch vendor onboarding approval email with PDF:', err.message);
      }
    }

    const { password: _pw, tempPassword: _tpw, ...safeVendor } = newVendor as any;

    return NextResponse.json(
      {
        success: true,
        data: {
          ...safeVendor,
          hasPassword: true,
          isPasswordEncrypted: true,
        },
        message: `Vendor ${newVendor.name} successfully onboarded.`,
      },
      { status: 201 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to onboard vendor' },
      { status: 500 }
    );
  }
}
