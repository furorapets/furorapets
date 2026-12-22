import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { linkPetToOrder } from '@/lib/order-service';
import { logAudit } from '@/lib/audit';
import {
  assertBreederCanAccept,
  notifyAdminAndBreederStage,
} from '@/lib/breeder-compliance';

// POST /api/orders/[id]/vendor-response - Breeder/Seller Accept or Reject assigned order
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const vendor = await assertRole(req, ['VENDOR']);
    const { id } = params;
    const body = await req.json();
    const { action, petId, rejectionReason } = body;

    if (!['ACCEPT', 'REJECT'].includes(action)) {
      return NextResponse.json({ error: "Action must be 'ACCEPT' or 'REJECT'" }, { status: 400 });
    }

    const order = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderId: id }] },
      include: { category: true, breed: true },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // Role & Ownership check
    if (order.vendorId !== vendor.id) {
      return NextResponse.json(
        { error: 'Unauthorized: This order is not assigned to your breeder facility' },
        { status: 403 }
      );
    }

    if (!['VENDOR_ASSIGNED', 'VENDOR_ACCEPTED'].includes(order.status)) {
      return NextResponse.json(
        { error: `Cannot respond to order in status '${order.status}'. Must be 'VENDOR_ASSIGNED' or 'VENDOR_ACCEPTED'` },
        { status: 400 }
      );
    }

    // REJECT FLOW (Atomic conditional update to guard against concurrent ACCEPT/REJECT race)
    if (action === 'REJECT') {
      if (order.status !== 'VENDOR_ASSIGNED') {
        return NextResponse.json(
          { error: `Order can only be declined while in 'VENDOR_ASSIGNED' status.` },
          { status: 400 }
        );
      }
      const declineMsg = rejectionReason || 'Breeder / Seller declined assignment';
      const updated = await prisma.$transaction(async (tx) => {
        const current = await tx.order.findUnique({ where: { id: order.id } });
        if (!current || current.status !== 'VENDOR_ASSIGNED') {
          throw new Error('Order status changed concurrently and can no longer be declined.');
        }
        return tx.order.update({
          where: { id: order.id },
          data: {
            status: 'VENDOR_REJECTED',
            vendorAccepted: false,
            vendorDeclineReason: declineMsg,
          },
          select: {
            id: true,
            orderId: true,
            status: true,
            vendorAccepted: true,
            vendorDeclineReason: true,
          },
        });
      });

      await logAudit({
        orderId: order.id,
        userId: vendor.id,
        action: 'VENDOR_REJECTED',
        fromState: 'VENDOR_ASSIGNED',
        toState: 'VENDOR_REJECTED',
        metadata: {
          vendorId: vendor.id,
          reason: declineMsg,
        },
      });

      await notifyAdminAndBreederStage({
        orderId: order.orderId,
        stageTitle: 'Order Declined by Breeder / Seller',
        stageBadge: 'ORDER DECLINED',
        accentColor: 'rose',
        breedName: order.breed?.name || 'Companion Animal',
        vendorId: vendor.id,
        procurementCost: order.procurementCost,
        notes: `Decline Reason: ${declineMsg}`,
      }).catch(() => {});

      return NextResponse.json({ success: true, data: updated });
    }

    // ACCEPT FLOW — Block if breeder certificate is expired
    try {
      await assertBreederCanAccept(vendor.id);
    } catch (certErr: any) {
      return NextResponse.json(
        {
          error: certErr.message,
          code: certErr.code || 'CERT_EXPIRED',
          expiredCerts: certErr.expiredCerts || [],
        },
        { status: 403 }
      );
    }

    // Step A: Breeder accepts without allocating pet yet -> VENDOR_ACCEPTED (diagram Step 3)
    if (!petId) {
      if (order.status === 'VENDOR_ACCEPTED') {
        return NextResponse.json({
          success: true,
          data: { id: order.id, orderId: order.orderId, status: order.status, vendorAccepted: true },
          message: 'Order already accepted. Select or add a matching pet next to complete PET_ASSIGNED.',
        });
      }
      const acceptedOrder = await prisma.$transaction(async (tx) => {
        const current = await tx.order.findUnique({ where: { id: order.id } });
        if (!current || current.status !== 'VENDOR_ASSIGNED') {
          throw new Error('Order status changed concurrently.');
        }
        return tx.order.update({
          where: { id: order.id },
          data: {
            status: 'VENDOR_ACCEPTED',
            vendorAccepted: true,
            vendorDeclineReason: null,
          },
          select: {
            id: true,
            orderId: true,
            status: true,
            vendorAccepted: true,
            procurementCost: true,
            petId: true,
          },
        });
      });

      await logAudit({
        orderId: order.id,
        userId: vendor.id,
        action: 'VENDOR_ORDER_ACCEPTED',
        fromState: 'VENDOR_ASSIGNED',
        toState: 'VENDOR_ACCEPTED',
        metadata: { vendorId: vendor.id },
      });

      await notifyAdminAndBreederStage({
        orderId: order.orderId,
        stageTitle: 'Order Accepted by Breeder / Seller (Awaiting Pet Allocation)',
        stageBadge: 'ORDER ACCEPTED',
        accentColor: 'emerald',
        breedName: order.breed?.name || 'Companion Animal',
        vendorId: vendor.id,
        procurementCost: order.procurementCost,
        notes: 'Breeder accepted this order. Waiting for Pet Allocation before Delivery Agent dispatch.',
      }).catch(() => {});

      return NextResponse.json({ success: true, data: acceptedOrder });
    }

    // Step B: Breeder allocates a pet (from VENDOR_ASSIGNED or VENDOR_ACCEPTED)
    const pet = await prisma.pet.findFirst({
      where: { OR: [{ id: petId }, { petId }] },
    });

    if (!pet) {
      return NextResponse.json({ error: 'Selected pet not found' }, { status: 404 });
    }

    if (pet.vendorId !== vendor.id) {
      return NextResponse.json(
        { error: 'Security violation: Selected pet does not belong to your breeder inventory' },
        { status: 403 }
      );
    }

    if (pet.status !== 'AVAILABLE') {
      return NextResponse.json(
        { error: `Pet ${pet.petId} is currently '${pet.status}' and not available for assignment` },
        { status: 400 }
      );
    }

    if (pet.categoryId !== order.categoryId || pet.breedId !== order.breedId) {
      return NextResponse.json(
        { error: 'Selected pet category or breed does not match the order' },
        { status: 400 }
      );
    }

    // Ensure sequential VENDOR_ASSIGNED -> VENDOR_ACCEPTED audit log if allocating immediately
    if (order.status === 'VENDOR_ASSIGNED') {
      await prisma.$transaction(async (tx) => {
        const current = await tx.order.findUnique({ where: { id: order.id } });
        if (!current || current.status !== 'VENDOR_ASSIGNED') {
          throw new Error('Order status changed concurrently.');
        }
        await tx.order.update({
          where: { id: order.id },
          data: { status: 'VENDOR_ACCEPTED', vendorAccepted: true, vendorDeclineReason: null },
        });
      });

      await logAudit({
        orderId: order.id,
        userId: vendor.id,
        action: 'VENDOR_ORDER_ACCEPTED',
        fromState: 'VENDOR_ASSIGNED',
        toState: 'VENDOR_ACCEPTED',
        metadata: { vendorId: vendor.id, pairedAllocation: true },
      });
    }

    const updatedOrder = await linkPetToOrder(order.id, pet.id, vendor.id);

    const docsToCreate = [];
    if (body.vaccinationCardUrl) {
      docsToCreate.push({
        petId: pet.id,
        orderId: order.id,
        type: 'KENNEL_VACCINATION_CARD',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: 'Breeder Puppy Vaccination Card.pdf',
        fileUrl: body.vaccinationCardUrl,
        uploadedById: vendor.id,
      });
    }
    if (body.dewormingRecordUrl) {
      docsToCreate.push({
        petId: pet.id,
        orderId: order.id,
        type: 'KENNEL_DEWORMING_RECORD',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: 'Breeder Deworming Schedule.pdf',
        fileUrl: body.dewormingRecordUrl,
        uploadedById: vendor.id,
      });
    }
    if (body.kciPedigreeUrl) {
      docsToCreate.push({
        petId: pet.id,
        orderId: order.id,
        type: 'KENNEL_KCI_PEDIGREE',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: 'Kennel Club Pedigree Certificate.pdf',
        fileUrl: body.kciPedigreeUrl,
        uploadedById: vendor.id,
      });
    }

    for (const doc of docsToCreate) {
      await prisma.document.create({ data: doc });
    }

    // Send confirmation emails to BOTH Admin and Breeder / Seller
    await notifyAdminAndBreederStage({
      orderId: order.orderId,
      stageTitle: 'Order Accepted & Pet Allocated by Breeder / Seller',
      stageBadge: 'ORDER ACCEPTED',
      accentColor: 'emerald',
      breedName: order.breed?.name || 'Companion Animal',
      vendorId: vendor.id,
      petIdLabel: pet.petId,
      microchipNumber: pet.microchipNumber,
      procurementCost: order.procurementCost,
      notes:
        docsToCreate.length > 0
          ? 'Breeder has accepted this order, locked the pet profile, and uploaded origin vaccination/care docs. Ready for Delivery Agent dispatch.'
          : 'Breeder has accepted this order and locked the pet profile (no optional origin docs attached yet). Ready for Delivery Agent dispatch.',
    }).catch(() => {});

    // Never expose raw customer PII or unredacted user objects to VENDOR caller
    return NextResponse.json({
      success: true,
      data: {
        id: updatedOrder.id,
        orderId: updatedOrder.orderId,
        status: updatedOrder.status,
        petId: updatedOrder.petId,
        pet: updatedOrder.pet,
        vendorAccepted: updatedOrder.vendorAccepted,
      },
    });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json({ error: error?.message || 'Unable to process vendor response' }, { status: 400 });
  }
}
