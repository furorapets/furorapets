import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

function formatClinic(clinic: any) {
  if (!clinic) return null;
  return {
    ...clinic,
    googleMapsUrl: clinic.mapUrl || clinic.googleMapsUrl || null,
    certificateNum: clinic.licenseNumber || clinic.certificateNum || null,
    isActive: clinic.active !== undefined ? clinic.active : clinic.isActive,
  };
}

// GET /api/clinics - List veterinary clinics & hubs
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser(req);
    const { searchParams } = new URL(req.url);
    const activeOnly = searchParams.get('activeOnly') === 'true';

    const where: any = {};
    if (activeOnly || (user?.role !== 'ADMIN')) {
      where.active = true;
    }

    const clinics = await prisma.clinic.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    return NextResponse.json({
      success: true,
      data: clinics.map(formatClinic),
    });
  } catch (err: any) {
    console.error('Error fetching clinics:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch clinics' },
      { status: 500 }
    );
  }
}

// POST /api/clinics - Create new certified veterinary clinic preset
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

    const finalActive = isActive !== undefined ? Boolean(isActive) : (active !== undefined ? Boolean(active) : true);
    const finalMapUrl = (googleMapsUrl || mapUrl)?.trim() || null;
    const finalLicense = (certificateNum || licenseNumber)?.trim() || null;

    const clinic = await prisma.clinic.create({
      data: {
        name: name.trim(),
        address: address.trim(),
        mapUrl: finalMapUrl,
        licenseNumber: finalLicense,
        doctorName: doctorName?.trim() || null,
        phone: phone?.trim() || null,
        active: finalActive,
      },
    });

    return NextResponse.json({
      success: true,
      data: formatClinic(clinic),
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
