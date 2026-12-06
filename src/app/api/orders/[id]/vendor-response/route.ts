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

    if (order.status !== 'VENDOR_ASSIGNED') {
      return NextResponse.json(
        { error: `Cannot respond to order in status '${order.status}'. Must be 'VENDOR_ASSIGNED'` },
        { status: 400 }
      );
    }

    // REJECT FLOW
    if (action === 'REJECT') {
      const declineMsg = rejectionReason || 'Breeder / Seller declined assignment';
      const updated = await prisma.order.update({
        where: { id: order.id },
        data: {
          status: 'VENDOR_REJECTED',
          vendorAccepted: false,
          vendorDeclineReason: declineMsg,
        },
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
      });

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

    if (!petId) {
      return NextResponse.json(
        { error: 'A valid Pet ID from your inventory is required when accepting an order' },
        { status: 400 }
      );
    }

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

    const updatedOrder = await linkPetToOrder(order.id, pet.id, vendor.id);

    await prisma.order.update({
      where: { id: order.id },
      data: {
        vendorAccepted: true,
        vendorDeclineReason: null,
      },
    });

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
      notes: 'Breeder has accepted this order, locked the pet profile, and uploaded origin vaccination/care docs. Ready for Delivery Agent dispatch.',
    });

    return NextResponse.json({ success: true, data: updatedOrder });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}
