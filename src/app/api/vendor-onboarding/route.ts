import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser, getOnboardingVendorId } from '@/lib/auth';
import { sendVendorWelcomeEmail, sendAdminNewBreederSubmissionEmail } from '@/lib/email';
import { hashPassword } from '@/lib/password';
import { checkPublicSubmissionRateLimit, checkRateLimit } from '@/lib/rate-limiter';
import { getActiveAdminEmails, parseDocReviewStatus, getOtherDocKey } from '@/lib/breeder-compliance';
import {
  normalizeAccountNumber,
  normalizeIfsc,
  validateBankAccountFields,
} from '@/lib/bank-validation';

function stripVendorSecrets(partner: any) {
  if (!partner) return partner;
  const {
    password: _pw,
    tempPassword: _tpw,
    bankAccountNumber: _ban,
    bankIfsc: _bi,
    bankDetailsDoc: _bdd,
    govIdDoc: _gid,
    staffDocs: _sd,
    certAlertLog: _cal,
    ...safe
  } = partner;
  return safe;
}

function stripSensitiveAuthFields(partner: any) {
  if (!partner) return partner;
  const {
    password: _pw,
    tempPassword: _tpw,
    staffDocs: _sd,
    certAlertLog: _cal,
    ...safe
  } = partner;
  return safe;
}

