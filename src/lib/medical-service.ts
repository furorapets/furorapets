import prisma from './prisma';
import { logAudit } from './audit';
import { linkPetToOrder } from './order-service';
import {
  sendCustomerOrderRefundEmail,
  sendCustomerPetReassignedEmail,
} from './email';
import {
  assertBreederAssignable,
  notifyAdminAndBreederStage,
  notifyOrderAssignedDual,
  notifyOrderReverted,
  notifyAgentDispatchChange,
  notifyAdminOrderOverwrite,
} from './breeder-compliance';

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
    include: { pet: true, vendor: true, breed: true, agent: { select: { name: true, phone: true } } },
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

  // Notify BOTH Admin and Breeder / Seller about clinic medical pass or fail
  await notifyAdminAndBreederStage({
    orderId: order.orderId,
    stageTitle:
      input.result === 'APPROVED'
        ? 'Medical Clinic Check PASSED — Breeder Fulfillment Complete'
        : 'Medical Clinic Check FAILED — Action Required',
    stageBadge: input.result === 'APPROVED' ? 'CLINIC PASS' : 'CLINIC FAIL',
    accentColor: input.result === 'APPROVED' ? 'emerald' : 'rose',
    breedName: order.breed?.name || 'Companion Animal',
    vendorId: order.vendorId,
    petIdLabel: order.pet?.petId || null,
    microchipNumber: order.pet?.microchipNumber || null,
    procurementCost: order.procurementCost,
    agentName: order.agent?.name || null,
    agentPhone: order.agent?.phone || null,
    clinicName: result.order.vetClinicName || order.vetClinicName || 'Partner Veterinary Clinic',
    doctorName: result.order.vetDoctorName || order.vetDoctorName || null,
    notes:
      input.result === 'APPROVED'
        ? 'Veterinary fitness check passed cleanly. Breeder work is complete at the medical area and procurement payout is approved for settlement.'
        : `Clinical failure reason: ${input.reason || 'Health criteria not met'}`,
  });

  return result;
}

export interface ResolveMedicalFailureInput {
  orderId: string;
  adminId: string;
  decision: 'REASSIGN' | 'CANCEL_REFUND';
  newPetId?: string;
  newVendorId?: string;
  newAgentId?: string | null;
  procurementCost?: number | null;
  refundAmount?: number | null;
  refundRef?: string | null;
  refundProofUrl?: string | null;
  notes?: string;
  forceRecovery?: boolean;
}

/**
 * Admin-only Failed Order Resolution Console (Medical Failed / Inspection Failed / Recovery)
 * Supports:
 * 1. Reassigning to another available Pet (from same or another Vendor) OR assigning directly to another Vendor
 * 2. Cancelling & Issuing a documented Customer Refund + Furora Refund Email
 */
