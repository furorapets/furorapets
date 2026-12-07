import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { submitPickupInspection, overwritePickupInspection } from '@/lib/inspection-service';

export const dynamic = 'force-dynamic';

// POST /api/inspection - Delivery Agent submits pickup inspection report
export async function POST(req: NextRequest) {
  try {
    const agent = await assertRole(req, ['DELIVERY_AGENT', 'ADMIN']);
    const body = await req.json();

    const {
      orderId,
      photos = [],
      video,
      notes,
      physicalCondition,
      result,
      failureReason,
      documents = [],
      microchipVerified,
      microchipNumber,
    } = body;

    if (!orderId || !result) {
      return NextResponse.json(
        { error: 'OrderId and inspection result are required' },
        { status: 400 }
      );
    }

    if (result === 'ACCEPT' && (!photos || photos.length === 0 || !photos[0])) {
      return NextResponse.json(
        { error: 'Pet pickup photo is mandatory to confirm pickup' },
        { status: 400 }
      );
    }

    const safeNotes = typeof notes === 'string' && notes.trim() ? notes.trim() : 'Pickup completed at kennel';
    const safeCondition = typeof physicalCondition === 'string' && physicalCondition.trim() ? physicalCondition.trim() : 'Normal / Sound';

    const inspection = await submitPickupInspection({
      orderId,
      agentId: agent.id,
      photos,
      video,
      notes: safeNotes,
      physicalCondition: safeCondition,
      result,
      failureReason,
      documents,
      microchipVerified,
      microchipNumber,
    });

    return NextResponse.json({ success: true, data: inspection }, { status: 201 });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json(
      { error: error?.message || 'Failed to submit pickup inspection' },
      { status: 400 }
    );
  }
}

// PUT /api/inspection - Admin Overwrite pickup inspection record, photos, microchip, and notes
export async function PUT(req: NextRequest) {
  try {
    const admin = await assertRole(req, ['ADMIN']);
    const body = await req.json();

    const {
      orderId,
      inspectionId,
      photos,
      video,
      notes,
      physicalCondition,
      result,
      failureReason,
      documents,
      microchipNumber,
      targetOrderStatus,
    } = body;

    if (!orderId || !result) {
      return NextResponse.json(
        { success: false, error: 'orderId and result are required' },
        { status: 400 }
      );
    }

    const inspection = await overwritePickupInspection({
      orderId,
      inspectionId,
      actorId: admin.id,
      photos,
      video,
      notes,
      physicalCondition,
      result,
      failureReason,
      documents,
      microchipNumber,
      targetOrderStatus,
    });

    return NextResponse.json({
      success: true,
      data: inspection,
      message: 'Pickup inspection record overwritten by Admin',
    });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to overwrite pickup inspection' },
      { status: 400 }
    );
  }
}
