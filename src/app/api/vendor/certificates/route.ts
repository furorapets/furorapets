import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import {
  evaluateBreederCompliance,
  getActiveAdminEmails,
  checkAndSendBreederExpiryAlerts,
  parseDocReviewStatus,
  getDaysUntilExpiry,
  type DocReviewMap,
} from '@/lib/breeder-compliance';
import { sendCertificateRenewedEmail } from '@/lib/email';

export const dynamic = 'force-dynamic';

const APP_BASE_URL = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://breeder.furora.in').replace(/\/+$/, '');

function parseDateSafe(input: string | Date | null | undefined): Date | null | undefined {
  if (input === undefined) return undefined;
  if (input === null || input === '') return null;
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function toDayString(input: string | Date | null | undefined): string {
  if (!input) return '';
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  }
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
}

function isDateExpired(input: string | Date | null | undefined): boolean {
  const { valid, daysRemaining } = getDaysUntilExpiry(input);
  return valid && daysRemaining <= 0;
}

function parseOtherDocsArray(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function getOtherDocKey(doc: any, idx: number): string {
  const rawId = doc?.id ? String(doc.id).trim() : '';
  return rawId ? `other:${rawId}` : `other:${idx}`;
}

/**
 * GET /api/vendor/certificates?vendorId=...
 * Returns the breeder/seller's current certificates, expiry dates, review lock status, and compliance summary.
 */
export async function GET(req: NextRequest) {
  try {
    const actor = await assertRole(req, ['VENDOR', 'ADMIN']);
    const { searchParams } = new URL(req.url);
    const requestedId = searchParams.get('vendorId');
    const targetId = actor.role === 'ADMIN' && requestedId ? requestedId : actor.id;

    const vendor = await prisma.user.findUnique({
      where: { id: targetId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        onboardingStatus: true,
        onboardingNotes: true,
        docReviewStatus: true,
        kennelRegNumber: true,
        kennelRegExpiry: true,
        kennelRegDoc: true,
        kciExpiryDate: true,
        tradeLicenseNumber: true,
        tradeLicenseExpiry: true,
        tradeLicenseDoc: true,
        govIdDoc: true,
        vetAffiliationDoc: true,
        bankDetailsDoc: true,
        otherDocs: true,
      },
    });

    if (!vendor || vendor.role !== 'VENDOR') {
      return NextResponse.json({ success: false, error: 'Breeder / Seller not found' }, { status: 404 });
    }

    const compliance = evaluateBreederCompliance(vendor);
    const docReviewStatus = parseDocReviewStatus(vendor.docReviewStatus);
    return NextResponse.json(
      {
        success: true,
        data: {
          ...vendor,
          docReviewStatus,
          compliance,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    return rbacErrorResponse(error);
  }
}

/**
 * PUT /api/vendor/certificates
 * - ADMIN: can update/replace any certificate directly (marks updated docs VERIFIED).
 * - VENDOR: can ONLY replace/renew certificates that are EXPIRED or explicitly flagged NEEDS_UPDATE by Admin
 *   (or add brand-new supporting certificates). Replacing/renewing any document moves that document to
 *   PENDING_REVIEW and transitions onboardingStatus to PENDING so Admin must manually inspect & approve.
 */
export async function PUT(req: NextRequest) {
  try {
    const actor = await assertRole(req, ['VENDOR', 'ADMIN']);
    const body = await req.json();

    const targetVendorId = actor.role === 'ADMIN' && body.vendorId ? String(body.vendorId) : actor.id;

    const existing = await prisma.user.findUnique({
      where: { id: targetVendorId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        onboardingStatus: true,
        onboardingNotes: true,
        docReviewStatus: true,
        kennelRegNumber: true,
        kennelRegExpiry: true,
        kennelRegDoc: true,
        kciExpiryDate: true,
        tradeLicenseNumber: true,
        tradeLicenseExpiry: true,
        tradeLicenseDoc: true,
        otherDocs: true,
        certAlertLog: true,
      },
    });

    if (!existing || existing.role !== 'VENDOR') {
      return NextResponse.json({ success: false, error: 'Breeder / Seller not found' }, { status: 404 });
    }

    const reviewMap: DocReviewMap = parseDocReviewStatus(existing.docReviewStatus);
    const existingOtherDocs = parseOtherDocsArray(existing.otherDocs);
    const nowIso = new Date().toISOString();
    const isVendorLockedMode =
      actor.role === 'VENDOR' &&
      (existing.onboardingStatus === 'APPROVED' || existing.onboardingStatus === 'PENDING');

    const parsedKennelExp = parseDateSafe(body.kennelRegExpiry);
    const parsedKciExp = parseDateSafe(body.kciExpiryDate);
    const parsedTradeExp = parseDateSafe(body.tradeLicenseExpiry);

    const existingKennelExpDay = toDayString(existing.kennelRegExpiry);
    const existingKciExpDay = toDayString(existing.kciExpiryDate);
    const existingTradeExpDay = toDayString(existing.tradeLicenseExpiry);

    const incomingKennelDoc =
      body.kennelRegDoc !== undefined ? (body.kennelRegDoc ? String(body.kennelRegDoc).trim() : null) : existing.kennelRegDoc;
    const incomingKennelNum =
      body.kennelRegNumber !== undefined ? (body.kennelRegNumber ? String(body.kennelRegNumber).trim() : null) : existing.kennelRegNumber;
    const incomingTradeDoc =
      body.tradeLicenseDoc !== undefined ? (body.tradeLicenseDoc ? String(body.tradeLicenseDoc).trim() : null) : existing.tradeLicenseDoc;

    const kennelDocChanged = body.kennelRegDoc !== undefined && (incomingKennelDoc || null) !== (existing.kennelRegDoc || null);
    const kennelNumChanged = body.kennelRegNumber !== undefined && (incomingKennelNum || null) !== (existing.kennelRegNumber || null);
    const kennelExpChanged = parsedKennelExp !== undefined && toDayString(parsedKennelExp) !== existingKennelExpDay;
    const kennelAnyChanged = kennelDocChanged || kennelNumChanged || kennelExpChanged;

    const kciExpChanged = parsedKciExp !== undefined && toDayString(parsedKciExp) !== existingKciExpDay;

    const tradeDocChanged = body.tradeLicenseDoc !== undefined && (incomingTradeDoc || null) !== (existing.tradeLicenseDoc || null);
    const tradeExpChanged = parsedTradeExp !== undefined && toDayString(parsedTradeExp) !== existingTradeExpDay;
    const tradeAnyChanged = tradeDocChanged || tradeExpChanged;

    const kennelExpired = isDateExpired(existing.kennelRegExpiry);
    const kennelFlagged = reviewMap.kennelRegDoc?.status === 'NEEDS_UPDATE';
    const kennelEditableForVendor = !existing.kennelRegDoc || kennelExpired || kennelFlagged;

    const kciExpired = isDateExpired(existing.kciExpiryDate);
    const kciFlagged = reviewMap.kciCert?.status === 'NEEDS_UPDATE';
    const kciEditableForVendor = !existing.kciExpiryDate || kciExpired || kciFlagged;

    const tradeExpired = isDateExpired(existing.tradeLicenseExpiry);
    const tradeFlagged = reviewMap.tradeLicenseDoc?.status === 'NEEDS_UPDATE';
    const tradeEditableForVendor = !existing.tradeLicenseDoc || tradeExpired || tradeFlagged;

    if (isVendorLockedMode) {
      if (kennelAnyChanged && !kennelEditableForVendor) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Your approved AWBI Registration Certificate is locked and cannot be replaced unless it is expired or flagged by Admin HQ.',
          },
          { status: 403 }
        );
      }
      if (kciExpChanged && !kciEditableForVendor) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Your approved KCI expiry record is locked and cannot be modified unless it is expired or flagged by Admin HQ.',
          },
          { status: 403 }
        );
      }
      if (tradeAnyChanged && !tradeEditableForVendor) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Your approved Municipal / Trade License is locked and cannot be replaced unless it is expired or flagged by Admin HQ.',
          },
          { status: 403 }
        );
      }
    }

    const updateData: any = {};
    const renewedItems: Array<{ label: string; expiryDate?: string | null; docUrl?: string | null }> = [];
    const nextReviewMap: DocReviewMap = { ...reviewMap };

    if (kennelNumChanged) {
      updateData.kennelRegNumber = incomingKennelNum;
    }
    if (kennelDocChanged) {
      updateData.kennelRegDoc = incomingKennelDoc;
    }
    if (kennelExpChanged) {
      updateData.kennelRegExpiry = parsedKennelExp;
    }
    if (kennelAnyChanged) {
      const nextKennelExpDay = kennelExpChanged ? toDayString(parsedKennelExp) : existingKennelExpDay;
      renewedItems.push({
        label: 'AWBI Registration Certificate',
        expiryDate: nextKennelExpDay || null,
        docUrl: incomingKennelDoc || existing.kennelRegDoc,
      });
      nextReviewMap.kennelRegDoc = {
        status: actor.role === 'ADMIN' ? 'VERIFIED' : 'PENDING_REVIEW',
        updatedAt: nowIso,
        updatedBy: actor.id,
      };
    }

    if (kciExpChanged) {
      updateData.kciExpiryDate = parsedKciExp;
      renewedItems.push({
        label: 'KCI Registration Certificate',
        expiryDate: toDayString(parsedKciExp) || null,
      });
      nextReviewMap.kciCert = {
        status: actor.role === 'ADMIN' ? 'VERIFIED' : 'PENDING_REVIEW',
        updatedAt: nowIso,
        updatedBy: actor.id,
      };
    }

    if (tradeDocChanged) {
      updateData.tradeLicenseDoc = incomingTradeDoc;
    }
    if (tradeExpChanged) {
      updateData.tradeLicenseExpiry = parsedTradeExp;
    }
    if (tradeAnyChanged) {
      const nextTradeExpDay = tradeExpChanged ? toDayString(parsedTradeExp) : existingTradeExpDay;
      renewedItems.push({
        label: 'Municipal / AWBI Trade License',
        expiryDate: nextTradeExpDay || null,
        docUrl: incomingTradeDoc || existing.tradeLicenseDoc,
      });
      nextReviewMap.tradeLicenseDoc = {
        status: actor.role === 'ADMIN' ? 'VERIFIED' : 'PENDING_REVIEW',
        updatedAt: nowIso,
        updatedBy: actor.id,
      };
    }

    if (body.otherDocs !== undefined) {
      const normalizedOther = Array.isArray(body.otherDocs) ? body.otherDocs : [];
      const existingByKey = new Map<string, { doc: any; idx: number }>();
      existingOtherDocs.forEach((doc, idx) => {
        existingByKey.set(getOtherDocKey(doc, idx), { doc, idx });
      });

      const incomingKeys = new Set<string>();
      for (let i = 0; i < normalizedOther.length; i++) {
        const doc = normalizedOther[i];
        const key = getOtherDocKey(doc, i);
        incomingKeys.add(key);

        const prevEntry = existingByKey.get(key);
        const cleanName = String(doc?.name || `Supporting Document ${i + 1}`).trim();
        const cleanUrl = String(doc?.url || doc?.fileUrl || '').trim();
        const cleanExp = toDayString(doc?.expiryDate || doc?.expiresAt);

        if (prevEntry) {
          const prevDoc = prevEntry.doc;
          const prevName = String(prevDoc?.name || '').trim();
          const prevUrl = String(prevDoc?.url || prevDoc?.fileUrl || '').trim();
          const prevExp = toDayString(prevDoc?.expiryDate || prevDoc?.expiresAt);
          const changed = cleanName !== prevName || cleanUrl !== prevUrl || cleanExp !== prevExp;

          if (changed) {
            const isExpired = isDateExpired(prevDoc?.expiryDate || prevDoc?.expiresAt);
            const isFlagged = reviewMap[key]?.status === 'NEEDS_UPDATE';
            if (isVendorLockedMode && prevUrl && !isExpired && !isFlagged) {
              return NextResponse.json(
                {
                  success: false,
                  error: `Approved document "${prevName || cleanName}" is locked and cannot be replaced unless it is expired or flagged by Admin HQ.`,
                },
                { status: 403 }
              );
            }
            renewedItems.push({
              label: cleanName,
              expiryDate: cleanExp || null,
              docUrl: cleanUrl || null,
            });
            nextReviewMap[key] = {
              status: actor.role === 'ADMIN' ? 'VERIFIED' : 'PENDING_REVIEW',
              updatedAt: nowIso,
              updatedBy: actor.id,
            };
          }
        } else if (cleanUrl || cleanExp) {
          renewedItems.push({
            label: cleanName,
            expiryDate: cleanExp || null,
            docUrl: cleanUrl || null,
          });
          nextReviewMap[key] = {
            status: actor.role === 'ADMIN' ? 'VERIFIED' : 'PENDING_REVIEW',
            updatedAt: nowIso,
            updatedBy: actor.id,
          };
        }
      }

      // Block deleting approved non-expired, non-flagged supporting docs by vendor
      if (isVendorLockedMode) {
        for (let idx = 0; idx < existingOtherDocs.length; idx++) {
          const prevDoc = existingOtherDocs[idx];
          const key = getOtherDocKey(prevDoc, idx);
          const prevUrl = String(prevDoc?.url || prevDoc?.fileUrl || '').trim();
          if (!incomingKeys.has(key) && prevUrl) {
            const isExpired = isDateExpired(prevDoc?.expiryDate || prevDoc?.expiresAt);
            const isFlagged = reviewMap[key]?.status === 'NEEDS_UPDATE';
            if (!isExpired && !isFlagged) {
              const prevName = String(prevDoc?.name || `Supporting Document ${idx + 1}`).trim();
              return NextResponse.json(
                {
                  success: false,
                  error: `Approved document "${prevName}" is locked and cannot be removed unless it is expired or flagged by Admin HQ.`,
                },
                { status: 403 }
              );
            }
          }
        }
      }

      updateData.otherDocs = JSON.stringify(normalizedOther);
    }

    if (actor.role === 'VENDOR' && renewedItems.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'No eligible expired or flagged documents were changed. Approved documents remain locked until expiry.',
        },
        { status: 400 }
      );
    }

    // Validate resulting compliance before saving if vendor themselves triggered renewal of an expired cert
    const previewVendor = { ...existing, ...updateData };
    const previewCompliance = evaluateBreederCompliance(previewVendor);

    if (actor.role === 'VENDOR' && previewCompliance.hasExpiredCert) {
      const stillExpired = previewCompliance.expiredCerts
        .map((c) => `${c.label} (${c.expiryDate})`)
        .join(', ');
      return NextResponse.json(
        {
          success: false,
          error: `Please provide a future valid expiry date for all expired certificate(s): ${stillExpired}`,
          compliance: previewCompliance,
        },
        { status: 400 }
      );
    }

    updateData.docReviewStatus = JSON.stringify(nextReviewMap);
    // Clear stale alert log entries whenever expiry dates change so future alerts re-arm cleanly
    updateData.certAlertLog = '{}';

    // CRITICAL: Vendor self-renewal / replacement NEVER auto-approves — requires manual Admin review & approval!
    if (actor.role === 'VENDOR' && renewedItems.length > 0) {
      const itemLabels = renewedItems.map((i) => i.label).join(', ');
      updateData.onboardingStatus = 'PENDING';
      updateData.onboardingNotes = `Breeder submitted updated document(s) for manual Admin review: ${itemLabels}`;
    }

    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: updateData,
      select: {
        id: true,
        name: true,
        email: true,
        onboardingStatus: true,
        onboardingNotes: true,
        docReviewStatus: true,
        kennelRegNumber: true,
        kennelRegExpiry: true,
        kennelRegDoc: true,
        kciExpiryDate: true,
        tradeLicenseNumber: true,
        tradeLicenseExpiry: true,
        tradeLicenseDoc: true,
        otherDocs: true,
      },
    });

    // Archive updated certificates in Document audit table
    const docsToArchive: Array<{ type: string; fileName: string; fileUrl: string }> = [];
    if (kennelDocChanged && incomingKennelDoc) {
      docsToArchive.push({
        type: 'KENNEL_REGISTRATION_CERTIFICATE_RENEWED',
        fileName: `Renewed-Kennel-Reg-${updated.name}.pdf`,
        fileUrl: incomingKennelDoc,
      });
    }
    if (tradeDocChanged && incomingTradeDoc) {
      docsToArchive.push({
        type: 'BREEDER_TRADE_LICENSE_RENEWED',
        fileName: `Renewed-Trade-License-${updated.name}.pdf`,
        fileUrl: incomingTradeDoc,
      });
    }
    for (const d of docsToArchive) {
      await prisma.document.create({
        data: {
          type: d.type,
          visibility: 'ADMIN_ONLY',
          fileName: d.fileName,
          fileUrl: d.fileUrl,
          uploadedById: actor.id,
        },
      });
    }

    await prisma.auditLog.create({
      data: {
        userId: actor.id,
        action:
          actor.role === 'VENDOR'
            ? 'BREEDER_CERTIFICATES_SUBMITTED_FOR_REVIEW'
            : 'BREEDER_CERTIFICATES_RENEWED',
        metadata: JSON.stringify({
          breederId: updated.id,
          breederName: updated.name,
          updatedByRole: actor.role,
          newOnboardingStatus: updated.onboardingStatus,
          renewedItems,
        }),
      },
    });

    const finalCompliance = evaluateBreederCompliance(updated);

    // Send confirmation emails to both Breeder & Admins
    if (renewedItems.length > 0) {
      const roleLabel =
        actor.role === 'ADMIN'
          ? 'Furora Admin HQ'
          : 'Breeder / Seller Update (Pending Manual Admin Approval)';
      if (updated.email && updated.email.includes('@')) {
        await sendCertificateRenewedEmail({
          to: updated.email,
          recipientRole: 'BREEDER',
          breederName: updated.name,
          updatedByRole: roleLabel,
          renewedItems,
          actionUrl: `${APP_BASE_URL}/vendor`,
        }).catch(() => {});
      }

      const adminEmails = await getActiveAdminEmails();
      for (const adminEmail of adminEmails) {
        await sendCertificateRenewedEmail({
          to: adminEmail,
          recipientRole: 'ADMIN',
          breederName: updated.name,
          updatedByRole: roleLabel,
          renewedItems,
          actionUrl: `${APP_BASE_URL}/admin/vendors?q=${encodeURIComponent(updated.name)}`,
        }).catch(() => {});
      }
    }

    await checkAndSendBreederExpiryAlerts({ force: true, vendorId: updated.id }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        requiresAdminApproval: actor.role === 'VENDOR' && renewedItems.length > 0,
        data: {
          ...updated,
          docReviewStatus: parseDocReviewStatus(updated.docReviewStatus),
          compliance: finalCompliance,
        },
        message:
          actor.role === 'VENDOR'
            ? 'Updated document(s) submitted for manual Admin review. Your account will be reactivated once Furora Admin HQ verifies and approves them.'
            : 'Compliance certificate details updated cleanly.',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    return rbacErrorResponse(error);
  }
}
