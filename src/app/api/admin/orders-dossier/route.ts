import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { getRealEmail } from '@/lib/email-utils';

export const dynamic = 'force-dynamic';

function toIstMonthKey(input: Date | string | null | undefined): string {
  if (!input) return '';
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  })
    .format(dt)
    .slice(0, 7);
}

// GET /api/admin/orders-dossier?id=<orderIdOrCuid> OR ?ids=id1,id2 OR ?scope=completed|all|active|failed&month=YYYY-MM
// Strictly ADMIN-only: returns complete order provenance with every user, breeder,
// agent, clinic, pet, inspection, medical, delivery, and order document for inspection & printing.
export async function GET(req: NextRequest) {
  try {
    await assertRole(req, ['ADMIN']);

    const url = new URL(req.url);
    const id = url.searchParams.get('id')?.trim();
    const idsRaw = url.searchParams.get('ids')?.trim();
    const ids = idsRaw
      ? idsRaw
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 100)
      : [];
    const scope = (url.searchParams.get('scope')?.trim() || 'completed').toLowerCase();
    const monthParam = url.searchParams.get('month')?.trim() || '';

    const where: any = id
      ? { OR: [{ id }, { orderId: id }] }
      : ids.length > 0
      ? { OR: [{ id: { in: ids } }, { orderId: { in: ids } }] }
      : scope === 'all'
      ? {}
      : scope === 'active'
      ? {
          status: {
            notIn: [
              'DELIVERY_COMPLETED',
              'CANCELLED_REFUNDED',
              'MEDICAL_FAILED',
              'INSPECTION_FAILED',
              'VENDOR_REJECTED',
            ],
          },
        }
      : scope === 'failed'
      ? {
          status: {
            in: ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED', 'CANCELLED_REFUNDED'],
          },
        }
      : { status: 'DELIVERY_COMPLETED' };

    const orders = await prisma.order.findMany({
      where,
      select: {
        id: true,
        orderId: true,
        status: true,
        productOrPackage: true,
        paymentStatus: true,
        paymentMode: true,
        orderSource: true,
        adCampaign: true,
        totalAmount: true,
        advancePaid: true,
        preferredGender: true,
        preferredColour: true,
        internalNotes: true,
        customerId: true,
        customerName: true,
        customerContact: true,
        customerEmail: true,
        deliveryAddress: true,
        vendorId: true,
        vendorAccepted: true,
        vendorDeclineReason: true,
        agentId: true,
        petId: true,
        petPhotoAtPickup: true,
        clinicId: true,
        vetClinicName: true,
        vetDoctorName: true,
        clinicAddress: true,
        clinicMapUrl: true,
        medicalCertUrl: true,
        estimatedDeliveryTime: true,
        procurementCost: true,
        vendorPayoutStatus: true,
        vendorPayoutRef: true,
        vendorPayoutAt: true,
        vendorPayoutNotes: true,
        vendorPayoutProofUrl: true,
        createdByName: true,
        createdByRole: true,
        refundAmount: true,
        refundRef: true,
        refundReason: true,
        refundProofUrl: true,
        refundedAt: true,
        deliveryOtpVerifiedAt: true,
        createdAt: true,
        updatedAt: true,
        category: { select: { id: true, name: true } },
        breed: { select: { id: true, name: true } },
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            address: true,
            staffDocs: true,
            createdAt: true,
          },
        },
        vendor: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            address: true,
            mapUrl: true,
            secondaryAddress: true,
            secondaryMapUrl: true,
            kennelRegNumber: true,
            kennelRegDoc: true,
            kennelRegExpiry: true,
            kciExpiryDate: true,
            tradeLicenseNumber: true,
            tradeLicenseExpiry: true,
            govIdDoc: true,
            tradeLicenseDoc: true,
            vetAffiliationDoc: true,
            otherDocs: true,
            staffDocs: true,
            bankDetailsDoc: true,
            bankAccountName: true,
            bankAccountNumber: true,
            bankIfsc: true,
            bankName: true,
            bankVerified: true,
            bankVerifiedAt: true,
            onboardingStatus: true,
          },
        },
        agent: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            assignedHub: true,
            address: true,
            govIdDoc: true,
            staffDocs: true,
          },
        },
        clinic: {
          select: {
            id: true,
            name: true,
            address: true,
            mapUrl: true,
            licenseNumber: true,
            doctorName: true,
            phone: true,
            documents: true,
            notes: true,
          },
        },
        pet: {
          select: {
            id: true,
            petId: true,
            dob: true,
            sex: true,
            colour: true,
            microchipNumber: true,
            otherDetails: true,
            photos: true,
            videos: true,
            fatherName: true,
            fatherPhoto: true,
            fatherVideo: true,
            fatherDocs: true,
            motherName: true,
            motherPhoto: true,
            motherVideo: true,
            motherDocs: true,
            kciRegistered: true,
            kciDocuments: true,
            inventoryOwner: true,
            status: true,
            returnConfirmedAt: true,
            returnNotes: true,
          },
        },
        inspections: {
          orderBy: { timestamp: 'desc' },
          select: {
            id: true,
            petId: true,
            result: true,
            failureReason: true,
            physicalCondition: true,
            notes: true,
            photos: true,
            video: true,
            timestamp: true,
            agent: { select: { name: true, email: true, phone: true } },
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
            petId: true,
            type: true,
            visibility: true,
            fileName: true,
            fileUrl: true,
            fileSize: true,
            uploadedAt: true,
            uploadedBy: { select: { name: true, role: true } },
          },
        },
        deliveryRecord: {
          select: {
            id: true,
            status: true,
            photo: true,
            video: true,
            photoWithCustomer: true,
            customerIdCaptured: true,
            signedDeliveryReport: true,
            customerAcknowledgement: true,
            dateTime: true,
            agent: { select: { name: true, email: true, phone: true } },
          },
        },
        certificate: {
          select: {
            certificateId: true,
            verificationUrl: true,
            issuedAt: true,
          },
        },
        auditLogs: {
          orderBy: { timestamp: 'asc' },
          take: 100,
          select: {
            id: true,
            action: true,
            fromState: true,
            toState: true,
            metadata: true,
            timestamp: true,
            user: { select: { name: true, role: true } },
          },
        },
      },
      orderBy: id ? undefined : { updatedAt: 'desc' },
    });

    if (id && orders.length === 0) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const availableMonthsSet = new Set<string>();
    const sanitizedOrdersAll = orders.map((o: any) => {
      const refDate =
        scope === 'completed'
          ? o.deliveryRecord?.dateTime || o.updatedAt || o.createdAt
          : o.createdAt;
      const monthKey = toIstMonthKey(refDate);
      if (monthKey) availableMonthsSet.add(monthKey);
      return {
        ...o,
        _monthKey: monthKey,
        customerEmail: getRealEmail(o.customerEmail),
        customer: o.customer
          ? { ...o.customer, email: getRealEmail(o.customer.email) }
          : null,
      };
    });

    const filteredOrders =
      !id && ids.length === 0 && monthParam && /^\d{4}-\d{2}$/.test(monthParam)
        ? sanitizedOrdersAll.filter((o: any) => o._monthKey === monthParam)
        : sanitizedOrdersAll;

    const availableMonths = Array.from(availableMonthsSet).sort((a, b) => b.localeCompare(a));

    return NextResponse.json(
      { success: true, data: filteredOrders, availableMonths },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return rbacErrorResponse(error);
  }
}
