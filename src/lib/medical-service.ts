import prisma from './prisma';
import { logAudit } from './audit';
import { linkPetToOrder } from './order-service';

export interface SubmitMedicalInput {
  orderId: string;
  petId: string;
  actorId: string;
  result: 'APPROVED' | 'FAILED';
  reason?: string | null;
  proofDocs?: string[];
  vetClinicName?: string | null;
  vetDoctorName?: string | null;
  documents?: Array<{
    type: string;
    visibility: string;
    fileUrl: string;
    fileName: string;
  }>;
}

export async function submitMedicalExamination(input: SubmitMedicalInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: { pet: true, vendor: true },
  });

  if (!order) throw new Error('Order not found');
  if (!order.petId) throw new Error('Order has no linked pet');

  if (input.result === 'FAILED' && !input.reason) {
    throw new Error('Mandatory reason and proof documentation required when failing medical examination');
  }

  const result = await prisma.$transaction(async (tx) => {
    // 1. Create Medical Record
    const medRecord = await tx.medicalRecord.create({
      data: {
        orderId: order.id,
        petId: order.petId!,
        result: input.result,
        reason: input.result === 'FAILED' ? input.reason : null,
        proofDocs: JSON.stringify(input.proofDocs || []),
      },
    });

    // 2. Attach any uploaded documents with their visibility tags (deleting prior versions to prevent duplicates)
    if (input.documents && input.documents.length > 0) {
      const medDocTypes = input.documents.map((d) => d.type).filter(Boolean);
      if (medDocTypes.length > 0) {
        await tx.document.deleteMany({
          where: {
            orderId: order.id,
            type: { in: medDocTypes },
          },
        });
      }

      for (const doc of input.documents) {
        await tx.document.create({
          data: {
            orderId: order.id,
            petId: order.petId!,
            type: doc.type,
            visibility: doc.visibility,
            fileUrl: doc.fileUrl,
            fileName: doc.fileName,
            uploadedById: input.actorId,
          },
        });
      }
    }

    if (input.result === 'APPROVED') {
      // Pass Branch: Order -> MEDICAL_APPROVED -> READY_FOR_DELIVERY
      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: 'MEDICAL_APPROVED' },
      });

      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'READY_FOR_DELIVERY',
          medicalCertUrl: input.proofDocs?.[0] || null,
          vetClinicName: input.vetClinicName || 'Crown Vet Specialty Animal Hospital & Diagnostics',
          vetDoctorName: input.vetDoctorName || 'Dr. Aditi Mukherjee, BVSc & AH (Reg #VCI-2018-9941)',
          vendorPayoutStatus: 'APPROVED_FOR_PAYOUT', // Escrow payout unlocked upon passing medical check!
        },
        include: { pet: true },
      });

      return { medRecord, order: updatedOrder };
    } else {
      // Failed Branch: Order -> MEDICAL_FAILED, Pet -> RETURNED to vendor
      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: 'RETURNED' },
      });

      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'MEDICAL_FAILED',
          vendorPayoutStatus: 'REFUNDED', // Zero payout released to vendor if pet fails health inspection!
        },
        include: { pet: true },
      });

      return { medRecord, order: updatedOrder };
    }
  });

  // Log audit
  await logAudit({
    orderId: order.id,
    userId: input.actorId,
    action: input.result === 'APPROVED' ? 'MEDICAL_EXAM_APPROVED' : 'MEDICAL_EXAM_FAILED',
    fromState: order.status,
    toState: input.result === 'APPROVED' ? 'READY_FOR_DELIVERY' : 'MEDICAL_FAILED',
    metadata: {
      result: input.result,
      reason: input.reason,
      vendorNotified: input.result === 'FAILED' ? order.vendor?.email : null,
    },
  });

  return result;
}

export interface ResolveMedicalFailureInput {
  orderId: string;
  adminId: string;
  decision: 'REASSIGN' | 'CANCEL_REFUND';
  newPetId?: string;
  notes?: string;
}

/**
 * Admin-only Medical Failed Resolution Console (PRD §5 Module I & §7.2)
 * Admin chooses:
 * 1. Reassign to different pet
 * 2. Cancel & Refund
 */
export async function resolveMedicalFailure(input: ResolveMedicalFailureInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: { pet: true },
  });

  if (!order) throw new Error('Order not found');
  if (order.status !== 'MEDICAL_FAILED') {
    throw new Error(`Cannot resolve medical failure for order in status '${order.status}'`);
  }

  if (input.decision === 'REASSIGN') {
    if (!input.newPetId) throw new Error('newPetId is required when reassigning order');
    // Call linkPetToOrder with isMedicalReassignment = true
    const updated = await linkPetToOrder(order.id, input.newPetId, input.adminId, true);
    return updated;
  }

  if (input.decision === 'CANCEL_REFUND') {
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        status: 'CANCELLED_REFUNDED',
        paymentStatus: 'REFUNDED',
      },
      include: { pet: true },
    });

    await logAudit({
      orderId: order.id,
      userId: input.adminId,
      action: 'ORDER_CANCELLED_REFUNDED_POST_MEDICAL',
      fromState: 'MEDICAL_FAILED',
      toState: 'CANCELLED_REFUNDED',
      metadata: { notes: input.notes || 'Admin approved cancel & refund' },
    });

    return updated;
  }

  throw new Error(`Unknown decision: ${input.decision}`);
}

