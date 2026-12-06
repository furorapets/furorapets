import prisma from './prisma';
import { logAudit } from './audit';
import { assertAgentOrderAccess } from './rbac';
import { notifyAdminAndBreederStage } from './breeder-compliance';

export interface SubmitInspectionInput {
  orderId: string;
  agentId: string;
  photos: string[];
  video?: string | null;
  notes: string;
  physicalCondition: string;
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

export async function submitPickupInspection(input: SubmitInspectionInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: {
      pet: true,
      breed: true,
      agent: { select: { name: true, phone: true } },
    },
  });

  if (!order) throw new Error('Order not found');
  if (!order.petId || !order.pet) throw new Error('Order does not have a linked pet');

  // Enforce single-order agent scoping (PRD §3 & §5 Module H)
  await assertAgentOrderAccess(input.agentId, order.id);

  if (input.result === 'FAIL' && !input.failureReason) {
    throw new Error('Mandatory failureReason and photo evidence required when failing inspection');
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

    if (input.result === 'ACCEPT') {
      // Pass Branch: Order -> PICKUP_ACCEPTED -> MEDICAL_CHECK, Pet -> IN_TRANSIT -> MEDICAL_PENDING
      // If already at or beyond READY_FOR_DELIVERY, keep advanced order/pet status while updating documents
      const nextPetStatus = ['DELIVERED'].includes(order.pet?.status || '')
        ? order.pet!.status
        : 'MEDICAL_PENDING';
      const nextOrderStatus = ['READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status)
        ? order.status
        : 'MEDICAL_CHECK';

      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: nextPetStatus as any },
      });

      // Automatically advance vendor procurement payout to ELIGIBLE_FOR_PAYOUT once delivered to medical center
      const payoutUpdate: Record<string, any> = {};
      if (order.vendorId && order.vendorPayoutStatus !== 'SETTLED') {
        payoutUpdate.vendorPayoutStatus = 'ELIGIBLE_FOR_PAYOUT';
      }

      await tx.order.update({
        where: { id: order.id },
        data: {
          status: nextOrderStatus,
          petPhotoAtPickup: input.photos?.[0] || order.petPhotoAtPickup || null,
          ...payoutUpdate,
        },
      });
    } else {
      // Fail Branch: Order -> INSPECTION_FAILED, Pet -> RETURNED (retained by vendor)
      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: 'RETURNED' },
      });

      await tx.order.update({
        where: { id: order.id },
        data: { status: 'INSPECTION_FAILED' },
      });
    }

    return rec;
  });

  await logAudit({
    orderId: order.id,
    userId: input.agentId,
    action: input.result === 'ACCEPT' ? 'INSPECTION_PASSED' : 'INSPECTION_FAILED',
    fromState: order.status,
    toState: input.result === 'ACCEPT' ? 'MEDICAL_CHECK' : 'INSPECTION_FAILED',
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
          ? 'Pet Picked Up from Breeder Area & Moving to Medical Clinic'
          : 'Physical Pickup Inspection Failed at Breeder Area',
      stageBadge: input.result === 'ACCEPT' ? 'PICKED FROM BREEDER' : 'PICKUP INSPECTION FAILED',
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
          ? `Physical condition: ${input.physicalCondition}. Pet verified and dispatched from breeder kennel toward medical check.`
          : `Failure reason: ${input.failureReason}. Pet retained at breeder kennel.`,
    });
  }

  return inspection;
}

export interface OverwriteInspectionInput {
  orderId: string;
  inspectionId?: string;
  actorId: string;
  photos?: string[];
  video?: string | null;
  notes?: string;
  physicalCondition?: string;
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

    const orderUpdate: any = {};
    if (input.photos !== undefined) {
      orderUpdate.petPhotoAtPickup = input.photos[0] || null;
    }
    if (input.targetOrderStatus) {
      orderUpdate.status = input.targetOrderStatus;
    } else if (input.result === 'FAIL') {
      orderUpdate.status = 'INSPECTION_FAILED';
    } else if (['PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'INSPECTION_FAILED'].includes(order.status)) {
      orderUpdate.status = 'MEDICAL_CHECK';
    }

    if (Object.keys(orderUpdate).length > 0) {
      await tx.order.update({
        where: { id: order.id },
        data: orderUpdate,
      });
    }

    return rec;
  });

  await logAudit({
    orderId: order.id,
    userId: input.actorId,
    action: 'INSPECTION_OVERWRITTEN',
    fromState: order.status,
    toState: input.targetOrderStatus || order.status,
    metadata: {
      result: input.result,
      reason: input.failureReason,
    },
  });

  return inspection;
}
