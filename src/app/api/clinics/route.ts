import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { logAudit } from '@/lib/audit';
import { parseClinicDocuments } from '@/lib/clinic-utils';

export const dynamic = 'force-dynamic';

function formatClinic(clinic: any, extra?: Record<string, any>) {
  if (!clinic) return null;
  return {
    ...clinic,
    googleMapsUrl: clinic.mapUrl || clinic.googleMapsUrl || null,
    certificateNum: clinic.licenseNumber || clinic.certificateNum || null,
    isActive: clinic.active !== undefined ? clinic.active : clinic.isActive,
    documents: parseClinicDocuments(clinic.documents),
    notes: clinic.notes || null,
    ...extra,
  };
}

// GET /api/clinics - List veterinary clinics & hubs with accurate order & check stats
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (!['ADMIN', 'DELIVERY_AGENT', 'SALES', 'VENDOR'].includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Unauthorized to view clinics' }, { status: 403 });
    }
    const { searchParams } = new URL(req.url);
    const activeOnly = searchParams.get('activeOnly') === 'true';
    const minimal = searchParams.get('minimal') === 'true';

    const where: any = {};
    if (activeOnly || user.role !== 'ADMIN') {
      where.active = true;
    }

    if (minimal) {
      const clinics = await prisma.clinic.findMany({
        where,
        orderBy: { name: 'asc' },
      });
      return NextResponse.json({
        success: true,
        data: clinics.map((c) => formatClinic(c)),
      });
    }

    const [clinics, orders] = await Promise.all([
      prisma.clinic.findMany({
        where,
        orderBy: { name: 'asc' },
      }),
      user.role === 'ADMIN' && !activeOnly
        ? prisma.order.findMany({
            where: {
              OR: [{ clinicId: { not: null } }, { vetClinicName: { not: null } }],
            },
            select: {
              id: true,
              orderId: true,
              clinicId: true,
              vetClinicName: true,
              status: true,
              updatedAt: true,
              medicalRecords: {
                select: {
                  id: true,
                  result: true,
                  reason: true,
                  timestamp: true,
                },
                orderBy: { timestamp: 'desc' },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const formatted = clinics.map((clinic) => {
      const normalizedClinicName = clinic.name.trim().toLowerCase();
      const matchedOrders = (orders as any[]).filter(
        (o) =>
          o.clinicId === clinic.id ||
          (!o.clinicId && o.vetClinicName && o.vetClinicName.trim().toLowerCase() === normalizedClinicName)
      );

      let passedCount = 0;
      let failedCount = 0;
      let pendingCount = 0;
      let totalMedicalChecks = 0;
      let lastCheckedAt: string | null = null;

      for (const ord of matchedOrders) {
        const recs = ord.medicalRecords || [];
        totalMedicalChecks += recs.length;

        const latestRec = recs[0];
        if (latestRec?.timestamp) {
          const ts = new Date(latestRec.timestamp).toISOString();
          if (!lastCheckedAt || ts > lastCheckedAt) lastCheckedAt = ts;
        }

        if (latestRec?.result === 'APPROVED' || (!latestRec && ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(ord.status))) {
          passedCount += 1;
        } else if (latestRec?.result === 'FAILED' || ord.status === 'MEDICAL_FAILED') {
          failedCount += 1;
        } else {
          pendingCount += 1;
        }
      }

      const docs = parseClinicDocuments(clinic.documents);

      return formatClinic(clinic, {
        _count: { orders: matchedOrders.length },
        stats: {
          totalOrders: matchedOrders.length,
          checkedOrders: passedCount + failedCount,
          totalMedicalChecks,
          passedCount,
          failedCount,
          pendingCount,
          docsCount: docs.length,
          lastCheckedAt,
        },
      });
    });

    return NextResponse.json({
      success: true,
      data: formatted,
    });
  } catch (err: any) {
    console.error('Error fetching clinics:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch clinics' },
      { status: 500 }
    );
  }
}

// POST /api/clinics - Create new certified veterinary clinic preset with multiple documents
export async function POST(req: NextRequest) {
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
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json(
        { success: false, error: 'Clinic name is required' },
        { status: 400 }
      );
    }

    if (!address || !address.trim()) {
      return NextResponse.json(
        { success: false, error: 'Clinic address is required' },
        { status: 400 }
      );
    }

    const finalActive = isActive !== undefined ? Boolean(isActive) : active !== undefined ? Boolean(active) : true;
    const finalMapUrl = (googleMapsUrl || mapUrl)?.trim() || null;
    const finalLicense = (certificateNum || licenseNumber)?.trim() || null;
    const normalizedDocs = parseClinicDocuments(documents);

    const clinic = await prisma.clinic.create({
      data: {
        name: name.trim(),
        address: address.trim(),
        mapUrl: finalMapUrl,
        licenseNumber: finalLicense,
        doctorName: doctorName?.trim() || null,
        phone: phone?.trim() || null,
        documents: JSON.stringify(normalizedDocs),
        notes: notes?.trim() || null,
        active: finalActive,
      },
    });

    await logAudit({
      userId: user.id,
      action: 'CLINIC_CREATED',
      toState: clinic.name,
      metadata: {
        clinicId: clinic.id,
        docsCount: normalizedDocs.length,
      },
    });

    return NextResponse.json({
      success: true,
      data: formatClinic(clinic, {
        _count: { orders: 0 },
        stats: {
          totalOrders: 0,
          totalMedicalChecks: 0,
          passedCount: 0,
          failedCount: 0,
          pendingCount: 0,
          docsCount: normalizedDocs.length,
          lastCheckedAt: null,
        },
      }),
      message: 'Veterinary clinic added successfully',
    });
  } catch (err: any) {
    if (err.message?.includes('Unauthorized') || err.message?.includes('Forbidden')) {
      return rbacErrorResponse(err);
    }
    console.error('Error creating clinic:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to create clinic' },
      { status: 500 }
    );
  }
}
