import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { logAudit } from '@/lib/audit';
import { parseClinicDocuments } from '@/lib/clinic-utils';

export const dynamic = 'force-dynamic';

function formatClinic(clinic: any) {
  if (!clinic) return null;
  return {
    ...clinic,
    googleMapsUrl: clinic.mapUrl || clinic.googleMapsUrl || null,
    certificateNum: clinic.licenseNumber || clinic.certificateNum || null,
    isActive: clinic.active !== undefined ? clinic.active : clinic.isActive,
    documents: parseClinicDocuments(clinic.documents),
    notes: clinic.notes || null,
  };
}

// GET /api/clinics/[id] - Complete clinic profile + full historical audit statement of checked orders
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (!['ADMIN', 'DELIVERY_AGENT', 'SALES', 'VENDOR'].includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Unauthorized to view clinic details' }, { status: 403 });
    }
    const clinic = await prisma.clinic.findUnique({
      where: { id: params.id },
    });

    if (!clinic) {
      return NextResponse.json(
        { success: false, error: 'Clinic not found' },
        { status: 404 }
      );
    }

    // Non-admins only receive basic operational preset fields
    if (user.role !== 'ADMIN') {
      return NextResponse.json({ success: true, data: formatClinic(clinic) });
    }

    const normalizedName = clinic.name.trim().toLowerCase();

    // Fetch all orders linked either explicitly via clinicId or via matching vetClinicName
    const candidateOrders = await prisma.order.findMany({
      where: {
        OR: [{ clinicId: clinic.id }, { vetClinicName: { not: null } }],
      },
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
        vendor: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            kennelRegNumber: true,
          },
        },
        agent: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        },
        medicalRecords: {
          orderBy: { timestamp: 'desc' },
        },
        inspections: {
          orderBy: { timestamp: 'desc' },
          include: {
            agent: { select: { id: true, name: true, phone: true } },
          },
        },
        documents: {
          orderBy: { uploadedAt: 'desc' },
          include: {
            uploadedBy: { select: { id: true, name: true, role: true } },
          },
        },
        deliveryRecord: true,
        auditLogs: {
          orderBy: { timestamp: 'desc' },
          include: {
            user: { select: { id: true, name: true, role: true } },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const orders = candidateOrders.filter(
      (o) =>
        o.clinicId === clinic.id ||
        (!o.clinicId && o.vetClinicName && o.vetClinicName.trim().toLowerCase() === normalizedName)
    );

    let passedCount = 0;
    let failedCount = 0;
    let pendingCount = 0;
    let totalChecks = 0;
    let lastCheckedAt: string | null = null;
    const failedOrders: any[] = [];
    const checkTimeline: any[] = [];

    const enrichedOrders = orders.map((order) => {
      const medRecords = order.medicalRecords || [];
      totalChecks += medRecords.length;
      const latestMed = medRecords[0] || null;

      let medicalOutcome: 'PASSED' | 'FAILED' | 'PENDING' = 'PENDING';
      if (
        latestMed?.result === 'APPROVED' ||
        (!latestMed && ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status))
      ) {
        medicalOutcome = 'PASSED';
        passedCount += 1;
      } else if (latestMed?.result === 'FAILED' || order.status === 'MEDICAL_FAILED') {
        medicalOutcome = 'FAILED';
        failedCount += 1;
      } else {
        medicalOutcome = 'PENDING';
        pendingCount += 1;
      }

      const checkedAt = latestMed?.timestamp
        ? new Date(latestMed.timestamp).toISOString()
        : ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED', 'MEDICAL_FAILED'].includes(order.status)
        ? new Date(order.updatedAt).toISOString()
        : null;

      if (checkedAt && (!lastCheckedAt || checkedAt > lastCheckedAt)) {
        lastCheckedAt = checkedAt;
      }

      // Extract parsed proof docs across medicalRecords and medical documents
      const parsedMedRecords = medRecords.map((mr) => {
        let proofDocs: string[] = [];
        try {
          proofDocs = JSON.parse(mr.proofDocs || '[]');
        } catch {
          proofDocs = [];
        }
        checkTimeline.push({
          recordId: mr.id,
          orderId: order.orderId,
          orderDbId: order.id,
          petId: order.pet?.petId || null,
          breedName: order.breed?.name || null,
          customerName: order.customerName,
          vendorName: order.vendor?.name || null,
          agentName: order.agent?.name || null,
          doctorName: order.vetDoctorName || clinic.doctorName || null,
          result: mr.result,
          reason: mr.reason || null,
          proofDocs,
          timestamp: mr.timestamp,
        });
        return {
          ...mr,
          proofDocs,
        };
      });

      const medDocs = (order.documents || []).filter((d) =>
        [
          'MEDICAL_HEALTH_CERT',
          'MEDICAL_VIRAL_TEST_REPORT',
          'MEDICAL_FAILURE_PROOF',
          'MEDICAL_REPORT',
          'TEST_REPORT',
          'VET_MEDICAL_CERTIFICATE',
          'VET_VIRAL_TEST_REPORT',
          'VET_EXTRA_DOCUMENT',
        ].includes(d.type)
      );

      const failureReasons: string[] = parsedMedRecords
        .filter((m) => m.result === 'FAILED' && m.reason)
        .map((m) => m.reason as string);

      const enriched = {
        ...order,
        medicalOutcome,
        checkedAt,
        failureReason: latestMed?.result === 'FAILED' ? latestMed.reason : failureReasons[0] || null,
        historicalFailureReasons: failureReasons,
        medicalRecords: parsedMedRecords,
        medicalDocuments: medDocs,
      };

      if (medicalOutcome === 'FAILED' || failureReasons.length > 0) {
        failedOrders.push({
          id: order.id,
          orderId: order.orderId,
          petId: order.pet?.petId || null,
          breedName: order.breed?.name || null,
          customerName: order.customerName,
          vendorName: order.vendor?.name || null,
          agentName: order.agent?.name || null,
          doctorName: order.vetDoctorName || clinic.doctorName || null,
          currentOutcome: medicalOutcome,
          currentStatus: order.status,
          checkedAt,
          reason: latestMed?.result === 'FAILED' ? latestMed.reason : failureReasons[0] || 'No reason documented',
          proofDocs: parsedMedRecords.find((m) => m.result === 'FAILED')?.proofDocs || [],
        });
      }

      return enriched;
    });

    checkTimeline.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    const completedChecks = passedCount + failedCount;
    const passRate = completedChecks > 0 ? Math.round((passedCount / completedChecks) * 100) : null;

    return NextResponse.json({
      success: true,
      data: formatClinic(clinic),
      statement: {
        summary: {
          totalOrders: enrichedOrders.length,
          totalMedicalChecks: totalChecks,
          passedCount,
          failedCount,
          pendingCount,
          passRate,
          lastCheckedAt,
        },
        orders: enrichedOrders,
        failedOrders,
        checkTimeline,
      },
    });
  } catch (err: any) {
    console.error('Error fetching clinic:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch clinic' },
      { status: 500 }
    );
  }
}