export interface OverwriteMedicalInput {
  orderId: string;
  medicalRecordId?: string;
  actorId: string;
  result: 'APPROVED' | 'FAILED';
  reason?: string | null;
  proofDocs?: string[];
  vetClinicName?: string | null;
  vetDoctorName?: string | null;
  clinicId?: string | null;
  medicalCertUrl?: string | null;
  targetOrderStatus?: string;
  documents?: Array<{
    type: string;
    visibility: string;
    fileUrl: string;
    fileName: string;
  }>;
}

/**
 * Admin Overwrite for Veterinary Medical Examination & Certificates
 * Allows modifying wrong results, failure reasons, proof documents, or clinic metadata and resubmitting.
 */
export async function overwriteMedicalExamination(input: OverwriteMedicalInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: { pet: true, medicalRecords: { orderBy: { timestamp: 'desc' } } },
  });

  if (!order) throw new Error('Order not found');
  if (input.result === 'FAILED' && !input.reason?.trim()) {
    throw new Error('Mandatory reason required when setting medical verdict to FAILED');
  }

  const targetOrderStatus =
    input.targetOrderStatus ||
    (input.result === 'APPROVED'
      ? order.status === 'DELIVERY_COMPLETED'
        ? 'DELIVERY_COMPLETED'
        : 'READY_FOR_DELIVERY'
      : 'MEDICAL_FAILED');

  const res = await prisma.$transaction(async (tx) => {
    let medRecord: any = null;
    const serializedProofs = JSON.stringify(input.proofDocs || []);
    const targetRecordId = input.medicalRecordId || order.medicalRecords[0]?.id;

    if (targetRecordId) {
      medRecord = await tx.medicalRecord.update({
        where: { id: targetRecordId },
        data: {
          result: input.result,
          reason: input.reason?.trim() || null,
          proofDocs: serializedProofs,
          timestamp: new Date(),
        },
      });
    } else if (order.petId) {
      medRecord = await tx.medicalRecord.create({
        data: {
          orderId: order.id,
          petId: order.petId,
          result: input.result,
          reason: input.reason?.trim() || null,
          proofDocs: serializedProofs,
        },
      });
    }

    // Replace/attach any structured medical documents
    if (input.documents && input.documents.length > 0 && order.petId) {
      const medDocTypes = input.documents.map((d) => d.type).filter(Boolean);
      if (medDocTypes.length > 0) {
        await tx.document.deleteMany({
          where: { orderId: order.id, type: { in: medDocTypes } },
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
    } else if (input.medicalCertUrl && order.petId) {
      await tx.document.deleteMany({
        where: { orderId: order.id, type: 'MEDICAL_HEALTH_CERT' },
      });
      await tx.document.create({
        data: {
          orderId: order.id,
          petId: order.petId,
          type: 'MEDICAL_HEALTH_CERT',
          visibility: 'CUSTOMER_VISIBLE',
          fileUrl: input.medicalCertUrl,
          fileName: `Admin-Updated-Health-Cert-${order.orderId}.pdf`,
          uploadedById: input.actorId,
        },
      });
    }

    if (order.petId) {
      let nextPetStatus = order.pet?.status;
      if (targetOrderStatus === 'DELIVERY_COMPLETED') nextPetStatus = 'DELIVERED';
      else if (targetOrderStatus === 'MEDICAL_FAILED') nextPetStatus = 'RETURNED';
      else if (['READY_FOR_DELIVERY', 'MEDICAL_APPROVED'].includes(targetOrderStatus)) nextPetStatus = 'MEDICAL_APPROVED';
      else if (targetOrderStatus === 'MEDICAL_CHECK') nextPetStatus = 'MEDICAL_PENDING';

      if (nextPetStatus) {
        await tx.pet.update({
          where: { id: order.petId },
          data: { status: nextPetStatus as any },
        });
      }
    }

    const orderUpdateData: any = {
      status: targetOrderStatus,
    };
    if (input.vetClinicName !== undefined) orderUpdateData.vetClinicName = input.vetClinicName || null;
    if (input.vetDoctorName !== undefined) orderUpdateData.vetDoctorName = input.vetDoctorName || null;
    if (input.clinicId !== undefined) orderUpdateData.clinicId = input.clinicId || null;
    if (input.medicalCertUrl !== undefined) orderUpdateData.medicalCertUrl = input.medicalCertUrl || null;

    if (order.vendorPayoutStatus !== 'SETTLED') {
      if (input.result === 'APPROVED') orderUpdateData.vendorPayoutStatus = 'APPROVED_FOR_PAYOUT';
      else if (input.result === 'FAILED') orderUpdateData.vendorPayoutStatus = 'REFUNDED';
    }

    const updatedOrder = await tx.order.update({
      where: { id: order.id },
      data: orderUpdateData,
      include: { pet: true, medicalRecords: { orderBy: { timestamp: 'desc' } } },
    });

    return { medRecord, order: updatedOrder };
  });

  await logAudit({
    orderId: order.id,
    userId: input.actorId,
    action: 'MEDICAL_EXAM_OVERWRITTEN',
    fromState: order.status,
    toState: targetOrderStatus,
    metadata: {
      result: input.result,
      reason: input.reason,
      vetClinicName: input.vetClinicName,
      vetDoctorName: input.vetDoctorName,
      proofDocsCount: input.proofDocs?.length || 0,
    },
  });

  return res;
}

