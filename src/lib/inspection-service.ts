import prisma from './prisma';
import { logAudit } from './audit';
import { assertAgentOrderAccess } from './rbac';
import { notifyAdminAndBreederStage, notifyAdminOrderOverwrite } from './breeder-compliance';
import { sendCustomerPetReassignedEmail } from './email';

export interface SubmitInspectionInput {
  orderId: string;
  agentId: string;
  photos: string[];
  video?: string | null;
  notes: string;
  physicalCondition: string;
  checklist?: number[];
  result: 'ACCEPT' | 'FAIL';
  failureReason?: string | null;
  microchipVerified?: boolean;
  microchipNumber?: string | null;
  documents?: Array<{
    type: string;
    visibility?: string;
    fileUrl: string;
    fileName: string;
  }>;
}

function normalizeChecklistIndices(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const valid = input
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < 20);
  return Array.from(new Set(valid)).sort((a, b) => a - b);
}

export async function submitPickupInspection(input: SubmitInspectionInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: {
      pet: true,
      breed: true,
      agent: { select: { name: true, phone: true } },
      customer: { select: { email: true } },
    },
  });

  if (!order) throw new Error('Order not found');
  if (!order.petId || !order.pet) throw new Error('Order does not have a linked pet');

  // Enforce single-order agent scoping (PRD §3 & §5 Module H)
  await assertAgentOrderAccess(input.agentId, order.id);

  if (!['PICKUP_ASSIGNED', 'PICKUP_INSPECTION'].includes(order.status)) {
    throw new Error(
      `Pickup inspection is not allowed in order status '${order.status}'. Order must be 'PICKUP_ASSIGNED' or 'PICKUP_INSPECTION'.`
    );
  }

  if (input.result === 'FAIL' && !input.failureReason?.trim()) {
    throw new Error('Mandatory failureReason required when failing inspection');
  }

  const inspection = await prisma.$transaction(async (tx) => {
    // 1. Create Inspection Record
    const rec = await tx.inspectionRecord.create({
      data: {
        orderId: order.id,
        petId: order.petId!,
        agentId: input.agentId,
        photos: JSON.stringify(input.photos || []),
        video: input.video || null,
        notes: input.notes,
        physicalCondition: input.physicalCondition,
        checklist: JSON.stringify(normalizeChecklistIndices(input.checklist)),
        microchipVerified: Boolean(input.microchipVerified),
        result: input.result,
        failureReason: input.result === 'FAIL' ? input.failureReason : null,
      },
    });

    // 2. Attach any collected vendor compliance documents (Vaccination, Deworming, Pedigree)
    if (input.documents && input.documents.length > 0) {
      // First, delete existing documents of matching types for this order to prevent duplicate rows on resubmission
      const docTypesToReplace = input.documents.map((d) => d.type).filter(Boolean);
      if (docTypesToReplace.length > 0) {
        await tx.document.deleteMany({
          where: {
            orderId: order.id,
            type: { in: docTypesToReplace },
          },
        });
      }

      for (const doc of input.documents) {
        if (!doc.fileUrl) continue;
        await tx.document.create({
          data: {
            orderId: order.id,
            petId: order.petId!,
            type: doc.type,
            visibility: doc.visibility || 'CUSTOMER_VISIBLE',
            fileUrl: doc.fileUrl,
            fileName: doc.fileName || `${doc.type}.pdf`,
            uploadedById: input.agentId,
          },
        });
      }
    }

    // 3. Register pickup photo as a document if present
    if (input.photos && input.photos.length > 0) {
      await tx.document.deleteMany({
        where: {
          orderId: order.id,
          type: 'PET_PICKUP_PHOTO',
        },
      });
      await tx.document.create({
        data: {
          orderId: order.id,
          petId: order.petId!,
          type: 'PET_PICKUP_PHOTO',
          visibility: 'CUSTOMER_VISIBLE',
          fileUrl: input.photos[0],
          fileName: 'Breeder Kennel Physical Pickup Photo.jpg',
          uploadedById: input.agentId,
        },
      });
    }

    // 4. Update microchip number on Pet if confirmed/provided
    if (input.microchipNumber) {
      await tx.pet.update({
        where: { id: order.petId! },
        data: { microchipNumber: input.microchipNumber.trim() },
      });
    }

    let computedToState = order.status;
    if (input.result === 'ACCEPT') {
      // Pass Branch: Order -> PICKUP_ACCEPTED, Pet -> IN_TRANSIT (Payout remains PENDING_PICKUP until MEDICAL_APPROVED)
      const nextPetStatus = ['DELIVERED', 'MEDICAL_APPROVED', 'MEDICAL_PENDING'].includes(order.pet?.status || '')
        ? order.pet!.status
        : 'IN_TRANSIT';
      const nextOrderStatus = ['MEDICAL_CHECK', 'MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status)
        ? order.status
        : 'PICKUP_ACCEPTED';
      computedToState = nextOrderStatus;

      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: nextPetStatus as any },
      });

      await tx.order.update({
        where: { id: order.id },
        data: {
          status: nextOrderStatus,
          petPhotoAtPickup: input.photos?.[0] || order.petPhotoAtPickup || null,
          estimatedDeliveryTime: 'IN_TRANSIT_TO_CLINIC',
        },
      });
    } else {
      // Fail Branch: Order -> INSPECTION_FAILED, Pet -> RETURNED (void payout safely)
      computedToState = 'INSPECTION_FAILED';
      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: 'RETURNED' },
      });

      await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'INSPECTION_FAILED',
          vendorPayoutStatus: order.vendorId ? 'REFUNDED' : order.vendorPayoutStatus,
          estimatedDeliveryTime: null,
        },
      });
    }

    return { rec, computedToState };
  });

  await logAudit({
    orderId: order.id,
    userId: input.agentId,
    action: input.result === 'ACCEPT' ? 'INSPECTION_PASSED' : 'INSPECTION_FAILED',
    fromState: order.status,
    toState: inspection.computedToState,
    metadata: {
      result: input.result,
      petId: order.pet.petId,
      reason: input.failureReason,
    },
  });

  if (order.vendorId) {
    await notifyAdminAndBreederStage({
      orderId: order.orderId,
      stageTitle:
        input.result === 'ACCEPT'
          ? 'Pet Picked Up from Breeder Area (In Transit to Medical Clinic)'
          : 'Physical Pickup Inspection Failed at Breeder Area — Returned to Breeder',
      stageBadge: input.result === 'ACCEPT' ? 'PICKUP ACCEPTED' : 'PICKUP INSPECTION FAILED',
      accentColor: input.result === 'ACCEPT' ? 'blue' : 'rose',
      breedName: order.breed?.name || 'Companion Animal',
      vendorId: order.vendorId,
      petIdLabel: order.pet.petId,
      microchipNumber: input.microchipNumber || order.pet.microchipNumber,
      procurementCost: order.procurementCost,
      agentName: order.agent?.name || null,
      agentPhone: order.agent?.phone || null,
      clinicName: order.vetClinicName || 'Partner Veterinary Clinic',
      notes:
        input.result === 'ACCEPT'
          ? `Physical condition: ${input.physicalCondition}. Pet accepted and in transit to veterinary medical clinic.`
          : `Failure reason: ${input.failureReason}. Pet retained/returned at breeder area for replacement or refund decision.`,
    }).catch(() => {});
  }

  if (input.result === 'FAIL') {
    const customerEmail =
      order.customerEmail ||
      (order.customerContact?.includes('@') ? order.customerContact : null) ||
      (order.customer?.email && !order.customer.email.endsWith('@customer.furora.in') ? order.customer.email : null);
    if (customerEmail) {
      await sendCustomerPetReassignedEmail({
        customerEmail,
        customerName: order.customerName,
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
      }).catch(() => {});
    }
  }

  return inspection.rec;
}

