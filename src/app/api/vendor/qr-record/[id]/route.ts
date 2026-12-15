import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { calculateAge } from '@/lib/age-calculator';
import { VENDOR_ALLOWED_AUDIT_ACTIONS } from '@/lib/state-machine';
import QRCode from 'qrcode';

export const dynamic = 'force-dynamic';

function safeJsonArray(raw: any): any[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * GET /api/vendor/qr-record/[id]
 * Strictly Breeder-Scoped QR Verification Record for an assigned Order (FUR-ORD-...) or Pet (FUR-PET-...).
 * Stops strictly at Medical Area + Failed Pet Return tracking and NEVER exposes Customer PII or Delivery POD.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const actor = await assertRole(req, ['VENDOR', 'ADMIN']);
    const { id } = params;

    // Look up by Order ID / orderId first, then by Pet ID / petId
    let order = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderId: id }] },
      include: {
        category: { select: { id: true, name: true } },
        breed: { select: { id: true, name: true } },
        vendor: {
          select: {
            id: true,
            name: true,
            kennelRegNumber: true,
            address: true,
          },
        },
        agent: {
          select: { id: true, name: true, phone: true, assignedHub: true },
        },
        pet: {
          include: {
            category: { select: { id: true, name: true } },
            breed: { select: { id: true, name: true } },
            documents: { orderBy: { uploadedAt: 'desc' } },
            medicalRecords: { orderBy: { timestamp: 'desc' } },
            inspections: {
              orderBy: { timestamp: 'desc' },
              include: { agent: { select: { name: true, phone: true } } },
            },
          },
        },
        inspections: {
          orderBy: { timestamp: 'desc' },
          include: { agent: { select: { name: true, phone: true } } },
        },
        medicalRecords: { orderBy: { timestamp: 'desc' } },
        documents: { orderBy: { uploadedAt: 'desc' } },
        auditLogs: {
          orderBy: { timestamp: 'asc' },
          select: { id: true, action: true, fromState: true, toState: true, timestamp: true },
        },
      },
    });

    let directPet: any = null;
    if (!order) {
      directPet = await prisma.pet.findFirst({
        where: { OR: [{ id }, { petId: id }] },
        include: {
          category: { select: { id: true, name: true } },
          breed: { select: { id: true, name: true } },
          vendor: {
            select: {
              id: true,
              name: true,
              kennelRegNumber: true,
              address: true,
            },
          },
          documents: { orderBy: { uploadedAt: 'desc' } },
          medicalRecords: { orderBy: { timestamp: 'desc' } },
          inspections: {
            orderBy: { timestamp: 'desc' },
            include: { agent: { select: { name: true, phone: true } } },
          },
          order: {
            include: {
              category: { select: { id: true, name: true } },
              breed: { select: { id: true, name: true } },
              agent: { select: { id: true, name: true, phone: true, assignedHub: true } },
              inspections: {
                orderBy: { timestamp: 'desc' },
                include: { agent: { select: { name: true, phone: true } } },
              },
              medicalRecords: { orderBy: { timestamp: 'desc' } },
              documents: { orderBy: { uploadedAt: 'desc' } },
              auditLogs: {
                orderBy: { timestamp: 'asc' },
                select: { id: true, action: true, fromState: true, toState: true, timestamp: true },
              },
            },
          },
        },
      });
      if (directPet?.order) {
        order = { ...directPet.order, vendor: directPet.vendor, pet: directPet } as any;
      }
    }

    const ownerVendorId = order?.vendorId || directPet?.vendorId;
    if (!order && !directPet) {
      return NextResponse.json({ success: false, error: 'Breeder record not found' }, { status: 404 });
    }

    if (actor.role === 'VENDOR' && ownerVendorId !== actor.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Record does not belong to your breeder facility' },
        { status: 403 }
      );
    }

    const petObj = order?.pet || directPet || null;
    const cappedPetStatus =
      petObj && ['READY_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED'].includes(petObj.status)
        ? 'MEDICAL_APPROVED'
        : petObj?.status || null;

    const rawOrderStatus = order?.status || null;
    const isMedicalDone = rawOrderStatus
      ? ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(rawOrderStatus)
      : false;
    const isAtMedical = rawOrderStatus
      ? ['PICKUP_ACCEPTED', 'MEDICAL_CHECK'].includes(rawOrderStatus)
      : false;
    const cappedOrderStatus = rawOrderStatus
      ? isMedicalDone
        ? 'MEDICAL_APPROVED'
        : isAtMedical
        ? 'MEDICAL_CHECK'
        : rawOrderStatus
      : null;

    const voidStatuses = new Set(['VENDOR_REJECTED', 'INSPECTION_FAILED', 'MEDICAL_FAILED', 'CANCELLED_REFUNDED']);
    const discussed = order?.procurementCost ? Number(order.procurementCost) : 0;
    const isVoided = order ? voidStatuses.has(order.status) || order.vendorPayoutStatus === 'REFUNDED' : false;
    const isPaid = order?.vendorPayoutStatus === 'SETTLED';
    const paidAmount = isPaid ? discussed : 0;
    const pendingAmount = !isVoided && !isPaid ? discussed : 0;

    const preStageStatuses = new Set(['ORDER_RECEIVED', 'VENDOR_ASSIGNED', 'VENDOR_ACCEPTED', 'PET_ASSIGNED', 'PICKUP_ASSIGNED']);
    const rawInspections = (order?.inspections?.length ? order.inspections : petObj?.inspections) || [];
    const rawMedicalRecords = (order?.medicalRecords?.length ? order.medicalRecords : petObj?.medicalRecords) || [];
    const inspections = order && preStageStatuses.has(order.status)
      ? []
      : rawInspections.filter((r: any) => !petObj?.id || !r.petId || r.petId === petObj.id);
    const medicalRecords = order && preStageStatuses.has(order.status)
      ? []
      : rawMedicalRecords.filter((r: any) => !petObj?.id || !r.petId || r.petId === petObj.id);
    const latestInspection = inspections[0] || null;
    const latestMedical = medicalRecords[0] || null;

    const medicalOutcome: 'APPROVED' | 'FAILED' | 'PENDING' =
      latestMedical?.result === 'APPROVED' || isMedicalDone
        ? 'APPROVED'
        : latestMedical?.result === 'FAILED' || rawOrderStatus === 'MEDICAL_FAILED'
        ? 'FAILED'
        : 'PENDING';

    const clinicRecord = order?.clinicId
      ? await prisma.clinic.findUnique({ where: { id: order.clinicId }, select: { id: true, name: true, address: true, mapUrl: true, licenseNumber: true, doctorName: true, phone: true } })
      : null;

    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'breeder.furora.in';
    const proto = req.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https');
    const code = order?.orderId || petObj?.petId || id;
    const qrTargetUrl = `${proto}://${host}/vendor/qr/${encodeURIComponent(code)}`;
    const qrCodeDataUrl = await QRCode.toDataURL(qrTargetUrl, {
      margin: 2,
      width: 300,
      color: { dark: '#0f172a', light: '#ffffff' },
    });

    const docsCombined = [...(order?.documents || []), ...(petObj?.documents || [])].filter(
      (d: any) =>
        !['DELIVERY_HANDOVER_PHOTO', 'DELIVERY_SIGNED_REPORT', 'DELIVERY_REPORT', 'CUSTOMER_REFUND_PROOF'].includes(d.type) &&
        d.visibility !== 'ADMIN_ONLY'
    );

    const uniqueDocs: any[] = [];
    const seenUrls = new Set<string>();
    for (const d of docsCombined) {
      if (d?.fileUrl && !seenUrls.has(d.fileUrl)) {
        seenUrls.add(d.fileUrl);
        uniqueDocs.push({
          id: d.id,
          type: d.type,
          fileName: d.fileName,
          fileUrl: d.fileUrl,
          uploadedAt: d.uploadedAt,
        });
      }
    }

    const ageInfo = petObj?.dob ? calculateAge(petObj.dob) : null;
    const dt = order?.createdAt ? new Date(order.createdAt) : petObj?.createdAt ? new Date(petObj.createdAt) : new Date();
    const monthKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const monthLabel = dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

    return NextResponse.json({
      success: true,
      data: {
        code,
        qrTargetUrl,
        qrCodeDataUrl,
        monthKey,
        monthLabel,
        breeder: order?.vendor || directPet?.vendor || null,
        order: order
          ? {
              id: order.id,
              orderId: order.orderId,
              status: cappedOrderStatus,
              createdAt: order.createdAt,
              updatedAt: order.updatedAt,
              category: order.category,
              breed: order.breed,
              productOrPackage: order.productOrPackage,
              preferredGender: order.preferredGender,
              preferredColour: order.preferredColour,
              vendorAccepted: order.vendorAccepted,
              vendorDeclineReason: order.vendorDeclineReason,
              agent: order.agent,
              milestones: (order.auditLogs || []).filter((log: any) =>
                VENDOR_ALLOWED_AUDIT_ACTIONS.has(log.action)
              ),
            }
          : null,
        payment: {
          discussedAmount: discussed,
          receivedAmount: paidAmount,
          pendingAmount,
          isVoided,
          status: order?.vendorPayoutStatus || 'UNASSIGNED',
          ref: order?.vendorPayoutRef || null,
          settledAt: order?.vendorPayoutAt || null,
          notes: order?.vendorPayoutNotes || null,
        },
        pet: petObj
          ? {
              id: petObj.id,
              petId: petObj.petId,
              status: cappedPetStatus,
              rawReturnFlag: petObj.status === 'RETURNED',
              sex: petObj.sex,
              colour: petObj.colour,
              dob: petObj.dob,
              age: ageInfo?.formatted || null,
              microchipNumber: petObj.microchipNumber,
              fatherName: petObj.fatherName,
              motherName: petObj.motherName,
              kciRegistered: petObj.kciRegistered,
              photos: safeJsonArray(petObj.photos),
              kciDocuments: safeJsonArray(petObj.kciDocuments),
              fatherDocs: safeJsonArray(petObj.fatherDocs),
              motherDocs: safeJsonArray(petObj.motherDocs),
              category: petObj.category,
              breed: petObj.breed,
              returnConfirmedAt: petObj.returnConfirmedAt || null,
              returnConfirmedBy: petObj.returnConfirmedBy || null,
              returnNotes: petObj.returnNotes || null,
            }
          : null,
        pickupInspection: latestInspection
          ? {
              result: latestInspection.result,
              physicalCondition: latestInspection.physicalCondition,
              notes: latestInspection.notes,
              failureReason: latestInspection.failureReason,
              photos: safeJsonArray(latestInspection.photos),
              timestamp: latestInspection.timestamp,
              agent: latestInspection.agent || null,
              petPhotoAtPickup: order?.petPhotoAtPickup || null,
            }
          : order?.petPhotoAtPickup
          ? {
              result: 'PENDING',
              photos: [],
              petPhotoAtPickup: order.petPhotoAtPickup,
              timestamp: order.updatedAt,
            }
          : null,
        clinicInfo: clinicRecord
          ? {
              ...clinicRecord,
              name: order?.vetClinicName || clinicRecord.name,
              doctorName: order?.vetDoctorName || clinicRecord.doctorName,
              address: order?.clinicAddress || clinicRecord.address,
              mapUrl: order?.clinicMapUrl || clinicRecord.mapUrl,
            }
          : order?.vetClinicName
          ? {
              name: order.vetClinicName,
              doctorName: order.vetDoctorName,
              address: order.clinicAddress,
              mapUrl: order.clinicMapUrl,
            }
          : null,
        medicalCheck: {
          outcome: medicalOutcome,
          reason: latestMedical?.reason || null,
          medicalCertUrl: order?.medicalCertUrl || null,
          proofDocs: Array.from(
            new Set(
              [
                ...(order?.medicalCertUrl ? [order.medicalCertUrl] : []),
                ...safeJsonArray(latestMedical?.proofDocs),
              ].filter(Boolean)
            )
          ),
          timestamp: latestMedical?.timestamp || null,
        },
        failedPetReturn: {
          isFailed: medicalOutcome === 'FAILED' || petObj?.status === 'RETURNED' || latestInspection?.result === 'FAIL',
          petMarkedReturned: petObj?.status === 'RETURNED',
          physicallyReturnedToBreeder: Boolean(petObj?.returnConfirmedAt),
          returnConfirmedAt: petObj?.returnConfirmedAt || null,
          returnConfirmedBy: petObj?.returnConfirmedBy || null,
          returnNotes: petObj?.returnNotes || null,
        },
        documents: uniqueDocs,
        customerInfo: null,
        deliveryRecord: null,
      },
    });
  } catch (error: any) {
    return rbacErrorResponse(error);
  }
}
