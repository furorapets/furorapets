import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { submitMedicalExamination, overwriteMedicalExamination } from '@/lib/medical-service';

export const dynamic = 'force-dynamic';

function validateMandatoryMedicalDocs(params: {
  documents?: any[];
  proofDocs?: any[];
  medicalCertUrl?: string;
  antigenPhotoUrl?: string;
}): string | null {
  const docs = Array.isArray(params.documents) ? params.documents : [];
  const proofs = Array.isArray(params.proofDocs)
    ? params.proofDocs.filter((p) => typeof p === 'string' && p.trim().length > 0)
    : [];
  const hasExplicitStructured =
    docs.length > 0 ||
    Boolean(params.medicalCertUrl && String(params.medicalCertUrl).trim()) ||
    Boolean(params.antigenPhotoUrl && String(params.antigenPhotoUrl).trim());

  const hasCert = hasExplicitStructured
    ? Boolean(params.medicalCertUrl && String(params.medicalCertUrl).trim()) ||
      docs.some((d) => d?.type === 'VET_MEDICAL_CERTIFICATE' && String(d?.fileUrl || '').trim())
    : proofs.length >= 1;

  const hasAntigen = hasExplicitStructured
    ? Boolean(params.antigenPhotoUrl && String(params.antigenPhotoUrl).trim()) ||
      docs.some((d) => d?.type === 'VET_VIRAL_TEST_REPORT' && String(d?.fileUrl || '').trim())
    : proofs.length >= 2;

  if (!hasCert && !hasAntigen) {
    return 'Both the stamped Veterinary Fitness Certificate and the Pickup Photo are mandatory before issuing Medical Clearance.';
  }
  if (!hasCert) {
    return 'Official Stamped Vet Fitness Certificate upload is mandatory before issuing Medical Clearance.';
  }
  if (!hasAntigen) {
    return 'Pickup Photo upload is mandatory before issuing Medical Clearance.';
  }
  return null;
}

// POST /api/medical - Submit medical examination results and documents
export async function POST(req: NextRequest) {
  try {
    const user = await assertRole(req, ['ADMIN', 'DELIVERY_AGENT']);
    const body = await req.json();

    const {
      orderId,
      petId,
      clinicId,
      result,
      reason,
      proofDocs = [],
      documents = [],
      vetClinicName,
      vetDoctorName,
      medicalCertUrl,
      antigenPhotoUrl,
      parvoTestResult,
      distemperTestResult,
      coronaTestResult,
      medicalNotes,
      notes,
      syncExtraMedicalDocs,
    } = body;

    if (!orderId || !result) {
      return NextResponse.json({ error: 'orderId and result are required' }, { status: 400 });
    }

    if (result === 'APPROVED') {
      const missingDocError = validateMandatoryMedicalDocs({
        documents,
        proofDocs,
        medicalCertUrl,
        antigenPhotoUrl,
      });
      if (missingDocError) {
        return NextResponse.json({ error: missingDocError }, { status: 400 });
      }
    }

    const res = await submitMedicalExamination({
      orderId,
      petId,
      clinicId,
      actorId: user.id,
      result,
      reason,
      proofDocs,
      documents,
      syncExtraMedicalDocs: Boolean(syncExtraMedicalDocs),
      vetClinicName,
      vetDoctorName,
      parvoTestResult,
      distemperTestResult,
      coronaTestResult,
      medicalNotes: medicalNotes ?? notes,
    });

    return NextResponse.json({ success: true, data: res }, { status: 201 });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json({ error: error?.message || 'Medical examination failed' }, { status: 400 });
  }
}

// PUT /api/medical - Admin Overwrite OR assigned Delivery Agent update of veterinary medical clearance/docs
export async function PUT(req: NextRequest) {
  try {
    const actor = await assertRole(req, ['ADMIN', 'DELIVERY_AGENT']);
    const body = await req.json();

    const {
      orderId,
      medicalRecordId,
      result,
      reason,
      proofDocs = [],
      documents = [],
      vetClinicName,
      vetDoctorName,
      clinicId,
      medicalCertUrl,
      antigenPhotoUrl,
      targetOrderStatus,
      parvoTestResult,
      distemperTestResult,
      coronaTestResult,
      medicalNotes,
      notes,
      syncExtraMedicalDocs,
    } = body;

    if (!orderId || !result) {
      return NextResponse.json({ success: false, error: 'orderId and result are required' }, { status: 400 });
    }

    if (actor.role === 'DELIVERY_AGENT') {
      const orderRecord = await prisma.order.findFirst({
        where: { OR: [{ id: orderId }, { orderId }] },
        select: { agentId: true, status: true },
      });
      if (!orderRecord) {
        return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
      }
      if (orderRecord.agentId !== actor.id) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized: Order is not assigned to your delivery account' },
          { status: 403 }
        );
      }
      if (['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(orderRecord.status)) {
        return NextResponse.json(
          { success: false, error: `Cannot update medical clearance once order is '${orderRecord.status}'.` },
          { status: 400 }
        );
      }
      if (result === 'APPROVED') {
        const missingDocError = validateMandatoryMedicalDocs({
          documents,
          proofDocs,
          medicalCertUrl,
          antigenPhotoUrl,
        });
        if (missingDocError) {
          return NextResponse.json({ success: false, error: missingDocError }, { status: 400 });
        }
      }
    }

    const res = await overwriteMedicalExamination({
      orderId,
      medicalRecordId,
      actorId: actor.id,
      result,
      reason,
      proofDocs,
      documents,
      syncExtraMedicalDocs: Boolean(syncExtraMedicalDocs),
      vetClinicName,
      vetDoctorName,
      clinicId,
      medicalCertUrl,
      parvoTestResult,
      distemperTestResult,
      coronaTestResult,
      medicalNotes: medicalNotes ?? notes,
      targetOrderStatus: actor.role === 'ADMIN' ? targetOrderStatus : undefined,
    });

    return NextResponse.json({
      success: true,
      data: res,
      message:
        actor.role === 'ADMIN'
          ? 'Medical examination record overwritten by Admin'
          : 'Medical clearance documents and clinic details updated cleanly.',
    });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to overwrite medical record' },
      { status: 400 }
    );
  }
}
