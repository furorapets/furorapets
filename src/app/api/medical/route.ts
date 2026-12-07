import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { submitMedicalExamination, overwriteMedicalExamination } from '@/lib/medical-service';

export const dynamic = 'force-dynamic';

// POST /api/medical - Submit medical examination results and documents
export async function POST(req: NextRequest) {
  try {
    const user = await assertRole(req, ['ADMIN', 'DELIVERY_AGENT']);
    const body = await req.json();

    const {
      orderId,
      petId,
      result,
      reason,
      proofDocs = [],
      documents = [],
      vetClinicName,
      vetDoctorName,
      parvoTestResult,
      distemperTestResult,
      coronaTestResult,
      medicalNotes,
    } = body;

    if (!orderId || !result) {
      return NextResponse.json({ error: 'orderId and result are required' }, { status: 400 });
    }

    const res = await submitMedicalExamination({
      orderId,
      petId,
      actorId: user.id,
      result,
      reason,
      proofDocs,
      documents,
      vetClinicName,
      vetDoctorName,
      parvoTestResult,
      distemperTestResult,
      coronaTestResult,
      medicalNotes,
    });

    return NextResponse.json({ success: true, data: res }, { status: 201 });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json({ error: error?.message || 'Medical examination failed' }, { status: 400 });
  }
}

// PUT /api/medical - Admin Overwrite existing medical exam record, verdict, failure reason & proof docs
export async function PUT(req: NextRequest) {
  try {
    const admin = await assertRole(req, ['ADMIN']);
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
      targetOrderStatus,
    } = body;

    if (!orderId || !result) {
      return NextResponse.json({ success: false, error: 'orderId and result are required' }, { status: 400 });
    }

    const res = await overwriteMedicalExamination({
      orderId,
      medicalRecordId,
      actorId: admin.id,
      result,
      reason,
      proofDocs,
      documents,
      vetClinicName,
      vetDoctorName,
      clinicId,
      medicalCertUrl,
      targetOrderStatus,
    });

    return NextResponse.json({
      success: true,
      data: res,
      message: 'Medical examination record overwritten by Admin',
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
