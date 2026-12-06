import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import {
  evaluateBreederCompliance,
  getActiveAdminEmails,
  checkAndSendBreederExpiryAlerts,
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

/**
 * GET /api/vendor/certificates?vendorId=...
 * Returns the breeder/seller's current certificates, expiry dates, and compliance summary.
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
        kennelRegNumber: true,
        kennelRegExpiry: true,
        kennelRegDoc: true,
        kciExpiryDate: true,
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
    return NextResponse.json({
      success: true,
      data: {
        ...vendor,
        compliance,
      },
    });
  } catch (error: any) {
    return rbacErrorResponse(error);
  }
}

/**
 * PUT /api/vendor/certificates
 * Allows the Breeder/Seller (for their own facility) or Admin (for any breeder)
 * to upload renewed certificates and expiry dates, clears expiry blocks, and sends confirmation emails to both.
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
        kennelRegNumber: true,
        kennelRegExpiry: true,
        kennelRegDoc: true,
        kciExpiryDate: true,
        tradeLicenseExpiry: true,
        tradeLicenseDoc: true,
        otherDocs: true,
        certAlertLog: true,
      },
    });

    if (!existing || existing.role !== 'VENDOR') {
      return NextResponse.json({ success: false, error: 'Breeder / Seller not found' }, { status: 404 });
    }

    const parsedKennelExp = parseDateSafe(body.kennelRegExpiry);
    const parsedKciExp = parseDateSafe(body.kciExpiryDate);
    const parsedTradeExp = parseDateSafe(body.tradeLicenseExpiry);

    const updateData: any = {};
    const renewedItems: Array<{ label: string; expiryDate?: string | null; docUrl?: string | null }> = [];

    if (body.kennelRegNumber !== undefined) {
      updateData.kennelRegNumber = body.kennelRegNumber ? String(body.kennelRegNumber).trim() : null;
    }
    if (body.kennelRegDoc !== undefined) {
      updateData.kennelRegDoc = body.kennelRegDoc ? String(body.kennelRegDoc).trim() : null;
    }
    if (parsedKennelExp !== undefined) {
      updateData.kennelRegExpiry = parsedKennelExp;
      renewedItems.push({
        label: 'AWBI / Kennel Registration Certificate',
        expiryDate: parsedKennelExp ? parsedKennelExp.toISOString().split('T')[0] : null,
        docUrl: body.kennelRegDoc || existing.kennelRegDoc,
      });
    } else if (body.kennelRegDoc && body.kennelRegDoc !== existing.kennelRegDoc) {
      renewedItems.push({
        label: 'AWBI / Kennel Registration Certificate',
        expiryDate: existing.kennelRegExpiry ? existing.kennelRegExpiry.toISOString().split('T')[0] : null,
        docUrl: body.kennelRegDoc,
      });
    }

    if (parsedKciExp !== undefined) {
      updateData.kciExpiryDate = parsedKciExp;
      renewedItems.push({
        label: 'KCI Registration Certificate',
        expiryDate: parsedKciExp ? parsedKciExp.toISOString().split('T')[0] : null,
      });
    }

    if (body.tradeLicenseDoc !== undefined) {
      updateData.tradeLicenseDoc = body.tradeLicenseDoc ? String(body.tradeLicenseDoc).trim() : null;
    }
    if (parsedTradeExp !== undefined) {
      updateData.tradeLicenseExpiry = parsedTradeExp;
      renewedItems.push({
        label: 'Municipal / AWBI Trade License',
        expiryDate: parsedTradeExp ? parsedTradeExp.toISOString().split('T')[0] : null,
        docUrl: body.tradeLicenseDoc || existing.tradeLicenseDoc,
      });
    } else if (body.tradeLicenseDoc && body.tradeLicenseDoc !== existing.tradeLicenseDoc) {
      renewedItems.push({
        label: 'Municipal / AWBI Trade License',
        expiryDate: existing.tradeLicenseExpiry ? existing.tradeLicenseExpiry.toISOString().split('T')[0] : null,
        docUrl: body.tradeLicenseDoc,
      });
    }

    if (body.otherDocs !== undefined) {
      const normalizedOther = Array.isArray(body.otherDocs) ? body.otherDocs : [];
      updateData.otherDocs = JSON.stringify(normalizedOther);
      normalizedOther.forEach((doc: any, idx: number) => {
        if (doc?.expiryDate || doc?.url) {
          renewedItems.push({
            label: doc.name || `Supporting Certificate #${idx + 1}`,
            expiryDate: doc.expiryDate || null,
            docUrl: doc.url || null,
          });
        }
      });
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

    // Clear stale alert log entries whenever expiry dates change so future alerts re-arm cleanly
    updateData.certAlertLog = '{}';

    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: updateData,
      select: {
        id: true,
        name: true,
        email: true,
        onboardingStatus: true,
        kennelRegNumber: true,
        kennelRegExpiry: true,
        kennelRegDoc: true,
        kciExpiryDate: true,
        tradeLicenseExpiry: true,
        tradeLicenseDoc: true,
        otherDocs: true,
      },
    });

    // Archive updated certificates in Document audit table
    const docsToArchive: Array<{ type: string; fileName: string; fileUrl: string }> = [];
    if (body.kennelRegDoc && body.kennelRegDoc !== existing.kennelRegDoc) {
      docsToArchive.push({
        type: 'KENNEL_REGISTRATION_CERTIFICATE_RENEWED',
        fileName: `Renewed-Kennel-Reg-${updated.name}.pdf`,
        fileUrl: String(body.kennelRegDoc),
      });
    }
    if (body.tradeLicenseDoc && body.tradeLicenseDoc !== existing.tradeLicenseDoc) {
      docsToArchive.push({
        type: 'BREEDER_TRADE_LICENSE_RENEWED',
        fileName: `Renewed-Trade-License-${updated.name}.pdf`,
        fileUrl: String(body.tradeLicenseDoc),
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
        action: 'BREEDER_CERTIFICATES_RENEWED',
        metadata: JSON.stringify({
          breederId: updated.id,
          breederName: updated.name,
          updatedByRole: actor.role,
          renewedItems,
        }),
      },
    });

    const finalCompliance = evaluateBreederCompliance(updated);

    // Send confirmation emails to both Breeder & Admins
    if (renewedItems.length > 0) {
      const roleLabel = actor.role === 'ADMIN' ? 'Furora Admin HQ' : 'Breeder / Seller Self-Renewal';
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

    // Re-evaluate expiry alerts (e.g., if renewed to within 7 days, trigger 7-day notice)
    await checkAndSendBreederExpiryAlerts({ force: true, vendorId: updated.id }).catch(() => {});

    return NextResponse.json({
      success: true,
      data: {
        ...updated,
        compliance: finalCompliance,
      },
      message: 'Compliance certificate details updated cleanly.',
    });
  } catch (error: any) {
    return rbacErrorResponse(error);
  }
}
