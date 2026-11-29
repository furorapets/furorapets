import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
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

// GET /api/clinics/[id]
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const clinic = await prisma.clinic.findUnique({
      where: { id: params.id },
    });

    if (!clinic) {
      return NextResponse.json(
        { success: false, error: 'Clinic not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: formatClinic(clinic) });
  } catch (err: any) {
    console.error('Error fetching clinic:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch clinic' },
      { status: 500 }
    );
  }
}

// PUT /api/clinics/[id] - Update veterinary clinic details
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await assertRole(req, ['ADMIN']);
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

    const existing = await prisma.clinic.findUnique({
      where: { id: params.id },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Clinic not found' },
        { status: 404 }
      );
    }

    const finalMapUrl = googleMapsUrl !== undefined ? googleMapsUrl?.trim() || null : (mapUrl !== undefined ? mapUrl?.trim() || null : undefined);
    const finalLicense = certificateNum !== undefined ? certificateNum?.trim() || null : (licenseNumber !== undefined ? licenseNumber?.trim() || null : undefined);
    const finalActive = isActive !== undefined ? Boolean(isActive) : (active !== undefined ? Boolean(active) : undefined);

    const updated = await prisma.clinic.update({
      where: { id: params.id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(address !== undefined && { address: address.trim() }),
        ...(finalMapUrl !== undefined && { mapUrl: finalMapUrl }),
        ...(finalLicense !== undefined && { licenseNumber: finalLicense }),
        ...(doctorName !== undefined && { doctorName: doctorName?.trim() || null }),
        ...(phone !== undefined && { phone: phone?.trim() || null }),
        ...(finalActive !== undefined && { active: finalActive }),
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
    await assertRole(req, ['ADMIN']);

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
