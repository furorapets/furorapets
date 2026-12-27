import { NextRequest, NextResponse } from 'next/server';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import prisma from '@/lib/prisma';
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
      checklist,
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
      checklist: Array.isArray(checklist) ? checklist : undefined,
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

// PUT /api/inspection - Admin Overwrite OR assigned Delivery Agent update of pickup inspection docs/photos
export async function PUT(req: NextRequest) {
  try {
    const actor = await assertRole(req, ['ADMIN', 'DELIVERY_AGENT']);
    const body = await req.json();

    const {
      orderId,
      inspectionId,
      photos,
      video,
      notes,
      physicalCondition,
      checklist,
      result,
      failureReason,
      documents,
      microchipVerified,
      microchipNumber,
      targetOrderStatus,
    } = body;

    if (!orderId || !result) {
      return NextResponse.json(
        { success: false, error: 'orderId and result are required' },
        { status: 400 }
      );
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
          { success: false, error: `Cannot update inspection documents once order is '${orderRecord.status}'.` },
          { status: 400 }
        );
      }
    }

    const inspection = await overwritePickupInspection({
      orderId,
      inspectionId,
      actorId: actor.id,
      photos,
      video,
      notes,
      physicalCondition,
      checklist: Array.isArray(checklist) ? checklist : undefined,
      microchipVerified: microchipVerified !== undefined ? Boolean(microchipVerified) : undefined,
      result,
      failureReason,
      documents,
      microchipNumber,
      targetOrderStatus: actor.role === 'ADMIN' ? targetOrderStatus : undefined,
    });

    return NextResponse.json({
      success: true,
      data: inspection,
      message:
        actor.role === 'ADMIN'
          ? 'Pickup inspection record overwritten by Admin'
          : 'Kennel pickup inspection and compliance documents updated cleanly.',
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
