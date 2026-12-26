import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { linkPetToOrder } from '@/lib/order-service';
import { logAudit } from '@/lib/audit';
import {
  assertBreederCanAccept,
  notifyAdminAndBreederStage,
} from '@/lib/breeder-compliance';
import { normalizeRequiredSex, normalizePetSex } from '@/lib/pet-sex';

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

    const isPendingPreLinkedPet = order.status === 'PET_ASSIGNED' && Boolean(order.petId) && !order.vendorAccepted;

    if (!['VENDOR_ASSIGNED', 'VENDOR_ACCEPTED'].includes(order.status) && !isPendingPreLinkedPet) {
      return NextResponse.json(
        {
          error:
            order.status === 'PET_ASSIGNED' && order.vendorAccepted
              ? 'This order has already been accepted and locked with its allocated pet.'
              : `Cannot respond to order in status '${order.status}'. Must be 'VENDOR_ASSIGNED', 'VENDOR_ACCEPTED', or an unaccepted 'PET_ASSIGNED' order.`,
        },
        { status: 400 }
      );
    }

    // REJECT FLOW (Atomic conditional update to guard against concurrent ACCEPT/REJECT race)
    if (action === 'REJECT') {
      if (order.status !== 'VENDOR_ASSIGNED' && !isPendingPreLinkedPet) {
        return NextResponse.json(
          { error: `Order can only be declined while awaiting breeder acceptance.` },
          { status: 400 }
        );
      }
      const declineMsg = rejectionReason || 'Breeder / Seller declined assignment';
      const releasedPetId = order.petId || null;
      const updated = await prisma.$transaction(async (tx) => {
        const current = await tx.order.findUnique({ where: { id: order.id } });
        const canStillDecline =
          current &&
          (current.status === 'VENDOR_ASSIGNED' ||
            (current.status === 'PET_ASSIGNED' && !current.vendorAccepted));
        if (!canStillDecline) {
          throw new Error('Order status changed concurrently and can no longer be declined.');
        }

        // If a breeder-owned pet was pre-linked (e.g. sold directly by Sales), release it back to AVAILABLE
        if (current.petId) {
          const linkedPet = await tx.pet.findUnique({ where: { id: current.petId } });
          if (linkedPet && linkedPet.vendorId === vendor.id && linkedPet.status === 'ASSIGNED_TO_ORDER') {
            await tx.pet.update({
              where: { id: linkedPet.id },
              data: { status: 'AVAILABLE' },
            });
          }
        }

        return tx.order.update({
          where: { id: order.id },
          data: {
            status: 'VENDOR_REJECTED',
            vendorAccepted: false,
            vendorDeclineReason: declineMsg,
            ...(current.petId ? { petId: null } : {}),
          },
          select: {
            id: true,
            orderId: true,
            status: true,
            petId: true,
            vendorAccepted: true,
            vendorDeclineReason: true,
          },
        });
      });

      await logAudit({
        orderId: order.id,
        userId: vendor.id,
        action: 'VENDOR_REJECTED',
        fromState: order.status,
        toState: 'VENDOR_REJECTED',
        metadata: {
          vendorId: vendor.id,
          reason: declineMsg,
          ...(releasedPetId ? { releasedPetId } : {}),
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
        notes: `Decline Reason: ${declineMsg}${releasedPetId ? ' • Pre-linked pet has been released back to AVAILABLE inventory.' : ''}`,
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

    // Step 0: Breeder accepts an order whose pet was already pre-linked from breeder inventory (e.g. booked by Sales/Customer)
    if (isPendingPreLinkedPet && order.petId) {
      const linkedPet = await prisma.pet.findUnique({ where: { id: order.petId } });
      if (!linkedPet) {
        return NextResponse.json({ error: 'Linked pet record not found.' }, { status: 404 });
      }
      if (linkedPet.vendorId !== vendor.id) {
        return NextResponse.json(
          { error: 'Security violation: Linked pet does not belong to your breeder inventory' },
          { status: 403 }
        );
      }
      const preLinkedRequiredSex = normalizeRequiredSex(order.preferredGender);
      const preLinkedPetSex = normalizePetSex(linkedPet.sex);
      if (preLinkedRequiredSex && preLinkedPetSex && preLinkedRequiredSex !== preLinkedPetSex) {
        return NextResponse.json(
          {
            error: `Sex mismatch: This order requires a ${preLinkedRequiredSex} pet, but linked pet ${linkedPet.petId} is ${preLinkedPetSex}. Please decline or contact Admin HQ.`,
            code: 'SEX_MISMATCH',
          },
          { status: 400 }
        );
      }

      const acceptedPreLinked = await prisma.$transaction(async (tx) => {
        const current = await tx.order.findUnique({ where: { id: order.id } });
        if (!current || current.status !== 'PET_ASSIGNED' || current.vendorAccepted) {
          throw new Error('Order status changed concurrently.');
        }
        return tx.order.update({
          where: { id: order.id },
          data: {
            vendorAccepted: true,
            vendorDeclineReason: null,
          },
          select: {
            id: true,
            orderId: true,
            status: true,
            petId: true,
            vendorAccepted: true,
          },
        });
      });

      const preLinkedDocs = [];
      if (body.vaccinationCardUrl) {
        preLinkedDocs.push({
          petId: linkedPet.id,
          orderId: order.id,
          type: 'KENNEL_VACCINATION_CARD',
          visibility: 'CUSTOMER_VISIBLE',
          fileName: 'Breeder Puppy Vaccination Card.pdf',
          fileUrl: body.vaccinationCardUrl,
          uploadedById: vendor.id,
        });
      }
      if (body.dewormingRecordUrl) {
        preLinkedDocs.push({
          petId: linkedPet.id,
          orderId: order.id,
          type: 'KENNEL_DEWORMING_RECORD',
          visibility: 'CUSTOMER_VISIBLE',
          fileName: 'Breeder Deworming Schedule.pdf',
          fileUrl: body.dewormingRecordUrl,
          uploadedById: vendor.id,
        });
      }
      if (body.kciPedigreeUrl) {
        preLinkedDocs.push({
          petId: linkedPet.id,
          orderId: order.id,
          type: 'KENNEL_KCI_PEDIGREE',
          visibility: 'CUSTOMER_VISIBLE',
          fileName: 'Kennel Club Pedigree Certificate.pdf',
          fileUrl: body.kciPedigreeUrl,
          uploadedById: vendor.id,
        });
      }
      for (const doc of preLinkedDocs) {
        await prisma.document.create({ data: doc });
      }

      await logAudit({
        orderId: order.id,
        userId: vendor.id,
        action: 'VENDOR_ORDER_ACCEPTED',
        fromState: 'PET_ASSIGNED',
        toState: 'PET_ASSIGNED',
        metadata: {
          vendorId: vendor.id,
          preLinkedPetId: linkedPet.petId,
        },
      });

      await notifyAdminAndBreederStage({
        orderId: order.orderId,
        stageTitle: 'Order Accepted by Breeder / Seller (Pre-Linked Pet Confirmed)',
        stageBadge: 'ORDER ACCEPTED',
        accentColor: 'emerald',
        breedName: order.breed?.name || 'Companion Animal',
        vendorId: vendor.id,
        petIdLabel: linkedPet.petId,
        microchipNumber: linkedPet.microchipNumber,
        procurementCost: order.procurementCost,
        notes:
          preLinkedDocs.length > 0
            ? 'Breeder confirmed the pre-linked pet order and attached origin documents. Ready for Delivery Agent dispatch.'
            : 'Breeder confirmed the pre-linked pet order. Ready for Delivery Agent dispatch.',
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        data: {
          ...acceptedPreLinked,
          pet: linkedPet,
        },
      });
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

    const requiredSex = normalizeRequiredSex(order.preferredGender);
    const actualPetSex = normalizePetSex(pet.sex);
    if (requiredSex && actualPetSex && requiredSex !== actualPetSex) {
      return NextResponse.json(
        {
          error: `Sex mismatch: Order ${order.orderId} requires a ${requiredSex} pet, but selected pet ${pet.petId} is ${actualPetSex}. Please select a ${requiredSex} pet.`,
          code: 'SEX_MISMATCH',
        },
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

// PATCH /api/orders/[id]/vendor-response - Breeder edits allocated pet and/or origin documents before pickup inspection starts
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const vendor = await assertRole(req, ['VENDOR']);
    const { id } = params;
    const body = await req.json();
    const { petId, vaccinationCardUrl, dewormingRecordUrl, kciPedigreeUrl } = body;

    const order = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderId: id }] },
      include: { category: true, breed: true, pet: true },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (order.vendorId !== vendor.id) {
      return NextResponse.json(
        { error: 'Unauthorized: This order is not assigned to your breeder facility' },
        { status: 403 }
      );
    }

    const EDITABLE_STATUSES = ['PET_ASSIGNED', 'VENDOR_ACCEPTED', 'PICKUP_ASSIGNED', 'AGENT_ASSIGNED'];
    if (!EDITABLE_STATUSES.includes(order.status) || !order.vendorAccepted) {
      return NextResponse.json(
        {
          error:
            !order.vendorAccepted
              ? 'Please accept the order first before editing its allocation.'
              : `Cannot edit allocation or origin documents once order reaches '${order.status}'. Please contact Admin HQ.`,
        },
        { status: 400 }
      );
    }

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

    let nextPet: any = order.pet;
    let swappedPet = false;
    const oldPetLabel = order.pet?.petId || null;

    if (petId && petId !== order.petId && petId !== order.pet?.petId) {
      const candidate = await prisma.pet.findFirst({
        where: { OR: [{ id: petId }, { petId }] },
      });

      if (!candidate) {
        return NextResponse.json({ error: 'Selected replacement pet not found' }, { status: 404 });
      }
      if (candidate.vendorId !== vendor.id) {
        return NextResponse.json(
          { error: 'Security violation: Selected pet does not belong to your breeder inventory' },
          { status: 403 }
        );
      }
      if (candidate.status !== 'AVAILABLE') {
        return NextResponse.json(
          { error: `Pet ${candidate.petId} is currently '${candidate.status}' and unavailable` },
          { status: 400 }
        );
      }
      if (candidate.categoryId !== order.categoryId || candidate.breedId !== order.breedId) {
        return NextResponse.json(
          { error: 'Selected pet category or breed does not match the order' },
          { status: 400 }
        );
      }

      const requiredSex = normalizeRequiredSex(order.preferredGender);
      const candidateSex = normalizePetSex(candidate.sex);
      if (requiredSex && candidateSex && requiredSex !== candidateSex) {
        return NextResponse.json(
          {
            error: `Sex mismatch: Order ${order.orderId} requires a ${requiredSex} pet, but selected pet ${candidate.petId} is ${candidateSex}. Please select a ${requiredSex} pet.`,
            code: 'SEX_MISMATCH',
          },
          { status: 400 }
        );
      }

      nextPet = candidate;
      swappedPet = true;
    }

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const current = await tx.order.findUnique({ where: { id: order.id } });
      if (!current || !EDITABLE_STATUSES.includes(current.status) || !current.vendorAccepted) {
        throw new Error('Order status changed concurrently and can no longer be edited by breeder.');
      }

      let activePetId = current.petId;
      let activeStatus = current.status;

      if (swappedPet && nextPet) {
        // Release old pet back to AVAILABLE
        if (current.petId) {
          const oldPet = await tx.pet.findUnique({ where: { id: current.petId } });
          if (
            oldPet &&
            oldPet.vendorId === vendor.id &&
            ['ASSIGNED_TO_ORDER', 'PICKUP_PENDING'].includes(oldPet.status)
          ) {
            await tx.pet.update({
              where: { id: oldPet.id },
              data: { status: 'AVAILABLE' },
            });
          }
        }

        const freshCandidate = await tx.pet.findUnique({ where: { id: nextPet.id } });
        if (!freshCandidate || freshCandidate.status !== 'AVAILABLE') {
          throw new Error(`Pet ${nextPet.petId} is no longer available.`);
        }

        const nextPetStatus =
          current.status === 'PICKUP_ASSIGNED' || current.status === 'AGENT_ASSIGNED'
            ? 'PICKUP_PENDING'
            : 'ASSIGNED_TO_ORDER';

        await tx.pet.update({
          where: { id: nextPet.id },
          data: { status: nextPetStatus },
        });

        activePetId = nextPet.id;
        if (current.status === 'VENDOR_ACCEPTED') {
          activeStatus = 'PET_ASSIGNED';
        }

        // Re-link any existing kennel origin docs on this order to the newly selected pet
        await tx.document.updateMany({
          where: {
            orderId: current.id,
            type: { in: ['KENNEL_VACCINATION_CARD', 'KENNEL_DEWORMING_RECORD', 'KENNEL_KCI_PEDIGREE'] },
          },
          data: { petId: nextPet.id },
        });

        await tx.order.update({
          where: { id: current.id },
          data: {
            petId: nextPet.id,
            status: activeStatus,
          },
        });
      }

      // Sync optional origin documents when explicitly passed (string to add/replace, ''/null to delete)
      const docSpecs: Array<{
        field: any;
        type: string;
        fileName: string;
      }> = [
        {
          field: vaccinationCardUrl,
          type: 'KENNEL_VACCINATION_CARD',
          fileName: 'Breeder Puppy Vaccination Card.pdf',
        },
        {
          field: dewormingRecordUrl,
          type: 'KENNEL_DEWORMING_RECORD',
          fileName: 'Breeder Deworming Schedule.pdf',
        },
        {
          field: kciPedigreeUrl,
          type: 'KENNEL_KCI_PEDIGREE',
          fileName: 'Kennel Club Pedigree Certificate.pdf',
        },
      ];

      const docChanges: string[] = [];
      for (const spec of docSpecs) {
        if (spec.field === undefined) continue;
        const cleanUrl = typeof spec.field === 'string' ? spec.field.trim() : '';
        const existing = await tx.document.findFirst({
          where: { orderId: current.id, type: spec.type },
          orderBy: { uploadedAt: 'desc' },
        });
        if (!cleanUrl) {
          if (existing) {
            await tx.document.deleteMany({
              where: { orderId: current.id, type: spec.type },
            });
            docChanges.push(`Removed ${spec.type}`);
          }
        } else if (!existing || existing.fileUrl !== cleanUrl) {
          if (existing) {
            await tx.document.deleteMany({
              where: { orderId: current.id, type: spec.type },
            });
          }
          await tx.document.create({
            data: {
              petId: activePetId || null,
              orderId: current.id,
              type: spec.type,
              visibility: 'CUSTOMER_VISIBLE',
              fileName: spec.fileName,
              fileUrl: cleanUrl,
              uploadedById: vendor.id,
            },
          });
          docChanges.push(`${existing ? 'Updated' : 'Added'} ${spec.type}`);
        }
      }

      const fresh = await tx.order.findUnique({
        where: { id: current.id },
        select: {
          id: true,
          orderId: true,
          status: true,
          petId: true,
          vendorAccepted: true,
          pet: true,
          documents: {
            where: {
              type: { in: ['KENNEL_VACCINATION_CARD', 'KENNEL_DEWORMING_RECORD', 'KENNEL_KCI_PEDIGREE'] },
            },
            orderBy: { uploadedAt: 'desc' },
          },
        },
      });

      return { fresh, docChanges };
    });

    await logAudit({
      orderId: order.id,
      userId: vendor.id,
      action: 'VENDOR_ALLOCATION_UPDATED',
      fromState: order.status,
      toState: updatedOrder.fresh?.status || order.status,
      metadata: {
        vendorId: vendor.id,
        swappedPet,
        previousPetId: oldPetLabel,
        newPetId: updatedOrder.fresh?.pet?.petId || null,
        docChanges: updatedOrder.docChanges,
      },
    });

    await notifyAdminAndBreederStage({
      orderId: order.orderId,
      stageTitle: 'Breeder Updated Allocated Pet / Origin Documents',
      stageBadge: 'ALLOCATION UPDATED',
      accentColor: 'blue',
      breedName: order.breed?.name || 'Companion Animal',
      vendorId: vendor.id,
      petIdLabel: updatedOrder.fresh?.pet?.petId || undefined,
      microchipNumber: updatedOrder.fresh?.pet?.microchipNumber || undefined,
      procurementCost: order.procurementCost,
      notes: [
        swappedPet ? `Swapped pet: ${oldPetLabel || 'None'} → ${updatedOrder.fresh?.pet?.petId || 'None'}` : null,
        updatedOrder.docChanges.length > 0 ? `Docs: ${updatedOrder.docChanges.join(', ')}` : null,
      ]
        .filter(Boolean)
        .join(' • ') || 'Breeder saved updated kennel origin details.',
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      data: updatedOrder.fresh,
    });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json({ error: error?.message || 'Unable to update allocation' }, { status: 400 });
  }
}
