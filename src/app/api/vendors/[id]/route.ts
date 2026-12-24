import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import {
  sendVendorApprovalEmail,
  sendVendorDocumentUpdateEmail,
  sendCertificateRenewedEmail,
} from '@/lib/email';
import { generatePasswordProtectedVendorPdf } from '@/lib/vendor-credential-pdf';
import { hashPassword } from '@/lib/password';
import {
  evaluateBreederCompliance,
  checkAndSendBreederExpiryAlerts,
  getActiveAdminEmails,
  parseDocReviewStatus,
  getFlaggedDocKeys,
  type DocReviewMap,
} from '@/lib/breeder-compliance';
import { VENDOR_ALLOWED_AUDIT_ACTIONS } from '@/lib/state-machine';
import {
  normalizeAccountNumber,
  normalizeIfsc,
  getAccountNumberValidationError,
  getIfscValidationError,
} from '@/lib/bank-validation';

export const dynamic = 'force-dynamic';

const APP_BASE_URL = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://breeder.furora.in').replace(/\/+$/, '');

function safeJsonParse(raw: any, fallback: any = []) {
  if (!raw) return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await getCurrentUser(req);
    if (!actor || (actor.role !== 'ADMIN' && actor.role !== 'VENDOR')) {
      return NextResponse.json({ success: false, error: 'Authorization required' }, { status: 401 });
    }

    const { id } = await params;
    if (actor.role === 'VENDOR' && actor.id !== id) {
      return NextResponse.json({ success: false, error: 'Unauthorized to view another breeder statement' }, { status: 403 });
    }

    const vendor = await prisma.user.findUnique({
      where: { id },
      include: {
        vendorOrders: {
          orderBy: { createdAt: 'desc' },
          include: {
            category: { select: { id: true, name: true } },
            breed: { select: { id: true, name: true } },
            pet: {
              select: {
                id: true,
                petId: true,
                sex: true,
                colour: true,
                dob: true,
                microchipNumber: true,
                status: true,
                photos: true,
              },
            },
            agent: { select: { id: true, name: true, phone: true, assignedHub: true } },
            inspections: {
              orderBy: { timestamp: 'desc' },
              select: {
                id: true,
                petId: true,
                result: true,
                physicalCondition: true,
                notes: true,
                failureReason: true,
                photos: true,
                timestamp: true,
                agent: { select: { name: true } },
              },
            },
            medicalRecords: {
              orderBy: { timestamp: 'desc' },
              select: {
                id: true,
                petId: true,
                result: true,
                reason: true,
                proofDocs: true,
                timestamp: true,
              },
            },
            documents: {
              orderBy: { uploadedAt: 'desc' },
              select: {
                id: true,
                type: true,
                visibility: true,
                fileName: true,
                fileUrl: true,
                uploadedAt: true,
              },
            },
            auditLogs: {
              orderBy: { timestamp: 'asc' },
              select: {
                id: true,
                action: true,
                fromState: true,
                toState: true,
                metadata: true,
                timestamp: true,
              },
            },
          },
        },
        vendorPets: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            petId: true,
            status: true,
            sex: true,
            colour: true,
            dob: true,
            photos: true,
            microchipNumber: true,
            returnConfirmedAt: true,
            returnConfirmedBy: true,
            returnNotes: true,
            breed: { select: { name: true } },
            category: { select: { name: true } },
            order: { select: { id: true, orderId: true, status: true } },
            medicalRecords: {
              orderBy: { timestamp: 'desc' },
              take: 3,
              select: { id: true, result: true, reason: true, proofDocs: true, timestamp: true },
            },
            inspections: {
              orderBy: { timestamp: 'desc' },
              take: 3,
              select: { id: true, result: true, failureReason: true, photos: true, timestamp: true },
            },
          },
        },
      },
    });

    if (!vendor || vendor.role !== 'VENDOR') {
      return NextResponse.json({ success: false, error: 'Breeder / Seller partner not found' }, { status: 404 });
    }

    const vendorAssignedCategories = safeJsonParse(vendor.assignedCategories, []);
    const openPoolWhere: any = {
      status: 'ORDER_RECEIVED',
      vendorId: null,
    };
    if (Array.isArray(vendorAssignedCategories) && vendorAssignedCategories.length > 0) {
      openPoolWhere.categoryId = { in: vendorAssignedCategories };
    }
    const unassignedPoolOrdersCount = await prisma.order.count({ where: openPoolWhere });

    const compliance = evaluateBreederCompliance(vendor);
    const voidStatuses = new Set(['VENDOR_REJECTED', 'INSPECTION_FAILED', 'MEDICAL_FAILED', 'CANCELLED_REFUNDED']);

    let assignedOrdersCount = 0;
    let awaitingAcceptanceCount = 0;
    let acceptedOrdersCount = 0;
    let declinedOrdersCount = 0;
    let activeInProgressCount = 0;

    let totalDiscussed = 0;
    let totalActiveDiscussed = 0;
    let totalPaid = 0;
    let totalUnpaid = 0;
    let totalEscrowHold = 0;
    let totalEligibleForPayout = 0;
    let voidedAmount = 0;
    let settledOrdersCount = 0;
    let unpaidOrdersCount = 0;
    let medicalApprovedCount = 0;
    let medicalFailedCount = 0;
    let pendingMedicalCount = 0;

    const monthlyMap = new Map<
      string,
      {
        monthKey: string;
        monthLabel: string;
        orderCount: number;
        discussed: number;
        paid: number;
        unpaid: number;
        medPassed: number;
        medFailed: number;
      }
    >();

    const enrichedOrders = (vendor.vendorOrders || []).map((o: any) => {
      const discussed = o.procurementCost ? Number(o.procurementCost) : 0;
      const isVoided = voidStatuses.has(o.status) || o.vendorPayoutStatus === 'REFUNDED';
      const isPaid = o.vendorPayoutStatus === 'SETTLED';
      const paidAmount = isPaid ? discussed : 0;
      const unpaidAmount = !isVoided && !isPaid ? discussed : 0;

      totalDiscussed += discussed;
      if (!isVoided) {
        totalActiveDiscussed += discussed;
      } else {
        voidedAmount += discussed;
      }
      if (isPaid) {
        totalPaid += paidAmount;
        settledOrdersCount += 1;
      } else if (!isVoided && discussed > 0) {
        totalUnpaid += unpaidAmount;
        unpaidOrdersCount += 1;
        if (o.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' || o.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT') {
          totalEligibleForPayout += unpaidAmount;
        } else {
          totalEscrowHold += unpaidAmount;
        }
      }

      const preInspectionStatuses = new Set(['ORDER_RECEIVED', 'VENDOR_ASSIGNED', 'VENDOR_ACCEPTED', 'PET_ASSIGNED', 'PICKUP_ASSIGNED']);
      const scopedMedRecords = preInspectionStatuses.has(o.status)
        ? []
        : (o.medicalRecords || []).filter((r: any) => !o.pet?.id || !r.petId || r.petId === o.pet.id);
      const scopedInspections = preInspectionStatuses.has(o.status)
        ? []
        : (o.inspections || []).filter((r: any) => !o.pet?.id || !r.petId || r.petId === o.pet.id);
      const latestMedical = scopedMedRecords[0] || null;
      const latestInspection = scopedInspections[0] || null;
      const medicalOutcome: 'APPROVED' | 'FAILED' | 'PENDING' =
        latestMedical?.result === 'APPROVED' ||
        ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status)
          ? 'APPROVED'
          : latestMedical?.result === 'FAILED' || o.status === 'MEDICAL_FAILED'
          ? 'FAILED'
          : 'PENDING';

      if (medicalOutcome === 'APPROVED') medicalApprovedCount += 1;
      else if (medicalOutcome === 'FAILED') medicalFailedCount += 1;
      else pendingMedicalCount += 1;

      const dt = new Date(o.createdAt);
      const monthKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const monthLabel = dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

      const isPendingBreederAccept =
        o.status === 'VENDOR_ASSIGNED' || (o.status === 'PET_ASSIGNED' && !o.vendorAccepted);
      assignedOrdersCount += 1;
      if (isPendingBreederAccept) {
        awaitingAcceptanceCount += 1;
      } else if (o.status === 'VENDOR_REJECTED') {
        declinedOrdersCount += 1;
      } else if (o.vendorAccepted || ['PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'PICKUP_ACCEPTED', 'MEDICAL_CHECK', 'MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED', 'INSPECTION_FAILED', 'MEDICAL_FAILED'].includes(o.status)) {
        acceptedOrdersCount += 1;
      }
      if (['PET_ASSIGNED', 'PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'PICKUP_ACCEPTED', 'MEDICAL_CHECK'].includes(o.status)) {
        activeInProgressCount += 1;
      }

      if (!monthlyMap.has(monthKey)) {
        monthlyMap.set(monthKey, {
          monthKey,
          monthLabel,
          orderCount: 0,
          discussed: 0,
          paid: 0,
          unpaid: 0,
          medPassed: 0,
          medFailed: 0,
        });
      }
      const mEntry = monthlyMap.get(monthKey)!;
      mEntry.orderCount += 1;
      mEntry.discussed += isVoided ? 0 : discussed;
      mEntry.paid += paidAmount;
      mEntry.unpaid += unpaidAmount;
      if (medicalOutcome === 'APPROVED') mEntry.medPassed += 1;
      if (medicalOutcome === 'FAILED') mEntry.medFailed += 1;

      // Filter documents to stop at Medical Area and never expose post-medical customer PODs to vendor role
      const filteredDocs = (o.documents || []).filter((d: any) =>
        actor.role === 'VENDOR'
          ? !['DELIVERY_HANDOVER_PHOTO', 'DELIVERY_SIGNED_REPORT', 'DELIVERY_REPORT', 'CUSTOMER_REFUND_PROOF'].includes(d.type) &&
            d.visibility !== 'ADMIN_ONLY'
          : !['DELIVERY_HANDOVER_PHOTO', 'DELIVERY_SIGNED_REPORT', 'DELIVERY_REPORT'].includes(d.type) || actor.role === 'ADMIN'
      );

      // Parse medical & inspection proofs cleanly
      const medicalDocs = [
        ...(o.medicalCertUrl ? [o.medicalCertUrl] : []),
        ...safeJsonParse(latestMedical?.proofDocs, []),
      ].filter(Boolean);

      const safeOrder: any = {
        id: o.id,
        orderId: o.orderId,
        status:
          actor.role === 'VENDOR' &&
          ['READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(o.status)
            ? 'MEDICAL_APPROVED'
            : o.status,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        monthKey,
        monthLabel,
        createdByRole: actor.role === 'ADMIN' ? o.createdByRole : null,
        createdByName: actor.role === 'ADMIN' ? o.createdByName : null,
        category: o.category,
        breed: o.breed,
        productOrPackage: o.productOrPackage,
        preferredGender: o.preferredGender,
        preferredColour: o.preferredColour,
        pet: o.pet
          ? {
              ...o.pet,
              status:
                actor.role === 'VENDOR' &&
                ['READY_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED'].includes(o.pet.status)
                  ? 'MEDICAL_APPROVED'
                  : o.pet.status,
              rawReturnFlag: o.pet.status === 'RETURNED',
              photos: safeJsonParse(o.pet.photos, []),
            }
          : null,
        petReturnInfo: {
          hasFailure:
            medicalOutcome === 'FAILED' ||
            latestInspection?.result === 'FAIL' ||
            o.status === 'MEDICAL_FAILED' ||
            o.status === 'INSPECTION_FAILED' ||
            o.pet?.status === 'RETURNED',
          petMarkedReturned: o.pet?.status === 'RETURNED',
          physicallyReturnedToBreeder: Boolean(o.pet?.returnConfirmedAt),
          returnConfirmedAt: o.pet?.returnConfirmedAt || null,
          returnConfirmedBy: o.pet?.returnConfirmedBy || null,
          returnNotes: o.pet?.returnNotes || null,
        },
        agent: o.agent,
        clinicInfo: {
          clinicId: o.clinicId,
          vetClinicName: o.vetClinicName,
          vetDoctorName: o.vetDoctorName,
          clinicAddress: o.clinicAddress,
          clinicMapUrl: o.clinicMapUrl,
          medicalCertUrl: o.medicalCertUrl,
        },
        latestInspection: latestInspection
          ? {
              ...latestInspection,
              photos: safeJsonParse(latestInspection.photos, []),
            }
          : null,
        latestMedical: latestMedical
          ? {
              ...latestMedical,
              proofDocs: safeJsonParse(latestMedical.proofDocs, []),
            }
          : null,
        medicalOutcome,
        medicalDocs,
        discussedAmount: discussed,
        paidAmount,
        unpaidAmount,
        isVoided,
        vendorPayoutStatus: o.vendorPayoutStatus || 'UNASSIGNED',
        vendorPayoutRef: o.vendorPayoutRef,
        vendorPayoutAt: o.vendorPayoutAt,
        vendorPayoutNotes: o.vendorPayoutNotes,
        vendorPayoutProofUrl: o.vendorPayoutProofUrl,
        vendorDeclineReason: o.vendorDeclineReason,
        documents: filteredDocs,
        milestones: (o.auditLogs || [])
          .filter((log: any) =>
            actor.role === 'ADMIN' || VENDOR_ALLOWED_AUDIT_ACTIONS.has(log.action)
          )
          .map((log: any) => ({
            id: log.id,
            action: log.action,
            fromState: log.fromState,
            toState: log.toState,
            timestamp: log.timestamp,
          })),
      };

      // Strictly keep customer details redacted for VENDOR callers; include summary ref for Admin audit context
      if (actor.role === 'ADMIN') {
        safeOrder.customerSummary = {
          customerName: o.customerName,
          customerContact: o.customerContact,
          deliveryAddress: o.deliveryAddress,
          orderSource: o.orderSource,
          paymentStatus: o.paymentStatus,
        };
      }

      return safeOrder;
    });

    const monthlySummary = Array.from(monthlyMap.values()).sort((a, b) =>
      b.monthKey.localeCompare(a.monthKey)
    );

    const paymentLedger = enrichedOrders
      .filter((o: any) => o.discussedAmount > 0 || o.vendorPayoutStatus === 'SETTLED')
      .map((o: any) => ({
        orderId: o.orderId,
        id: o.id,
        monthKey: o.monthKey,
        monthLabel: o.monthLabel,
        createdAt: o.createdAt,
        breedName: o.breed?.name || 'Pet',
        petId: o.pet?.petId || null,
        discussedAmount: o.discussedAmount,
        paidAmount: o.paidAmount,
        receivedAmount: o.paidAmount,
        unpaidAmount: o.unpaidAmount,
        pendingAmount: o.unpaidAmount,
        isVoided: o.isVoided,
        vendorPayoutStatus: o.vendorPayoutStatus || 'UNASSIGNED',
        vendorPayoutRef: o.vendorPayoutRef,
        vendorPayoutAt: o.vendorPayoutAt,
        vendorPayoutNotes: o.vendorPayoutNotes,
        vendorPayoutProofUrl: o.vendorPayoutProofUrl,
        vendorDeclineReason: o.vendorDeclineReason,
        category: o.category,
        breed: o.breed,
        pet: o.pet
          ? {
              id: o.pet.id,
              petId: o.pet.petId,
              sex: o.pet.sex,
              colour: o.pet.colour,
            }
          : null,
        status: o.vendorPayoutStatus,
        ref: o.vendorPayoutRef,
        settledAt: o.vendorPayoutAt,
        notes: o.vendorPayoutNotes,
        proofUrl: o.vendorPayoutProofUrl,
      }));

    // Include select return fields on vendorPets & compute failed return records (even for pets unlinked after medical reassign)
    const enrichedVendorPets = (vendor.vendorPets || []).map((p: any) => {
      const cappedPetStatus =
        actor.role === 'VENDOR' &&
        ['READY_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED'].includes(p.status)
          ? 'MEDICAL_APPROVED'
          : p.status;
      const medFailRec = (p.medicalRecords || []).find((m: any) => m.result === 'FAILED') || null;
      const inspFailRec = (p.inspections || []).find((i: any) => i.result === 'FAIL') || null;
      const latestMedRec = p.medicalRecords?.[0] || null;
      return {
        ...p,
        status: cappedPetStatus,
        rawStatus: actor.role === 'ADMIN' ? p.status : undefined,
        rawReturnFlag: p.status === 'RETURNED',
        photos: safeJsonParse(p.photos, []),
        order: p.order
          ? {
              id: p.order.id,
              orderId: p.order.orderId,
              status:
                actor.role === 'VENDOR' &&
                ['READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(p.order.status)
                  ? 'MEDICAL_APPROVED'
                  : p.order.status,
            }
          : null,
        hasFailedHistory: Boolean(medFailRec || inspFailRec || p.status === 'RETURNED'),
        failedReason: medFailRec?.reason || inspFailRec?.failureReason || null,
        failedProofDocs: safeJsonParse(medFailRec?.proofDocs, []),
        failedAt: medFailRec?.timestamp || inspFailRec?.timestamp || null,
        latestMedicalResult: latestMedRec?.result || null,
      };
    });

    const failedPetRecords = enrichedVendorPets.filter((p: any) => p.hasFailedHistory);
    const failedPetsReturnedCount = failedPetRecords.filter((p: any) => Boolean(p.returnConfirmedAt)).length;
    const failedPetsPendingReturnCount = failedPetRecords.filter((p: any) => !p.returnConfirmedAt).length;
    const unassignedPetsCount = enrichedVendorPets.filter((p: any) => p.status === 'AVAILABLE' && !p.order).length;
    const assignedPetsCount = enrichedVendorPets.length - unassignedPetsCount;

    const { password: _pw, tempPassword: _tpw, certAlertLog: _cal, vendorPets: _vpRaw, ...safeVendor } = vendor as any;

    return NextResponse.json({
      success: true,
      data: {
        ...safeVendor,
        docReviewStatus: parseDocReviewStatus(vendor.docReviewStatus),
        vendorPets: enrichedVendorPets,
        vendorOrders: enrichedOrders,
        failedPetRecords,
        compliance,
        orderMetrics: {
          assignedOrdersCount,
          awaitingAcceptanceCount,
          acceptedOrdersCount,
          declinedOrdersCount,
          activeInProgressCount,
          totalPetsCount: enrichedVendorPets.length,
          unassignedPetsCount,
          assignedPetsCount,
          unassignedPoolOrdersCount,
          medicalCompletedCount: medicalApprovedCount,
          medicalFailedCount,
          failedPetsReturnedCount,
          failedPetsPendingReturnCount,
        },
        financialSummary: {
          totalDiscussed,
          totalActiveDiscussed,
          totalPaid,
          totalUnpaid,
          totalEscrowHold,
          totalEligibleForPayout,
          voidedAmount,
          settledOrdersCount,
          unpaidOrdersCount,
          totalOrders: enrichedOrders.length,
          medicalApprovedCount,
          medicalFailedCount,
          pendingMedicalCount,
        },
        monthlySummary,
        paymentLedger,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch breeder details' },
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
        { success: false, error: 'Only Furora Admins can verify or update breeder status' },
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
      kciExpiryDate,
      tradeLicenseNumber,
      tradeLicenseExpiry,
      kennelRegDoc,
      govIdDoc,
      tradeLicenseDoc,
      vetAffiliationDoc,
      bankDetailsDoc,
      bankAccountName,
      bankAccountNumber,
      bankIfsc,
      bankName,
      bankVerifiedConfirmed,
      otherDocs,
      assignedCategories,
      docFlags,
      docReviewStatus: incomingDocReviewStatus,
    } = body;

    const vendor = await prisma.user.findUnique({
      where: { id },
    });

    if (!vendor || vendor.role !== 'VENDOR') {
      return NextResponse.json({ success: false, error: 'Breeder / Seller not found' }, { status: 404 });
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

    const effectiveRegNumber = kennelRegNumber !== undefined ? kennelRegNumber?.trim() : vendor.kennelRegNumber?.trim();
    const effectiveKennelDoc = kennelRegDoc !== undefined ? kennelRegDoc?.trim() : vendor.kennelRegDoc?.trim();
    const effectiveGovIdDoc = govIdDoc !== undefined ? govIdDoc?.trim() : vendor.govIdDoc?.trim();
    const effectiveTradeLicenseDoc = tradeLicenseDoc !== undefined ? tradeLicenseDoc?.trim() : vendor.tradeLicenseDoc?.trim();
    const effectiveBankDoc = bankDetailsDoc !== undefined ? bankDetailsDoc?.trim() : vendor.bankDetailsDoc?.trim();
    const effectiveVetDoc = vetAffiliationDoc !== undefined ? vetAffiliationDoc?.trim() : vendor.vetAffiliationDoc?.trim();
    const effectiveKciExpiry = kciExpiryDate !== undefined ? kciExpiryDate : vendor.kciExpiryDate;
    const effectiveOtherDocsRaw = otherDocs !== undefined ? otherDocs : vendor.otherDocs;
    const effectiveOtherDocs: any[] = Array.isArray(effectiveOtherDocsRaw)
      ? effectiveOtherDocsRaw
      : safeJsonParse(effectiveOtherDocsRaw, []);

    const nowIso = new Date().toISOString();
    const hasIncomingReviewFlags = docFlags !== undefined || incomingDocReviewStatus !== undefined;
    const mergedDocReview: DocReviewMap = parseDocReviewStatus(vendor.docReviewStatus);
    if (hasIncomingReviewFlags) {
      const rawIncoming = docFlags !== undefined ? docFlags : incomingDocReviewStatus;
      const parsedIncoming = typeof rawIncoming === 'string' ? safeJsonParse(rawIncoming, {}) : rawIncoming;
      if (parsedIncoming && typeof parsedIncoming === 'object' && !Array.isArray(parsedIncoming)) {
        for (const [key, entry] of Object.entries(parsedIncoming)) {
          if (!entry || typeof entry !== 'object') {
            delete mergedDocReview[key];
            continue;
          }
          const status = String((entry as any).status || '').toUpperCase();
          if (status === 'NONE' || status === '') {
            delete mergedDocReview[key];
          } else if (['VERIFIED', 'NEEDS_UPDATE', 'PENDING_REVIEW'].includes(status)) {
            mergedDocReview[key] = {
              status: status as 'VERIFIED' | 'NEEDS_UPDATE' | 'PENDING_REVIEW',
              ...((entry as any).reason ? { reason: String((entry as any).reason).trim() } : {}),
              updatedAt: nowIso,
              updatedBy: currentUser.id,
            };
          }
        }
      }
    }

    const isApproving = action === 'APPROVE' || (!action && onboardingStatus === 'APPROVED');
    if (isApproving) {
      const missingRequirements: string[] = [];
      if (!effectiveRegNumber) missingRequirements.push('Kennel / AWBI Registration Number');
      if (!effectiveKennelDoc) missingRequirements.push('AWBI Registration Certificate');
      if (!effectiveGovIdDoc) missingRequirements.push('Breeder Government ID');
      if (!effectiveTradeLicenseDoc) missingRequirements.push('Municipal / Trade License');
      if (!effectiveBankDoc) missingRequirements.push('Bank Account Proof / Cancelled Cheque');
      if (missingRequirements.length > 0) {
        return NextResponse.json(
          {
            success: false,
            error: `Cannot approve breeder before mandatory compliance documents are uploaded (${missingRequirements.join(', ')}). Wait for the breeder to upload documents or request changes first.`,
          },
          { status: 400 }
        );
      }

      const flaggedKeys = getFlaggedDocKeys(mergedDocReview);
      if (flaggedKeys.length > 0) {
        return NextResponse.json(
          {
            success: false,
            error: `Cannot approve breeder while document(s) are flagged for revision (${flaggedKeys.join(', ')}). Verify or clear flagged documents first, or click Request Changes.`,
          },
          { status: 400 }
        );
      }

      const markVerified = (key: string) => {
        mergedDocReview[key] = {
          status: 'VERIFIED',
          updatedAt: nowIso,
          updatedBy: currentUser.id,
        };
      };
      if (effectiveKennelDoc) markVerified('kennelRegDoc');
      if (effectiveGovIdDoc) markVerified('govIdDoc');
      if (effectiveTradeLicenseDoc) markVerified('tradeLicenseDoc');
      if (effectiveBankDoc) markVerified('bankDetailsDoc');
      if (effectiveVetDoc) markVerified('vetAffiliationDoc');
      if (effectiveKciExpiry) markVerified('kciCert');
      if (Array.isArray(effectiveOtherDocs)) {
        effectiveOtherDocs.forEach((doc: any, idx: number) => {
          const docUrl = String(doc?.url || doc?.fileUrl || '').trim();
          if (docUrl) {
            const rawId = doc?.id ? String(doc.id).trim() : '';
            markVerified(rawId ? `other:${rawId}` : `other:${idx}`);
          }
        });
      }
    }

    const shouldPersistDocReview = isApproving || action === 'REQUEST_CHANGES' || hasIncomingReviewFlags;

    if (action === 'APPROVE') {
      newStatus = 'APPROVED';
      const trimmedIncomingNotes = typeof onboardingNotes === 'string' ? onboardingNotes.trim() : '';
      const isStaleSystemNote =
        !trimmedIncomingNotes ||
        trimmedIncomingNotes.startsWith('Please update the following flagged documents:') ||
        trimmedIncomingNotes.startsWith('Breeder submitted updated document(s) for manual Admin review:');
      updatedNotes = isStaleSystemNote ? null : trimmedIncomingNotes;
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
    const parsedKciExpiry = kciExpiryDate !== undefined ? (kciExpiryDate ? new Date(kciExpiryDate) : null) : undefined;
    const parsedTradeExpiry = tradeLicenseExpiry !== undefined ? (tradeLicenseExpiry ? new Date(tradeLicenseExpiry) : null) : undefined;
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

    const certFieldsChanged =
      parsedExpiry !== undefined ||
      parsedKciExpiry !== undefined ||
      parsedTradeExpiry !== undefined ||
      kennelRegDoc !== undefined ||
      tradeLicenseDoc !== undefined ||
      stringifiedOtherDocs !== undefined;

    // Validate updated bank format whenever Admin explicitly submits account # or IFSC
    const normalizedNewAcc = bankAccountNumber !== undefined
      ? (bankAccountNumber ? normalizeAccountNumber(bankAccountNumber) : null)
      : undefined;
    const normalizedNewIfsc = bankIfsc !== undefined
      ? (bankIfsc ? normalizeIfsc(bankIfsc) : null)
      : undefined;

    if (normalizedNewAcc) {
      const accErr = getAccountNumberValidationError(normalizedNewAcc);
      if (accErr) {
        return NextResponse.json({ success: false, error: accErr }, { status: 400 });
      }
    }
    if (normalizedNewIfsc) {
      const ifscErr = getIfscValidationError(normalizedNewIfsc);
      if (ifscErr) {
        return NextResponse.json({ success: false, error: ifscErr }, { status: 400 });
      }
    }

    const bankDetailsChanged =
      (normalizedNewAcc !== undefined && normalizedNewAcc !== (vendor.bankAccountNumber || null)) ||
      (normalizedNewIfsc !== undefined && normalizedNewIfsc !== (vendor.bankIfsc || null)) ||
      (bankAccountName !== undefined && (bankAccountName ? bankAccountName.trim() : null) !== (vendor.bankAccountName || null)) ||
      (bankDetailsDoc !== undefined && (bankDetailsDoc ? bankDetailsDoc.trim() : null) !== (vendor.bankDetailsDoc || null));

    const bankVerificationUpdate =
      bankVerifiedConfirmed === true
        ? { bankVerified: true, bankVerifiedAt: new Date(), bankVerifiedBy: currentUser.id }
        : bankDetailsChanged
        ? { bankVerified: false, bankVerifiedAt: null, bankVerifiedBy: null }
        : bankVerifiedConfirmed === false
        ? { bankVerified: false, bankVerifiedAt: null, bankVerifiedBy: null }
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
        ...(parsedKciExpiry !== undefined ? { kciExpiryDate: parsedKciExpiry } : {}),
        ...(tradeLicenseNumber !== undefined ? { tradeLicenseNumber: tradeLicenseNumber ? String(tradeLicenseNumber).trim() : null } : {}),
        ...(parsedTradeExpiry !== undefined ? { tradeLicenseExpiry: parsedTradeExpiry } : {}),
        ...(kennelRegDoc !== undefined ? { kennelRegDoc: kennelRegDoc ? kennelRegDoc.trim() : null } : {}),
        ...(govIdDoc !== undefined ? { govIdDoc: govIdDoc ? govIdDoc.trim() : null } : {}),
        ...(tradeLicenseDoc !== undefined ? { tradeLicenseDoc: tradeLicenseDoc ? tradeLicenseDoc.trim() : null } : {}),
        ...(vetAffiliationDoc !== undefined ? { vetAffiliationDoc: vetAffiliationDoc ? vetAffiliationDoc.trim() : null } : {}),
        ...(bankDetailsDoc !== undefined ? { bankDetailsDoc: bankDetailsDoc ? bankDetailsDoc.trim() : null } : {}),
        ...(bankAccountName !== undefined ? { bankAccountName: bankAccountName ? bankAccountName.trim() : null } : {}),
        ...(normalizedNewAcc !== undefined ? { bankAccountNumber: normalizedNewAcc } : {}),
        ...(normalizedNewIfsc !== undefined ? { bankIfsc: normalizedNewIfsc } : {}),
        ...(bankName !== undefined ? { bankName: bankName ? bankName.trim() : null } : {}),
        ...bankVerificationUpdate,
        ...(stringifiedOtherDocs !== undefined ? { otherDocs: stringifiedOtherDocs } : {}),
        ...(shouldPersistDocReview ? { docReviewStatus: JSON.stringify(mergedDocReview) } : {}),
        ...(certFieldsChanged ? { certAlertLog: '{}' } : {}),
        ...(assignedCategoriesData !== undefined ? { assignedCategories: assignedCategoriesData } : {}),
      },
    });

    await prisma.auditLog.create({
      data: {
        action: bankDetailsChanged ? 'VENDOR_BANK_DETAILS_CHANGED' : `VENDOR_${action || 'UPDATED'}`,
        userId: currentUser.id,
        metadata: JSON.stringify({
          vendorId: vendor.id,
          vendorName: vendor.name,
          previousStatus: vendor.onboardingStatus,
          newStatus: updated.onboardingStatus,
          bankVerified: updated.bankVerified,
          bankDetailsChanged,
          notes: updatedNotes,
        }),
      },
    });

    // Send email notifications for review actions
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
            loginUrl: `${APP_BASE_URL}/vendor`,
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
          loginUrl: `${APP_BASE_URL}/vendor`,
          attachmentBuffer: pdfBuffer,
          pdfPassword,
        });
      } catch (err: any) {
        console.error('Failed to dispatch breeder approval email:', err.message);
      }
    } else if (action === 'REQUEST_CHANGES') {
      try {
        await sendVendorDocumentUpdateEmail(vendor.email, vendor.name, updatedNotes || '');
      } catch (err: any) {
        console.error('Failed to dispatch breeder document update email:', err.message);
      }
    } else if (certFieldsChanged && !action) {
      // Admin updated/renewed certificate documents or expiry dates -> email confirmation & re-check alerts
      const renewedSummary: Array<{ label: string; expiryDate?: string | null }> = [];
      if (parsedExpiry !== undefined) {
        renewedSummary.push({
          label: 'AWBI / Kennel Registration Certificate',
          expiryDate: parsedExpiry ? parsedExpiry.toISOString().split('T')[0] : null,
        });
      }
      if (parsedKciExpiry !== undefined) {
        renewedSummary.push({
          label: 'KCI Registration Certificate',
          expiryDate: parsedKciExpiry ? parsedKciExpiry.toISOString().split('T')[0] : null,
        });
      }
      if (parsedTradeExpiry !== undefined) {
        renewedSummary.push({
          label: 'Municipal / AWBI Trade License',
          expiryDate: parsedTradeExpiry ? parsedTradeExpiry.toISOString().split('T')[0] : null,
        });
      }
      if (renewedSummary.length > 0 && updated.email?.includes('@')) {
        await sendCertificateRenewedEmail({
          to: updated.email,
          recipientRole: 'BREEDER',
          breederName: updated.name,
          updatedByRole: 'Furora Admin HQ',
          renewedItems: renewedSummary,
          actionUrl: `${APP_BASE_URL}/vendor`,
        }).catch(() => {});

        const adminEmails = await getActiveAdminEmails();
        for (const adminEmail of adminEmails) {
          await sendCertificateRenewedEmail({
            to: adminEmail,
            recipientRole: 'ADMIN',
            breederName: updated.name,
            updatedByRole: 'Furora Admin HQ',
            renewedItems: renewedSummary,
            actionUrl: `${APP_BASE_URL}/admin/vendors?q=${encodeURIComponent(updated.name)}`,
          }).catch(() => {});
        }
      }
      await checkAndSendBreederExpiryAlerts({ force: true, vendorId: updated.id }).catch(() => {});
    }

    const compliance = evaluateBreederCompliance(updated);
    const { password: _pw, tempPassword: _tpw, certAlertLog: _cal, ...safeUpdated } = updated as any;

    return NextResponse.json({
      success: true,
      data: {
        ...safeUpdated,
        docReviewStatus: parseDocReviewStatus(updated.docReviewStatus),
        compliance,
      },
      message: `Breeder / Seller status updated to ${newStatus}`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to update breeder' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser || currentUser.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Only Furora Admins can delete breeder / seller accounts' },
        { status: 403 }
      );
    }

    const { id } = await params;

    const existing = await prisma.user.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            vendorOrders: true,
            vendorPets: true,
            petsCreated: true,
            agentOrders: true,
            customerOrders: true,
            inspectionRecords: true,
            deliveryRecords: true,
          },
        },
      },
    });

    if (!existing || existing.role !== 'VENDOR') {
      return NextResponse.json(
        { success: false, error: 'Breeder / Seller not found' },
        { status: 404 }
      );
    }

    const linkedOperationalDocs = await prisma.document.count({
      where: {
        uploadedById: id,
        OR: [{ orderId: { not: null } }, { petId: { not: null } }],
      },
    });

    const blockers: string[] = [];
    if (existing._count.vendorOrders > 0) blockers.push(`${existing._count.vendorOrders} order(s)`);
    if (existing._count.vendorPets > 0) blockers.push(`${existing._count.vendorPets} kennel pet(s)`);
    if (existing._count.petsCreated > 0) blockers.push(`${existing._count.petsCreated} created pet record(s)`);
    if (existing._count.agentOrders > 0) blockers.push(`${existing._count.agentOrders} assigned agent order(s)`);
    if (existing._count.customerOrders > 0) blockers.push(`${existing._count.customerOrders} customer order(s)`);
    if (existing._count.inspectionRecords > 0) blockers.push(`${existing._count.inspectionRecords} inspection record(s)`);
    if (existing._count.deliveryRecords > 0) blockers.push(`${existing._count.deliveryRecords} delivery record(s)`);
    if (linkedOperationalDocs > 0) blockers.push(`${linkedOperationalDocs} linked order/pet document(s)`);

    if (blockers.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete ${existing.name} because it is linked to ${blockers.join(', ')}. Reassign or remove linked records first, or mark the breeder as Rejected.`,
        },
        { status: 400 }
      );
    }

    await prisma.$transaction(async (tx) => {
      // Remove standalone onboarding documents (not attached to any order or pet)
      await tx.document.deleteMany({
        where: {
          uploadedById: id,
          orderId: null,
          petId: null,
        },
      });

      // Preserve historical audit entries while clearing FK link to the deleted user
      await tx.auditLog.updateMany({
        where: { userId: id },
        data: { userId: null },
      });

      await tx.user.delete({ where: { id } });

      await tx.auditLog.create({
        data: {
          action: 'VENDOR_DELETED',
          userId: currentUser.id,
          metadata: JSON.stringify({
            deletedVendorId: id,
            deletedVendorName: existing.name,
            deletedVendorEmail: existing.email,
            previousStatus: existing.onboardingStatus,
          }),
        },
      });
    });

    return NextResponse.json({
      success: true,
      message: `Breeder / Seller "${existing.name}" deleted permanently.`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to delete breeder / seller' },
      { status: 500 }
    );
  }
}