export interface OverwriteInspectionInput {
  orderId: string;
  inspectionId?: string;
  actorId: string;
  photos?: string[];
  video?: string | null;
  notes?: string;
  physicalCondition?: string;
  checklist?: number[];
  microchipVerified?: boolean;
  result: 'ACCEPT' | 'FAIL';
  failureReason?: string | null;
  microchipNumber?: string | null;
  targetOrderStatus?: string;
  documents?: Array<{
    type: string;
    visibility?: string;
    fileUrl: string;
    fileName: string;
  }>;
}

/**
 * Admin Overwrite for Kennel Pickup Inspection Record & Supporting Documents
 */
export async function overwritePickupInspection(input: OverwriteInspectionInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: { pet: true, inspections: { orderBy: { timestamp: 'desc' } } },
  });

  if (!order) throw new Error('Order not found');
  if (input.result === 'FAIL' && !input.failureReason?.trim()) {
    throw new Error('Failure reason is required when marking pickup inspection as FAIL');
  }

  const inspection = await prisma.$transaction(async (tx) => {
    const existingInsp = input.inspectionId
      ? order.inspections.find((i) => i.id === input.inspectionId)
      : order.inspections[0];

    const photosJson = input.photos !== undefined ? JSON.stringify(input.photos) : undefined;
    let rec: any = null;

    if (existingInsp) {
      rec = await tx.inspectionRecord.update({
        where: { id: existingInsp.id },
        data: {
          ...(photosJson !== undefined && { photos: photosJson }),
          ...(input.video !== undefined && { video: input.video || null }),
          ...(input.notes !== undefined && { notes: input.notes.trim() || 'Updated by Admin' }),
          ...(input.physicalCondition !== undefined && {
            physicalCondition: input.physicalCondition.trim() || 'Normal / Sound',
          }),
          ...(input.checklist !== undefined && {
            checklist: JSON.stringify(normalizeChecklistIndices(input.checklist)),
          }),
          ...(input.microchipVerified !== undefined && {
            microchipVerified: Boolean(input.microchipVerified),
          }),
          result: input.result,
          failureReason: input.result === 'FAIL' ? input.failureReason?.trim() || null : null,
          timestamp: new Date(),
        },
      });
    } else if (order.petId) {
      rec = await tx.inspectionRecord.create({
        data: {
          orderId: order.id,
          petId: order.petId,
          agentId: order.agentId || input.actorId,
          photos: photosJson || '[]',
          video: input.video || null,
          notes: input.notes?.trim() || 'Pickup inspection logged by Admin',
          physicalCondition: input.physicalCondition?.trim() || 'Normal / Sound',
          checklist: JSON.stringify(normalizeChecklistIndices(input.checklist)),
          microchipVerified: Boolean(input.microchipVerified),
          result: input.result,
          failureReason: input.result === 'FAIL' ? input.failureReason?.trim() || null : null,
        },
      });
    }

    // Update pickup photo document if photos supplied
    if (input.photos && input.photos.length > 0 && order.petId) {
      await tx.document.deleteMany({
        where: { orderId: order.id, type: 'PET_PICKUP_PHOTO' },
      });
      await tx.document.create({
        data: {
          orderId: order.id,
          petId: order.petId,
          type: 'PET_PICKUP_PHOTO',
          visibility: 'CUSTOMER_VISIBLE',
          fileUrl: input.photos[0],
          fileName: 'Breeder Kennel Physical Pickup Photo.jpg',
          uploadedById: input.actorId,
        },
      });
    }

    // Update additional pickup docs (vaccination, deworming, pedigree)
    if (input.documents && input.documents.length > 0 && order.petId) {
      const typesToReplace = input.documents.map((d) => d.type).filter(Boolean);
      if (typesToReplace.length > 0) {
        await tx.document.deleteMany({
          where: { orderId: order.id, type: { in: typesToReplace } },
        });
      }
      for (const doc of input.documents) {
        if (!doc.fileUrl) continue;
        await tx.document.create({
          data: {
            orderId: order.id,
            petId: order.petId,
            type: doc.type,
            visibility: doc.visibility || 'CUSTOMER_VISIBLE',
            fileUrl: doc.fileUrl,
            fileName: doc.fileName || `${doc.type}.pdf`,
            uploadedById: input.actorId,
          },
        });
      }
    }

    // Update microchip on Pet
    if (input.microchipNumber !== undefined && order.petId) {
      await tx.pet.update({
        where: { id: order.petId },
        data: { microchipNumber: input.microchipNumber ? input.microchipNumber.trim().toUpperCase() : null },
      });
    }

    const resolvedStatus =
      input.targetOrderStatus ||
      (input.result === 'FAIL'
        ? 'INSPECTION_FAILED'
        : ['PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'INSPECTION_FAILED'].includes(order.status)
        ? 'PICKUP_ACCEPTED'
        : order.status);

    const orderUpdate: any = {};
    if (input.photos !== undefined) {
      orderUpdate.petPhotoAtPickup = input.photos[0] || null;
    }
    if (resolvedStatus !== order.status) {
      orderUpdate.status = resolvedStatus;
    }
    if (resolvedStatus === 'INSPECTION_FAILED' && order.vendorId && order.vendorPayoutStatus !== 'SETTLED') {
      orderUpdate.vendorPayoutStatus = 'REFUNDED';
    } else if (resolvedStatus !== 'INSPECTION_FAILED' && order.vendorPayoutStatus === 'REFUNDED') {
      orderUpdate.vendorPayoutStatus = 'PENDING_PICKUP';
    }

    if (order.petId) {
      let syncedPetStatus = order.pet?.status;
      if (resolvedStatus === 'INSPECTION_FAILED') syncedPetStatus = 'RETURNED';
      else if (resolvedStatus === 'PICKUP_ACCEPTED') syncedPetStatus = 'IN_TRANSIT';
      else if (resolvedStatus === 'MEDICAL_CHECK') syncedPetStatus = 'MEDICAL_PENDING';
      else if (['MEDICAL_APPROVED', 'READY_FOR_DELIVERY'].includes(resolvedStatus)) syncedPetStatus = 'MEDICAL_APPROVED';
      else if (resolvedStatus === 'DELIVERY_COMPLETED') syncedPetStatus = 'DELIVERED';

      if (syncedPetStatus && syncedPetStatus !== order.pet?.status) {
        await tx.pet.update({
          where: { id: order.petId },
          data: { status: syncedPetStatus as any },
        });
      }
    }

    if (Object.keys(orderUpdate).length > 0) {
      await tx.order.update({
        where: { id: order.id },
        data: orderUpdate,
      });
    }

    return { rec, resolvedStatus };
  });

  await logAudit({
    orderId: order.id,
    userId: input.actorId,
    action: 'INSPECTION_OVERWRITTEN',
    fromState: order.status,
    toState: inspection.resolvedStatus,
    metadata: {
      result: input.result,
      reason: input.failureReason,
    },
  });

  await notifyAdminOrderOverwrite({
    orderId: order.orderId,
    actorName: order.agentId === input.actorId ? 'Delivery Agent' : 'Admin HQ',
    changesSummary: [
      `Pickup inspection overwritten to ${input.result} (Order Status: ${inspection.resolvedStatus})`,
      input.failureReason ? `Reason: ${input.failureReason}` : 'Inspection evidence synchronized.',
    ],
  }).catch(() => {});

  return inspection.rec;
}