// PUT /api/clinics/[id] - Update / overwrite veterinary clinic details & multiple documents
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await assertRole(req, ['ADMIN']);
    const body = await req.json();

    const {
      name,
      address,
      googleMapsUrl,
      mapUrl,
      certificateNum,
      licenseNumber,
      doctorName,
      phone,
      documents,
      notes,
      isActive,
      active,
      syncToOrders,
    } = body;

    const existing = await prisma.clinic.findUnique({
      where: { id: params.id },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Clinic not found' },
        { status: 404 }
      );
    }

    const finalMapUrl =
      googleMapsUrl !== undefined
        ? googleMapsUrl?.trim() || null
        : mapUrl !== undefined
        ? mapUrl?.trim() || null
        : undefined;
    const finalLicense =
      certificateNum !== undefined
        ? certificateNum?.trim() || null
        : licenseNumber !== undefined
        ? licenseNumber?.trim() || null
        : undefined;
    const finalActive =
      isActive !== undefined ? Boolean(isActive) : active !== undefined ? Boolean(active) : undefined;
    const finalDocuments =
      documents !== undefined ? JSON.stringify(parseClinicDocuments(documents)) : undefined;

    const updated = await prisma.clinic.update({
      where: { id: params.id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(address !== undefined && { address: address.trim() }),
        ...(finalMapUrl !== undefined && { mapUrl: finalMapUrl }),
        ...(finalLicense !== undefined && { licenseNumber: finalLicense }),
        ...(doctorName !== undefined && { doctorName: doctorName?.trim() || null }),
        ...(phone !== undefined && { phone: phone?.trim() || null }),
        ...(finalDocuments !== undefined && { documents: finalDocuments }),
        ...(notes !== undefined && { notes: notes?.trim() || null }),
        ...(finalActive !== undefined && { active: finalActive }),
      },
    });

    if (syncToOrders) {
      await prisma.order.updateMany({
        where: { clinicId: updated.id },
        data: {
          vetClinicName: updated.name,
          clinicAddress: updated.address,
          clinicMapUrl: updated.mapUrl,
          ...(updated.doctorName ? { vetDoctorName: updated.doctorName } : {}),
        },
      });
    }

    await logAudit({
      userId: user.id,
      action: 'CLINIC_OVERWRITTEN',
      fromState: existing.name,
      toState: updated.name,
      metadata: {
        clinicId: updated.id,
        docsCount: parseClinicDocuments(updated.documents).length,
        syncToOrders: Boolean(syncToOrders),
      },
    });

    return NextResponse.json({
      success: true,
      data: formatClinic(updated),
      message: 'Clinic updated successfully',
    });
  } catch (err: any) {
    if (err.message?.includes('Unauthorized') || err.message?.includes('Forbidden')) {
      return rbacErrorResponse(err);
    }
    console.error('Error updating clinic:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to update clinic' },
      { status: 500 }
    );
  }
}

// DELETE /api/clinics/[id] - Delete clinic
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await assertRole(req, ['ADMIN']);

    const existing = await prisma.clinic.findUnique({
      where: { id: params.id },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Clinic not found' },
        { status: 404 }
      );
    }

    await prisma.clinic.delete({
      where: { id: params.id },
    });

    await logAudit({
      userId: user.id,
      action: 'CLINIC_DELETED',
      fromState: existing.name,
      metadata: { clinicId: existing.id },
    });

    return NextResponse.json({
      success: true,
      message: 'Clinic deleted successfully',
    });
  } catch (err: any) {
    if (err.message?.includes('Unauthorized') || err.message?.includes('Forbidden')) {
      return rbacErrorResponse(err);
    }
    console.error('Error deleting clinic:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to delete clinic' },
      { status: 500 }
    );
  }
}