function parseOptionalDate(input: unknown): Date | null | undefined {
  if (input === undefined) return undefined;
  if (input === null || input === '') return null;
  const parsed = new Date(String(input));
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export const dynamic = 'force-dynamic';

// GET /api/vendor-onboarding?email=...&phone=...
// Allows partner applicants to check their verification status or resume an existing application
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email');
    const phone = searchParams.get('phone');

    if (!email && !phone) {
      return NextResponse.json({ success: false, error: 'Email or phone parameter is required' }, { status: 400 });
    }

    const currentUser = await getCurrentUser(req);
    const onboardingVendorId = getOnboardingVendorId(req);
    const whereClause: any = {};
    if (email && email.trim()) {
      whereClause.email = email.trim().toLowerCase();
    } else if (phone && phone.trim()) {
      whereClause.phone = phone.trim();
    }

    const partner = await prisma.user.findFirst({
      where: {
        ...whereClause,
        role: 'VENDOR',
      },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        phone: true,
        address: true,
        mapUrl: true,
        secondaryAddress: true,
        secondaryMapUrl: true,
        role: true,
        kennelRegNumber: true,
        kennelRegExpiry: true,
        kciExpiryDate: true,
        tradeLicenseNumber: true,
        tradeLicenseExpiry: true,
        kennelRegDoc: true,
        govIdDoc: true,
        tradeLicenseDoc: true,
        vetAffiliationDoc: true,
        otherDocs: true,
        bankDetailsDoc: true,
        bankAccountName: true,
        bankAccountNumber: true,
        bankIfsc: true,
        bankName: true,
        bankVerified: true,
        bankVerifiedAt: true,
        onboardingStatus: true,
        onboardingNotes: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!partner) {
      return NextResponse.json(
        { success: false, error: 'No partner account found for these details' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const canViewFullProfile = Boolean(
      (currentUser && (currentUser.role === 'ADMIN' || currentUser.id === partner.id)) ||
        (onboardingVendorId && onboardingVendorId === partner.id)
    );

    if (!canViewFullProfile) {
      return NextResponse.json(
        {
          success: true,
          data: {
            id: partner.id,
            name: partner.name,
            onboardingStatus: partner.onboardingStatus,
            onboardingNotes: partner.onboardingNotes,
            kennelRegNumber: partner.kennelRegNumber,
            createdAt: partner.createdAt,
            updatedAt: partner.updatedAt,
          },
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      { success: true, data: partner },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to check status' },
      { status: 500 }
    );
  }
}

// POST /api/vendor-onboarding
// 1. Initial quick registration with mobile, email, username & password
// 2. Full compliance submission & re-submission
export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const currentUser = await getCurrentUser(req);
    const onboardingVendorId = getOnboardingVendorId(req);
    const body = await req.json();
    const {
      action = 'SUBMIT_APPLICATION',
      name,
      username,
      password,
      email,
      phone,
      address,
      city,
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
      bankAccountNumber,
      confirmAccountNumber,
      bankIfsc,
      bankName,
    } = body;

    if (action === 'SAVE_DRAFT') {
      const draftRate = checkRateLimit(`vendor_draft:${onboardingVendorId || currentUser?.id || ip}`, 180, 15 * 60 * 1000);
      if (!draftRate.allowed) {
        return NextResponse.json(
          { success: false, error: `Too many draft saves. Retry in ${draftRate.retryAfterSeconds}s.` },
          { status: 429 }
        );
      }
    } else if (onboardingVendorId || currentUser) {
      const verifiedRate = checkRateLimit(`vendor_submit:${onboardingVendorId || currentUser?.id || ip}`, 30, 60 * 60 * 1000);
      if (!verifiedRate.allowed) {
        return NextResponse.json(
          { success: false, error: `Too many onboarding submissions. Retry in ${verifiedRate.retryAfterSeconds}s.` },
          { status: 429 }
        );
      }
    } else {
      const rate = checkPublicSubmissionRateLimit(`vendor_onboard:${ip}`);
      if (!rate.allowed) {
        return NextResponse.json(
          { success: false, error: `Too many onboarding submissions. Retry in ${rate.retryAfterSeconds}s.` },
          { status: 429 }
        );
      }
    }

    if (!email || !email.trim()) {
      return NextResponse.json({ success: false, error: 'Contact email address is required' }, { status: 400 });
    }

    const cleanEmail = email.trim().toLowerCase();

    // Check unique email
    const existingEmailUser = await prisma.user.findFirst({
      where: { email: cleanEmail },
    });

    const cleanPhone = (phone ? String(phone).trim() : '') || (action === 'SAVE_DRAFT' ? (existingEmailUser?.phone || '') : '');
    if (!cleanPhone && action !== 'SAVE_DRAFT') {
      return NextResponse.json({ success: false, error: 'Contact phone number is required' }, { status: 400 });
    }

    const cleanUsername = username ? username.trim().toLowerCase() : null;
    const cleanAddr = typeof address === 'string' ? address.trim() : '';
    const cleanCity = typeof city === 'string' ? city.trim() : '';
    const formattedAddress = cleanCity
      ? cleanAddr && !cleanAddr.toLowerCase().includes(cleanCity.toLowerCase())
        ? `${cleanAddr}, ${cleanCity}`
        : cleanAddr || cleanCity
      : cleanAddr;

    // Check phone uniqueness strictly among VENDOR partner accounts (excluding this same email account)
    // so customer accounts sharing the same phone number never block breeder onboarding.
    if (cleanPhone) {
      const existingPhoneUser = await prisma.user.findFirst({
        where: {
          phone: cleanPhone,
          role: 'VENDOR',
          ...(existingEmailUser ? { NOT: { id: existingEmailUser.id } } : {}),
        },
      });

      if (existingPhoneUser) {
        return NextResponse.json(
          {
            success: false,
            error: 'An account with this phone number already exists under a different email. Each partner account must have a unique phone and email.',
          },
          { status: 400 }
        );
      }
    }

    // Check unique username if provided
    if (cleanUsername) {
      const existingUsernameUser = await prisma.user.findFirst({
        where: {
          username: cleanUsername,
          ...(existingEmailUser ? { NOT: { id: existingEmailUser.id } } : {}),
        },
      });
      if (existingUsernameUser) {
        return NextResponse.json(
          { success: false, error: 'This username is already taken. Please choose another username.' },
          { status: 400 }
        );
      }
    }

    const existing = existingEmailUser;
    const isVerifiedOwnerOrAdmin = Boolean(
      existing &&
        ((currentUser && (currentUser.role === 'ADMIN' || currentUser.id === existing.id)) ||
          (onboardingVendorId && onboardingVendorId === existing.id))
    );

    // --- CASE 0: SAVE DRAFT PROGRESS (Auto-save in Wizard Steps 1 & 2) ---
    if (action === 'SAVE_DRAFT') {
      if (!existing || !isVerifiedOwnerOrAdmin) {
        return NextResponse.json(
          { success: false, error: 'Please verify your Email OTP or sign in before saving draft changes.' },
          { status: 401 }
        );
      }
      if (existing.role !== 'VENDOR') {
        return NextResponse.json(
          { success: false, error: 'An account with this email already exists under another role.' },
          { status: 400 }
        );
      }
      if (existing.onboardingStatus === 'APPROVED') {
        return NextResponse.json(
          { success: false, error: 'Approved partner accounts cannot be modified via onboarding draft save.', isApproved: true },
          { status: 400 }
        );
      }

      const draftExpiry = parseOptionalDate(kennelRegExpiry);
      const draftKciExpiry = parseOptionalDate(kciExpiryDate);
      const draftTradeExpiry = parseOptionalDate(tradeLicenseExpiry);
      const draftOtherDocs =
        otherDocs !== undefined
          ? typeof otherDocs === 'string'
            ? otherDocs
            : JSON.stringify(otherDocs)
          : undefined;

      const savedDraft = await prisma.user.update({
        where: { id: existing.id },
        data: {
          ...(name && name.trim() ? { name: name.trim() } : {}),
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          ...(address !== undefined || city !== undefined ? { address: formattedAddress || existing.address } : {}),
          ...(mapUrl !== undefined ? { mapUrl: mapUrl ? String(mapUrl).trim() : null } : {}),
          ...(secondaryAddress !== undefined ? { secondaryAddress: secondaryAddress ? String(secondaryAddress).trim() : null } : {}),
          ...(secondaryMapUrl !== undefined ? { secondaryMapUrl: secondaryMapUrl ? String(secondaryMapUrl).trim() : null } : {}),
          ...(kennelRegNumber !== undefined ? { kennelRegNumber: kennelRegNumber ? String(kennelRegNumber).trim() : null } : {}),
          ...(draftExpiry !== undefined ? { kennelRegExpiry: draftExpiry } : {}),
          ...(draftKciExpiry !== undefined ? { kciExpiryDate: draftKciExpiry } : {}),
          ...(tradeLicenseNumber !== undefined ? { tradeLicenseNumber: tradeLicenseNumber ? String(tradeLicenseNumber).trim() : null } : {}),
          ...(draftTradeExpiry !== undefined ? { tradeLicenseExpiry: draftTradeExpiry } : {}),
          ...(kennelRegDoc !== undefined ? { kennelRegDoc: kennelRegDoc ? String(kennelRegDoc).trim() : null } : {}),
          ...(govIdDoc !== undefined ? { govIdDoc: govIdDoc ? String(govIdDoc).trim() : null } : {}),
          ...(tradeLicenseDoc !== undefined ? { tradeLicenseDoc: tradeLicenseDoc ? String(tradeLicenseDoc).trim() : null } : {}),
          ...(vetAffiliationDoc !== undefined ? { vetAffiliationDoc: vetAffiliationDoc ? String(vetAffiliationDoc).trim() : null } : {}),
          ...(draftOtherDocs !== undefined ? { otherDocs: draftOtherDocs } : {}),
          ...(bankDetailsDoc !== undefined ? { bankDetailsDoc: bankDetailsDoc ? String(bankDetailsDoc).trim() : null } : {}),
          ...(bankAccountName !== undefined ? { bankAccountName: bankAccountName ? String(bankAccountName).trim() : null } : {}),
          ...(bankAccountNumber !== undefined ? { bankAccountNumber: bankAccountNumber ? String(bankAccountNumber).trim() : null } : {}),
          ...(bankIfsc !== undefined ? { bankIfsc: bankIfsc ? String(bankIfsc).trim().toUpperCase() : null } : {}),
          ...(bankName !== undefined ? { bankName: bankName ? String(bankName).trim() : null } : {}),
        },
      });

      return NextResponse.json({
        success: true,
        isDraftSave: true,
        data: stripSensitiveAuthFields(savedDraft),
        message: 'Onboarding draft saved.',
      });
    }

    // --- CASE A: QUICK REGISTRATION (Step 1 on Landing Page) ---
    if (action === 'QUICK_REGISTER') {
      if (!name || !name.trim()) {
        return NextResponse.json({ success: false, error: 'Kennel / Breeder name is required' }, { status: 400 });
      }

      let hashedPassword: string | null = null;
      if (password && password.trim()) {
        hashedPassword = await hashPassword(password.trim());
      }

      if (existing) {
        if (existing.role !== 'VENDOR') {
          return NextResponse.json(
            { success: false, error: 'An account with this email already exists under another role.' },
            { status: 400 }
          );
        }

        if (existing.onboardingStatus === 'APPROVED') {
          return NextResponse.json({
            success: true,
            isApproved: true,
            data: stripVendorSecrets(existing),
            message: 'Your kennel is already approved! You can log in directly to your vendor dashboard.',
          });
        }

        const allowPasswordWrite = !existing.password || (currentUser && (currentUser.role === 'ADMIN' || currentUser.id === existing.id));

        // Update existing draft (only update password if unset or authenticated owner/admin)
        const updatedDraft = await prisma.user.update({
          where: { id: existing.id },
          data: {
            name: name.trim(),
            phone: cleanPhone,
            ...(cleanUsername && !existing.username ? { username: cleanUsername } : {}),
            ...(hashedPassword && allowPasswordWrite ? { password: hashedPassword, tempPassword: null } : {}),
            address: formattedAddress || existing.address,
            mapUrl: mapUrl ? mapUrl.trim() : existing.mapUrl,
            secondaryAddress: secondaryAddress ? secondaryAddress.trim() : existing.secondaryAddress,
            secondaryMapUrl: secondaryMapUrl ? secondaryMapUrl.trim() : existing.secondaryMapUrl,
          },
        });

        return NextResponse.json({
          success: true,
          isExisting: true,
          data: stripVendorSecrets(updatedDraft),
          message: 'Welcome back! Please continue filling your kennel onboarding details.',
        });
      }

      // Create new draft partner user
      const customId = `usr_partner_${Date.now().toString(36)}`;
      const newPartner = await prisma.user.create({
        data: {
          id: customId,
          name: name.trim(),
          email: cleanEmail,
          phone: cleanPhone,
          username: cleanUsername,
          password: hashedPassword,
          tempPassword: null,
          address: formattedAddress || null,
          mapUrl: mapUrl ? mapUrl.trim() : null,
          secondaryAddress: secondaryAddress ? secondaryAddress.trim() : null,
          secondaryMapUrl: secondaryMapUrl ? secondaryMapUrl.trim() : null,
          role: 'VENDOR',
          onboardingStatus: 'DRAFT',
          onboardingNotes: null,
        },
      });

      await prisma.auditLog.create({
        data: {
          action: 'PARTNER_QUICK_REGISTERED',
          userId: newPartner.id,
          metadata: JSON.stringify({
            vendorId: newPartner.id,
            name: newPartner.name,
            email: newPartner.email,
            phone: newPartner.phone,
            username: newPartner.username,
          }),
        },
      });

      // Send Welcome Email (await inside serverless handler so execution isn't cut short)
      await sendVendorWelcomeEmail(newPartner.email, newPartner.name).catch((err) =>
        console.error('Failed to dispatch welcome email:', err.message)
      );

      return NextResponse.json({
        success: true,
        isNew: true,
        data: stripVendorSecrets(newPartner),
        message: 'Account registered successfully! Now please submit your compliance documents to activate your dashboard.',
      });
    }

    // --- CASE B: FULL COMPLIANCE SUBMISSION (Wizard completion) ---
    if (!name || !name.trim()) {
      return NextResponse.json({ success: false, error: 'Breeder / Facility name is required' }, { status: 400 });
    }
    if (!formattedAddress) {
      return NextResponse.json({ success: false, error: 'Facility location address is required' }, { status: 400 });
    }
    if (!kennelRegNumber || !kennelRegNumber.trim()) {
      return NextResponse.json({ success: false, error: 'AWBI registration number is required' }, { status: 400 });
    }
    // Mandatory documents check: vetAffiliationDoc is now optional!
    if (!kennelRegDoc || !govIdDoc || !tradeLicenseDoc || !bankDetailsDoc) {
      return NextResponse.json(
        { success: false, error: 'Kennel registration, government ID, trade license, and bank proof documents are mandatory.' },
        { status: 400 }
      );
    }

    // Strict bank format validation whenever account number or IFSC is supplied on final submission
    const hasSubmittedBankAccount = Boolean(
      (bankAccountNumber && String(bankAccountNumber).trim()) ||
      (bankIfsc && String(bankIfsc).trim())
    );
    if (hasSubmittedBankAccount) {
      const bankCheck = validateBankAccountFields({
        bankAccountNumber: bankAccountNumber ? String(bankAccountNumber) : '',
        confirmAccountNumber: confirmAccountNumber !== undefined ? String(confirmAccountNumber) : undefined,
        bankIfsc: bankIfsc ? String(bankIfsc) : '',
        requireConfirm: confirmAccountNumber !== undefined,
      });
      if (!bankCheck.valid) {
        return NextResponse.json(
          { success: false, error: bankCheck.error || 'Invalid bank account or IFSC details.' },
          { status: 400 }
        );
      }
    }
    const cleanSubmittedAcc = bankAccountNumber ? normalizeAccountNumber(String(bankAccountNumber)) : null;
    const cleanSubmittedIfsc = bankIfsc ? normalizeIfsc(String(bankIfsc)) : null;

    const parsedExpiry = kennelRegExpiry ? new Date(kennelRegExpiry) : null;
    const parsedKciExpiry = kciExpiryDate ? new Date(kciExpiryDate) : null;
    const parsedTradeLicenseExpiry = tradeLicenseExpiry ? new Date(tradeLicenseExpiry) : null;
    const stringifiedOtherDocs = otherDocs
      ? (typeof otherDocs === 'string' ? otherDocs : JSON.stringify(otherDocs))
      : null;

    let hashedPassword: string | null = null;
    if (password && password.trim()) {
      hashedPassword = await hashPassword(password.trim());
    }

    if (existing) {
      if (existing.role !== 'VENDOR') {
        return NextResponse.json(
          { success: false, error: 'An account with this email already exists under another role.' },
          { status: 400 }
        );
      }

      if (existing.onboardingStatus === 'APPROVED') {
        return NextResponse.json(
          {
            success: false,
            error: 'This partner facility is already approved and active. You can log in directly to your vendor dashboard.',
            isApproved: true,
          },
          { status: 400 }
        );
      }

      const allowCaseBPasswordWrite =
        !existing.password || (currentUser && (currentUser.role === 'ADMIN' || currentUser.id === existing.id));

      const nextAcc = cleanSubmittedAcc || existing.bankAccountNumber || null;
      const nextIfsc = cleanSubmittedIfsc || existing.bankIfsc || null;
      const bankDetailsChanged =
        (cleanSubmittedAcc && cleanSubmittedAcc !== existing.bankAccountNumber) ||
        (cleanSubmittedIfsc && cleanSubmittedIfsc !== existing.bankIfsc) ||
        (bankAccountName && bankAccountName.trim() !== existing.bankAccountName) ||
        (bankDetailsDoc.trim() !== existing.bankDetailsDoc);

      // Update existing record
      const nextReviewMap = parseDocReviewStatus((existing as any).docReviewStatus);
      const resubNowIso = new Date().toISOString();
      const markPendingIfChangedOrFlagged = (key: string, prevUrl: string | null | undefined, nextUrl: string | null | undefined) => {
        const changed = (nextUrl || '').trim() !== (prevUrl || '').trim();
        if (changed && nextReviewMap[key]?.status === 'NEEDS_UPDATE') {
          nextReviewMap[key] = {
            status: 'PENDING_REVIEW',
            updatedAt: resubNowIso,
            updatedBy: existing.id,
          };
        }
      };
      markPendingIfChangedOrFlagged('kennelRegDoc', existing.kennelRegDoc, kennelRegDoc);
      markPendingIfChangedOrFlagged('govIdDoc', existing.govIdDoc, govIdDoc);
      markPendingIfChangedOrFlagged('tradeLicenseDoc', existing.tradeLicenseDoc, tradeLicenseDoc);
      markPendingIfChangedOrFlagged('bankDetailsDoc', existing.bankDetailsDoc, bankDetailsDoc);
      markPendingIfChangedOrFlagged('vetAffiliationDoc', existing.vetAffiliationDoc, vetAffiliationDoc);
      if (otherDocs !== undefined) {
        const prevOther = (() => {
          try {
            const p = typeof existing.otherDocs === 'string' ? JSON.parse(existing.otherDocs) : existing.otherDocs;
            return Array.isArray(p) ? p : [];
          } catch {
            return [];
          }
        })();
        const nextOther = (() => {
          try {
            const p = typeof otherDocs === 'string' ? JSON.parse(otherDocs) : otherDocs;
            return Array.isArray(p) ? p : [];
          } catch {
            return [];
          }
        })();
        const prevMap = new Map<string, string>();
        prevOther.forEach((d: any, idx: number) => prevMap.set(getOtherDocKey(d, idx), String(d?.url || d?.fileUrl || '')));
        nextOther.forEach((d: any, idx: number) => {
          const key = getOtherDocKey(d, idx);
          markPendingIfChangedOrFlagged(key, prevMap.get(key), String(d?.url || d?.fileUrl || ''));
        });
      }

      const updated = await prisma.user.update({
        where: { id: existing.id },
        data: {
          name: name.trim(),
          phone: cleanPhone,
          ...(cleanUsername && !existing.username ? { username: cleanUsername } : {}),
          ...(hashedPassword && allowCaseBPasswordWrite ? { password: hashedPassword, tempPassword: null } : {}),
          address: formattedAddress,
          mapUrl: mapUrl ? mapUrl.trim() : (existing.mapUrl || null),
          secondaryAddress: secondaryAddress ? secondaryAddress.trim() : (existing.secondaryAddress || null),
          secondaryMapUrl: secondaryMapUrl ? secondaryMapUrl.trim() : (existing.secondaryMapUrl || null),
          kennelRegNumber: kennelRegNumber.trim(),
          kennelRegExpiry: kennelRegExpiry !== undefined ? parsedExpiry : existing.kennelRegExpiry,
          kciExpiryDate: kciExpiryDate !== undefined ? parsedKciExpiry : existing.kciExpiryDate,
          tradeLicenseNumber: tradeLicenseNumber !== undefined ? (tradeLicenseNumber ? String(tradeLicenseNumber).trim() : null) : existing.tradeLicenseNumber,
          tradeLicenseExpiry: tradeLicenseExpiry !== undefined ? parsedTradeLicenseExpiry : existing.tradeLicenseExpiry,
          kennelRegDoc: kennelRegDoc.trim(),
          govIdDoc: govIdDoc.trim(),
          tradeLicenseDoc: tradeLicenseDoc.trim(),
          vetAffiliationDoc: vetAffiliationDoc ? vetAffiliationDoc.trim() : (existing.vetAffiliationDoc || null),
          otherDocs: stringifiedOtherDocs || existing.otherDocs || '[]',
          bankDetailsDoc: bankDetailsDoc.trim(),
          bankAccountName: bankAccountName ? bankAccountName.trim() : (existing.bankAccountName || name.trim()),
          bankAccountNumber: nextAcc,
          bankIfsc: nextIfsc,
          bankName: bankName ? bankName.trim() : (existing.bankName || null),
          ...(bankDetailsChanged ? { bankVerified: false, bankVerifiedAt: null, bankVerifiedBy: null } : {}),
          docReviewStatus: JSON.stringify(nextReviewMap),
          onboardingStatus: 'PENDING', // Ready for admin review
          onboardingNotes: existing.onboardingNotes
            ? `[Re-submitted on ${new Date().toLocaleDateString()}] Previous notes: ${existing.onboardingNotes}`
            : null,
        },
      });

      // Insert new documents into Document table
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
            uploadedById: existing.id,
          },
        });
      }

      await prisma.auditLog.create({
        data: {
          action: 'PARTNER_APPLICATION_SUBMITTED',
          userId: existing.id,
          metadata: JSON.stringify({
            vendorId: updated.id,
            name: updated.name,
            email: updated.email,
          }),
        },
      });

      const mandatoryDocsCount = [kennelRegDoc, govIdDoc, tradeLicenseDoc, bankDetailsDoc].filter(Boolean).length;
      const hasOptionalVetMou = Boolean(vetAffiliationDoc && vetAffiliationDoc.trim());
      await getActiveAdminEmails()
        .then((adminEmails) =>
          sendAdminNewBreederSubmissionEmail({
            adminEmails,
            vendorName: updated.name,
            vendorEmail: updated.email,
            phone: updated.phone,
            city: updated.address,
            kennelRegNumber: updated.kennelRegNumber,
            uploadedDocsCount: mandatoryDocsCount,
            hasOptionalVetMou,
          })
        )
        .catch((err) => console.error('Failed to dispatch admin new breeder submission alert:', err?.message));

      return NextResponse.json({
        success: true,
        isResubmission: true,
        data: isVerifiedOwnerOrAdmin ? stripSensitiveAuthFields(updated) : stripVendorSecrets(updated),
        message: 'Your compliance documents have been submitted successfully. Furora Admins will verify your application within 24–48 hours.',
      });
    }

    // Direct new full submission (if vendor submitted all in one shot)
    const customId = `usr_partner_${Date.now().toString(36)}`;
    const newPartner = await prisma.user.create({
      data: {
        id: customId,
        name: name.trim(),
        email: cleanEmail,
        role: 'VENDOR',
        phone: cleanPhone,
        username: cleanUsername,
        password: hashedPassword,
        tempPassword: null,
        address: formattedAddress,
        mapUrl: mapUrl ? mapUrl.trim() : null,
        secondaryAddress: secondaryAddress ? secondaryAddress.trim() : null,
        secondaryMapUrl: secondaryMapUrl ? secondaryMapUrl.trim() : null,
        kennelRegNumber: kennelRegNumber.trim(),
        kennelRegExpiry: parsedExpiry,
        kciExpiryDate: parsedKciExpiry,
        tradeLicenseNumber: tradeLicenseNumber ? String(tradeLicenseNumber).trim() : null,
        tradeLicenseExpiry: parsedTradeLicenseExpiry,
        kennelRegDoc: kennelRegDoc.trim(),
        govIdDoc: govIdDoc.trim(),
        tradeLicenseDoc: tradeLicenseDoc.trim(),
        vetAffiliationDoc: vetAffiliationDoc ? vetAffiliationDoc.trim() : null,
        otherDocs: stringifiedOtherDocs || '[]',
        bankDetailsDoc: bankDetailsDoc.trim(),
        bankAccountName: bankAccountName ? bankAccountName.trim() : name.trim(),
        bankAccountNumber: cleanSubmittedAcc,
        bankIfsc: cleanSubmittedIfsc,
        bankName: bankName ? bankName.trim() : null,
        bankVerified: false,
        onboardingStatus: 'PENDING',
        onboardingNotes: null,
      },
    });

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
          uploadedById: newPartner.id,
        },
      });
    }

    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_APPLICATION_SUBMITTED',
        userId: newPartner.id,
        metadata: JSON.stringify({
          vendorId: newPartner.id,
          name: newPartner.name,
          email: newPartner.email,
          kennelRegNumber: newPartner.kennelRegNumber,
        }),
      },
    });

    await sendVendorWelcomeEmail(newPartner.email, newPartner.name).catch((err) =>
      console.error('Failed to dispatch vendor welcome email:', err.message)
    );

    const mandatoryDocsCount = [kennelRegDoc, govIdDoc, tradeLicenseDoc, bankDetailsDoc].filter(Boolean).length;
    const hasOptionalVetMou = Boolean(vetAffiliationDoc && vetAffiliationDoc.trim());
    await getActiveAdminEmails()
      .then((adminEmails) =>
        sendAdminNewBreederSubmissionEmail({
          adminEmails,
          vendorName: newPartner.name,
          vendorEmail: newPartner.email,
          phone: newPartner.phone,
          city: newPartner.address,
          kennelRegNumber: newPartner.kennelRegNumber,
          uploadedDocsCount: mandatoryDocsCount,
          hasOptionalVetMou,
        })
      )
      .catch((err) => console.error('Failed to dispatch admin new breeder submission alert:', err?.message));

    return NextResponse.json(
      {
        success: true,
        data: stripVendorSecrets(newPartner),
        message: 'Partner registration submitted successfully! Our compliance team will review your application within 24–48 hours.',
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('Vendor onboarding error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to submit partner application' },
      { status: 500 }
    );
  }
}