export async function resolveMedicalFailure(input: ResolveMedicalFailureInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: {
      pet: true,
      breed: true,
      customer: { select: { id: true, name: true, email: true } },
    },
  });

  if (!order) throw new Error('Order not found');

  const allowedStatuses = ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED'];
  if (!input.forceRecovery && !allowedStatuses.includes(order.status)) {
    throw new Error(
      `Cannot resolve order in status '${order.status}'. Only failed orders (${allowedStatuses.join(', ')}) or forced Admin recovery are permitted.`
    );
  }

  const targetCustomerEmail =
    order.customerEmail ||
    (order.customerContact?.includes('@') ? order.customerContact : null) ||
    (order.customer?.email && !order.customer.email.endsWith('@customer.furora.in')
      ? order.customer.email
      : null);

  if (input.decision === 'REASSIGN') {
    if (!input.newPetId && !input.newVendorId) {
      throw new Error('Select a replacement Pet or a new Vendor when reassigning an order');
    }

    // Release previously linked failed pet cleanly
    if (order.petId && order.petId !== input.newPetId) {
      await prisma.pet.update({
        where: { id: order.petId },
        data: {
          status: ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(order.status)
            ? 'RETURNED'
            : 'AVAILABLE',
        },
      });
    }

    // Enforce unexpired breeder certificate on reassignment target
    if (input.newVendorId) {
      await assertBreederAssignable(input.newVendorId);
    }

    // Mode A: Reassign to a specific replacement Pet (from another or same vendor)
    if (input.newPetId) {
      const targetPetInfo = await prisma.pet.findFirst({
        where: { OR: [{ id: input.newPetId }, { petId: input.newPetId }] },
        select: { id: true, vendorId: true },
      });
      if (targetPetInfo?.vendorId) {
        await assertBreederAssignable(targetPetInfo.vendorId);
      }

      const updated = await linkPetToOrder(order.id, input.newPetId, input.adminId, true);
      const nextStatusForPetSwap =
        input.newAgentId !== undefined && input.newAgentId ? 'PICKUP_ASSIGNED' : 'PET_ASSIGNED';

      const reassignExtras: Record<string, any> = {
        petPhotoAtPickup: null,
        medicalCertUrl: null,
        estimatedDeliveryTime: null,
        deliveryOtpHash: null,
        deliveryOtpExpiresAt: null,
        deliveryOtpVerifiedAt: null,
        vendorAccepted: true,
        vendorDeclineReason: null,
        vendorPayoutStatus: 'PENDING_PICKUP',
        vendorPayoutRef: null,
        vendorPayoutAt: null,
        status: nextStatusForPetSwap,
      };
      if (input.newVendorId) reassignExtras.vendorId = input.newVendorId;
      if (input.newAgentId !== undefined) reassignExtras.agentId = input.newAgentId || null;
      if (input.procurementCost !== undefined && input.procurementCost !== null) {
        reassignExtras.procurementCost = Number(input.procurementCost);
      }

      if (nextStatusForPetSwap === 'PICKUP_ASSIGNED' && updated.petId) {
        await prisma.pet
          .update({
            where: { id: updated.petId },
            data: { status: 'PICKUP_PENDING' },
          })
          .catch(() => {});
      }

      const finalReassigned = await prisma.order.update({
        where: { id: order.id },
        data: reassignExtras,
        include: { pet: true, vendor: true, agent: true, breed: true },
      });

      if (order.vendorId && finalReassigned.vendorId && order.vendorId !== finalReassigned.vendorId) {
        notifyOrderReverted({
          orderId: order.orderId,
          breedName: order.breed?.name || 'Companion Animal',
          revertTargetLabel: 'Reassigned Replacement Pet to Alternate Breeder',
          previousVendorId: order.vendorId,
          notifyVendor: true,
          notifyAgent: false,
        }).catch(() => {});
      }

      if (finalReassigned.vendorId) {
        notifyOrderAssignedDual({
          vendorId: finalReassigned.vendorId,
          orderId: order.orderId,
          breedName: order.breed?.name || 'Companion Animal',
          procurementCost: finalReassigned.procurementCost,
          preferredGender: order.preferredGender,
          preferredColour: order.preferredColour,
        }).catch(() => {});
      }

      if (input.newAgentId !== undefined && finalReassigned.agentId !== order.agentId) {
        notifyAgentDispatchChange({
          orderId: order.orderId,
          breedName: order.breed?.name || 'Companion Animal',
          petIdLabel: finalReassigned.pet?.petId || null,
          newAgentId: finalReassigned.agentId,
          previousAgentId: order.agentId,
          vendorName: finalReassigned.vendor?.name || null,
          vendorAddress: finalReassigned.vendor?.address || null,
          vendorMapUrl: finalReassigned.vendor?.mapUrl || null,
          clinicName: finalReassigned.vetClinicName || null,
          clinicAddress: finalReassigned.clinicAddress || null,
          clinicMapUrl: finalReassigned.clinicMapUrl || null,
        }).catch(() => {});
      }

      if (targetCustomerEmail) {
        sendCustomerPetReassignedEmail({
          customerEmail: targetCustomerEmail,
          customerName: order.customerName,
          orderId: order.orderId,
          breedName: order.breed?.name || 'Companion Animal',
          petIdLabel: finalReassigned.pet?.petId || null,
        }).catch(() => {});
      }

      notifyAdminOrderOverwrite({
        orderId: order.orderId,
        actorName: 'Admin HQ Recovery',
        changesSummary: [
          `Failed order resolved cleanly via replacement pet ${finalReassigned.pet?.petId || ''}`,
          `Updated Order Status: ${order.status} -> ${finalReassigned.status}`,
          input.notes ? `Resolution Note: ${input.notes}` : 'Previous failed pet returned to Breeder inventory (RETURNED).',
        ],
      }).catch(() => {});

      return finalReassigned;
    }

    // Mode B: Reassign order directly to Breeder (awaiting Breeder acceptance & new pet allocation before Agent dispatch)
    const vendorUpdateData: any = {
      petId: null,
      vendorId: input.newVendorId,
      agentId: null, // Recall delivery agent until Breeder accepts replacement request
      vendorAccepted: null,
      vendorDeclineReason: null,
      petPhotoAtPickup: null,
      medicalCertUrl: null,
      estimatedDeliveryTime: null,
      deliveryOtpHash: null,
      deliveryOtpExpiresAt: null,
      deliveryOtpVerifiedAt: null,
      vendorPayoutStatus: 'PENDING_PICKUP',
      vendorPayoutRef: null,
      vendorPayoutAt: null,
      status: 'VENDOR_ASSIGNED',
    };
    if (input.procurementCost !== undefined && input.procurementCost !== null) {
      vendorUpdateData.procurementCost = Number(input.procurementCost);
    }

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: vendorUpdateData,
      include: { pet: true, vendor: true, agent: true, breed: true },
    });

    await logAudit({
      orderId: order.id,
      userId: input.adminId,
      action: 'ORDER_VENDOR_REASSIGNED_POST_FAILURE',
      fromState: order.status,
      toState: 'VENDOR_ASSIGNED',
      metadata: {
        previousPetId: order.petId,
        previousVendorId: order.vendorId,
        previousAgentId: order.agentId,
        newVendorId: input.newVendorId,
        notes: input.notes || 'Reassigned to Furora partner breeder for replacement pet',
      },
    });

    if (order.vendorId && order.vendorId !== updated.vendorId) {
      notifyOrderReverted({
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
        revertTargetLabel: 'Reassigned to Another Breeder After Failed Check',
        previousVendorId: order.vendorId,
        notifyVendor: true,
        notifyAgent: false,
      }).catch(() => {});
    }

    if (order.agentId) {
      notifyAgentDispatchChange({
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
        newAgentId: null,
        previousAgentId: order.agentId,
      }).catch(() => {});
    }

    if (updated.vendorId) {
      notifyOrderAssignedDual({
        vendorId: updated.vendorId,
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
        procurementCost: updated.procurementCost,
        preferredGender: order.preferredGender,
        preferredColour: order.preferredColour,
      }).catch(() => {});
    }

    if (targetCustomerEmail) {
      sendCustomerPetReassignedEmail({
        customerEmail: targetCustomerEmail,
        customerName: order.customerName,
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
      }).catch(() => {});
    }

    notifyAdminOrderOverwrite({
      orderId: order.orderId,
      actorName: 'Admin HQ Recovery',
      changesSummary: [
        `Failed order returned to Breeder (${updated.vendor?.name || input.newVendorId}) for replacement pet`,
        'Delivery Agent recalled until Breeder accepts the replacement order',
        input.notes ? `Resolution Note: ${input.notes}` : 'Replacement request queued across all portals.',
      ],
    }).catch(() => {});

    return updated;
  }

  if (input.decision === 'CANCEL_REFUND') {
    if (order.petId) {
      await prisma.pet.update({
        where: { id: order.petId },
        data: {
          status: ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(order.status)
            ? 'RETURNED'
            : 'AVAILABLE',
        },
      });
    }

    const resolvedRefundAmount =
      input.refundAmount !== undefined && input.refundAmount !== null
        ? Number(input.refundAmount)
        : Number(order.advancePaid || 0);

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        status: 'CANCELLED_REFUNDED',
        paymentStatus: 'REFUNDED',
        vendorPayoutStatus: order.vendorId ? 'REFUNDED' : order.vendorPayoutStatus,
        estimatedDeliveryTime: null,
        deliveryOtpHash: null,
        deliveryOtpExpiresAt: null,
        deliveryOtpVerifiedAt: null,
        refundAmount: resolvedRefundAmount,
        refundRef: input.refundRef?.trim() || null,
        refundReason: input.notes?.trim() || 'Admin cancelled & refunded post-inspection failure',
        refundProofUrl: input.refundProofUrl?.trim() || null,
        refundedAt: new Date(),
      },
      include: { pet: true, vendor: true, agent: true, breed: true },
    });

    if (order.vendorId) {
      notifyOrderReverted({
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
        revertTargetLabel: 'Order Cancelled & Customer Refunded',
        previousVendorId: order.vendorId,
        notifyVendor: true,
        notifyAgent: false,
      }).catch(() => {});
    }

    if (order.agentId) {
      notifyAgentDispatchChange({
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
        newAgentId: null,
        previousAgentId: order.agentId,
      }).catch(() => {});
    }

    notifyAdminOrderOverwrite({
      orderId: order.orderId,
      actorName: 'Admin HQ Recovery',
      changesSummary: [
        `Order CANCELLED & REFUNDED cleanly (₹${resolvedRefundAmount.toLocaleString('en-IN')})`,
        input.refundRef ? `Refund Ref: ${input.refundRef}` : 'Synced across Customer, Sales, Breeder & Agent portals',
      ],
    }).catch(() => {});

    await logAudit({
      orderId: order.id,
      userId: input.adminId,
      action: 'ORDER_CANCELLED_REFUNDED_POST_FAILURE',
      fromState: order.status,
      toState: 'CANCELLED_REFUNDED',
      metadata: {
        refundAmount: resolvedRefundAmount,
        refundRef: input.refundRef,
        notes: input.notes || 'Admin approved cancel & refund',
      },
    });

    if (targetCustomerEmail) {
      await sendCustomerOrderRefundEmail({
        customerEmail: targetCustomerEmail,
        customerName: order.customerName,
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
        refundAmount: resolvedRefundAmount,
        refundRef: input.refundRef,
        refundReason: input.notes,
      }).catch((e) => console.warn('[REFUND_EMAIL_WARN]:', e?.message));
    }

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
    include: {
      pet: true,
      breed: true,
      vendor: true,
      agent: { select: { name: true, phone: true } },
      medicalRecords: { orderBy: { timestamp: 'desc' } },
    },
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

  await notifyAdminAndBreederStage({
    orderId: order.orderId,
    stageTitle:
      input.result === 'APPROVED'
        ? 'Medical Clinic Result Updated to PASSED (Admin Overwrite)'
        : 'Medical Clinic Result Updated to FAILED (Admin Overwrite)',
    stageBadge: input.result === 'APPROVED' ? 'CLINIC PASS' : 'CLINIC FAIL',
    accentColor: input.result === 'APPROVED' ? 'emerald' : 'rose',
    breedName: order.breed?.name || 'Companion Animal',
    vendorId: order.vendorId,
    petIdLabel: order.pet?.petId || null,
    procurementCost: order.procurementCost,
    agentName: order.agent?.name || null,
    clinicName: input.vetClinicName || order.vetClinicName || 'Partner Veterinary Clinic',
    doctorName: input.vetDoctorName || order.vetDoctorName || null,
    notes: input.reason || (input.result === 'APPROVED' ? 'Medical check updated to APPROVED by Admin HQ.' : 'Marked FAILED by Admin HQ.'),
  }).catch(() => {});

  return res;
}

