import prisma from './prisma';
import { logAudit } from './audit';
import { linkPetToOrder } from './order-service';
import { assertAgentOrderAccess } from './rbac';
import { generatePetCertificate } from './certificate-service';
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
  petId?: string;
  clinicId?: string | null;
  actorId: string;
  result: 'APPROVED' | 'FAILED';
  reason?: string | null;
  proofDocs?: string[];
  vetClinicName?: string | null;
  vetDoctorName?: string | null;
  parvoTestResult?: string | null;
  distemperTestResult?: string | null;
  coronaTestResult?: string | null;
  medicalNotes?: string | null;
  syncExtraMedicalDocs?: boolean;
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
    include: {
      pet: true,
      vendor: true,
      breed: true,
      agent: { select: { name: true, phone: true } },
      customer: { select: { email: true } },
    },
  });

  if (!order) throw new Error('Order not found');
  if (!order.petId) throw new Error('Order has no linked pet');

  await assertAgentOrderAccess(input.actorId, order.id);

  if (!['PICKUP_ACCEPTED', 'MEDICAL_CHECK'].includes(order.status)) {
    throw new Error(
      `Medical examination is not allowed in order status '${order.status}'. Order must be in 'PICKUP_ACCEPTED' or 'MEDICAL_CHECK'.`
    );
  }

  if (input.result === 'FAILED' && !input.reason?.trim()) {
    throw new Error('Mandatory reason and proof documentation required when failing medical examination');
  }

  if (
    input.result === 'APPROVED' &&
    [input.parvoTestResult, input.distemperTestResult, input.coronaTestResult].some(
      (v) => String(v || '').toUpperCase() === 'POSITIVE'
    )
  ) {
    throw new Error('Cannot approve medical clearance when Parvo, Corona, or Distemper screen is POSITIVE.');
  }

  const clinicPreset = input.clinicId
    ? await prisma.clinic.findUnique({ where: { id: String(input.clinicId) } })
    : null;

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
    const typesToDelete = Array.from(
      new Set([
        ...((input.documents || []).map((d) => d.type).filter(Boolean)),
        ...(input.syncExtraMedicalDocs ? ['VET_EXTRA_DOCUMENT'] : []),
      ])
    );
    if (typesToDelete.length > 0) {
      await tx.document.deleteMany({
        where: {
          orderId: order.id,
          type: { in: typesToDelete },
        },
      });
    }
    if (input.documents && input.documents.length > 0) {
      for (const doc of input.documents) {
        if (!doc.fileUrl) continue;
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
      // Pass Branch: Order -> MEDICAL_APPROVED (exact diagram milestone), Pet -> MEDICAL_APPROVED
      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: 'MEDICAL_APPROVED' },
      });

      const resolvedClinicName = input.vetClinicName?.trim() || clinicPreset?.name || order.vetClinicName || null;
      const resolvedDoctorName = input.vetDoctorName?.trim() || clinicPreset?.doctorName || order.vetDoctorName || null;

      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'MEDICAL_APPROVED',
          medicalCertUrl: input.proofDocs?.[0] || order.medicalCertUrl || null,
          ...(input.clinicId ? { clinicId: input.clinicId } : {}),
          ...(clinicPreset ? { clinicAddress: clinicPreset.address, clinicMapUrl: clinicPreset.mapUrl || null } : {}),
          ...(resolvedClinicName ? { vetClinicName: resolvedClinicName } : {}),
          ...(resolvedDoctorName ? { vetDoctorName: resolvedDoctorName } : {}),
          estimatedDeliveryTime: 'CLINICALLY_CLEARED',
          vendorPayoutStatus: order.vendorId && order.vendorPayoutStatus !== 'SETTLED' ? 'ELIGIBLE_FOR_PAYOUT' : order.vendorPayoutStatus,
        },
        include: { pet: true },
      });

      return { medRecord, order: updatedOrder };
    } else {
      // Failed Branch: Order -> MEDICAL_FAILED, Pet -> RETURNED to vendor area
      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: 'RETURNED' },
      });

      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'MEDICAL_FAILED',
          vendorPayoutStatus: order.vendorId ? 'REFUNDED' : order.vendorPayoutStatus, // Zero payout released to vendor if pet fails health inspection!
          estimatedDeliveryTime: null,
        },
        include: { pet: true },
      });

      return { medRecord, order: updatedOrder };
    }
  });

  if (input.result === 'APPROVED') {
    await generatePetCertificate(order.id).catch(() => {});
  } else {
    const targetCustomerEmail =
      order.customerEmail ||
      (order.customerContact?.includes('@') ? order.customerContact : null) ||
      (order.customer?.email && !order.customer.email.endsWith('@customer.furora.in') ? order.customer.email : null);
    if (targetCustomerEmail) {
      await sendCustomerPetReassignedEmail({
        customerEmail: targetCustomerEmail,
        customerName: order.customerName,
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
      }).catch(() => {});
    }
  }

  // Log audit
  await logAudit({
    orderId: order.id,
    userId: input.actorId,
    action: input.result === 'APPROVED' ? 'MEDICAL_EXAM_APPROVED' : 'MEDICAL_EXAM_FAILED',
    fromState: order.status,
    toState: result.order.status,
    metadata: {
      result: input.result,
      reason: input.reason,
      notes: input.medicalNotes || null,
      parvoTestResult: input.parvoTestResult || null,
      distemperTestResult: input.distemperTestResult || null,
      coronaTestResult: input.coronaTestResult || null,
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
  if (order.status === 'DELIVERY_COMPLETED') {
    throw new Error('Cannot resolve a completed order (DELIVERY_COMPLETED) via failure recovery.');
  }

  if (input.procurementCost !== undefined && input.procurementCost !== null) {
    if (!Number.isFinite(Number(input.procurementCost)) || Number(input.procurementCost) < 0) {
      throw new Error('Procurement cost must be a valid non-negative number.');
    }
  }
  if (input.refundAmount !== undefined && input.refundAmount !== null) {
    if (!Number.isFinite(Number(input.refundAmount)) || Number(input.refundAmount) < 0) {
      throw new Error('Refund amount must be a valid non-negative number.');
    }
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

    // Enforce unexpired breeder certificate on reassignment target BEFORE modifying order
    if (input.newVendorId) {
      await assertBreederAssignable(input.newVendorId);
    }

    // Mode A: Reassign to a specific replacement Pet (from another or same vendor)
    if (input.newPetId) {
      const targetPetInfo = await prisma.pet.findFirst({
        where: { OR: [{ id: input.newPetId }, { petId: input.newPetId }] },
        select: { id: true, petId: true, status: true, vendorId: true },
      });
      if (!targetPetInfo) {
        throw new Error('Replacement pet not found');
      }
      if (targetPetInfo.status !== 'AVAILABLE') {
        throw new Error(`Replacement pet ${targetPetInfo.petId} is '${targetPetInfo.status}' and unavailable.`);
      }
      if (targetPetInfo.vendorId) {
        await assertBreederAssignable(targetPetInfo.vendorId);
      }

      const resolvedVendorId = input.newVendorId || targetPetInfo.vendorId || null;
      const shouldKeepAccepted = Boolean(
        !resolvedVendorId || (resolvedVendorId === order.vendorId && order.vendorAccepted)
      );
      const canDispatchAgentNow = Boolean(input.newAgentId) && shouldKeepAccepted;
      const nextStatusForPetSwap = canDispatchAgentNow ? 'PICKUP_ASSIGNED' : 'PET_ASSIGNED';

      const finalReassigned = await prisma.$transaction(async (tx) => {
        const txOrder = await tx.order.findUnique({ where: { id: order.id } });
        if (!txOrder) throw new Error('Order not found');
        if (!input.forceRecovery && !allowedStatuses.includes(txOrder.status)) {
          throw new Error(`Order status changed concurrently to '${txOrder.status}'.`);
        }

        const txPet = await tx.pet.findUnique({ where: { id: targetPetInfo.id } });
        if (!txPet || txPet.status !== 'AVAILABLE') {
          throw new Error(`Replacement pet ${targetPetInfo.petId} was claimed concurrently.`);
        }

        // Release previously linked pet safely
        if (txOrder.petId && txOrder.petId !== txPet.id) {
          await tx.pet.update({
            where: { id: txOrder.petId },
            data: {
              status: ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(txOrder.status) ? 'RETURNED' : 'AVAILABLE',
            },
          });
        }

        // Clear any stale POD/Certificate and old-run verification docs from prior attempts
        await tx.deliveryRecord.deleteMany({ where: { orderId: txOrder.id } });
        await tx.certificate.deleteMany({ where: { orderId: txOrder.id } });
        await tx.document.deleteMany({
          where: {
            orderId: txOrder.id,
            type: {
              in: [
                'PET_PICKUP_PHOTO',
                'KENNEL_VACCINATION_CARD',
                'KENNEL_DEWORMING_RECORD',
                'KENNEL_KCI_PEDIGREE',
                'KENNEL_PEDIGREE_CERTIFICATE',
                'VET_MEDICAL_CERTIFICATE',
                'VET_VIRAL_TEST_REPORT',
                'VET_EXTRA_DOCUMENT',
                'DELIVERY_HANDOVER_PHOTO',
                'DELIVERY_SIGNED_REPORT',
              ],
            },
          },
        });

        await tx.pet.update({
          where: { id: txPet.id },
          data: { status: nextStatusForPetSwap === 'PICKUP_ASSIGNED' ? 'PICKUP_PENDING' : 'ASSIGNED_TO_ORDER' },
        });

        const reassignExtras: Record<string, any> = {
          petId: txPet.id,
          vendorId: resolvedVendorId,
          agentId: canDispatchAgentNow ? input.newAgentId : null,
          petPhotoAtPickup: null,
          medicalCertUrl: null,
          estimatedDeliveryTime: null,
          deliveryOtpHash: null,
          deliveryOtpExpiresAt: null,
          deliveryOtpVerifiedAt: null,
          vendorAccepted: shouldKeepAccepted,
          vendorDeclineReason: null,
          vendorPayoutStatus: 'PENDING_PICKUP',
          vendorPayoutRef: null,
          vendorPayoutAt: null,
          status: nextStatusForPetSwap,
        };
        if (input.procurementCost !== undefined && input.procurementCost !== null) {
          reassignExtras.procurementCost = Number(input.procurementCost);
        }

        return tx.order.update({
          where: { id: txOrder.id },
          data: reassignExtras,
          include: { pet: true, vendor: true, agent: true, breed: true },
        });
      });

      await logAudit({
        orderId: order.id,
        userId: input.adminId,
        action: 'ORDER_PET_REASSIGNED_POST_FAILURE',
        fromState: order.status,
        toState: finalReassigned.status,
        metadata: {
          previousPetId: order.petId,
          newPetId: finalReassigned.petId,
          newVendorId: finalReassigned.vendorId,
          newAgentId: finalReassigned.agentId,
          notes: input.notes || 'Replacement pet assigned post failure',
        },
      });

      await Promise.allSettled([
        order.vendorId && finalReassigned.vendorId && order.vendorId !== finalReassigned.vendorId
          ? notifyOrderReverted({
              orderId: order.orderId,
              breedName: order.breed?.name || 'Companion Animal',
              revertTargetLabel: 'Reassigned Replacement Pet to Alternate Breeder',
              previousVendorId: order.vendorId,
              notifyVendor: true,
              notifyAgent: false,
            })
          : Promise.resolve(),
        finalReassigned.vendorId
          ? notifyOrderAssignedDual({
              vendorId: finalReassigned.vendorId,
              orderId: order.orderId,
              breedName: order.breed?.name || 'Companion Animal',
              procurementCost: finalReassigned.procurementCost,
              preferredGender: order.preferredGender,
              preferredColour: order.preferredColour,
            })
          : Promise.resolve(),
        input.newAgentId !== undefined && finalReassigned.agentId !== order.agentId
          ? notifyAgentDispatchChange({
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
            })
          : Promise.resolve(),
        targetCustomerEmail
          ? sendCustomerPetReassignedEmail({
              customerEmail: targetCustomerEmail,
              customerName: order.customerName,
              orderId: order.orderId,
              breedName: order.breed?.name || 'Companion Animal',
              petIdLabel: finalReassigned.pet?.petId || null,
            })
          : Promise.resolve(),
        notifyAdminOrderOverwrite({
          orderId: order.orderId,
          actorName: 'Admin HQ Recovery',
          changesSummary: [
            `Failed order resolved cleanly via replacement pet ${finalReassigned.pet?.petId || ''}`,
            `Updated Order Status: ${order.status} -> ${finalReassigned.status}`,
            input.notes ? `Resolution Note: ${input.notes}` : 'Previous failed pet returned to Breeder inventory (RETURNED).',
          ],
        }),
      ]);

      return finalReassigned;
    }

    // Mode B: Reassign order directly to Breeder (awaiting Breeder acceptance & new pet allocation before Agent dispatch)
    const updated = await prisma.$transaction(async (tx) => {
      const txOrder = await tx.order.findUnique({ where: { id: order.id } });
      if (!txOrder) throw new Error('Order not found');
      if (!input.forceRecovery && !allowedStatuses.includes(txOrder.status)) {
        throw new Error(`Order status changed concurrently to '${txOrder.status}'.`);
      }

      if (txOrder.petId) {
        await tx.pet.update({
          where: { id: txOrder.petId },
          data: {
            status: ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(txOrder.status) ? 'RETURNED' : 'AVAILABLE',
          },
        });
      }

      await tx.deliveryRecord.deleteMany({ where: { orderId: txOrder.id } });
      await tx.certificate.deleteMany({ where: { orderId: txOrder.id } });
      await tx.document.deleteMany({
        where: {
          orderId: txOrder.id,
          type: {
            in: [
              'PET_PICKUP_PHOTO',
              'KENNEL_VACCINATION_CARD',
              'KENNEL_DEWORMING_RECORD',
              'KENNEL_KCI_PEDIGREE',
              'KENNEL_PEDIGREE_CERTIFICATE',
              'VET_MEDICAL_CERTIFICATE',
              'VET_VIRAL_TEST_REPORT',
              'VET_EXTRA_DOCUMENT',
              'DELIVERY_HANDOVER_PHOTO',
              'DELIVERY_SIGNED_REPORT',
            ],
          },
        },
      });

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

      return tx.order.update({
        where: { id: txOrder.id },
        data: vendorUpdateData,
        include: { pet: true, vendor: true, agent: true, breed: true },
      });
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

    await Promise.allSettled([
      order.vendorId && order.vendorId !== updated.vendorId
        ? notifyOrderReverted({
            orderId: order.orderId,
            breedName: order.breed?.name || 'Companion Animal',
            revertTargetLabel: 'Reassigned to Another Breeder After Failed Check',
            previousVendorId: order.vendorId,
            notifyVendor: true,
            notifyAgent: false,
          })
        : Promise.resolve(),
      order.agentId
        ? notifyAgentDispatchChange({
            orderId: order.orderId,
            breedName: order.breed?.name || 'Companion Animal',
            newAgentId: null,
            previousAgentId: order.agentId,
          })
        : Promise.resolve(),
      updated.vendorId
        ? notifyOrderAssignedDual({
            vendorId: updated.vendorId,
            orderId: order.orderId,
            breedName: order.breed?.name || 'Companion Animal',
            procurementCost: updated.procurementCost,
            preferredGender: order.preferredGender,
            preferredColour: order.preferredColour,
          })
        : Promise.resolve(),
      targetCustomerEmail
        ? sendCustomerPetReassignedEmail({
            customerEmail: targetCustomerEmail,
            customerName: order.customerName,
            orderId: order.orderId,
            breedName: order.breed?.name || 'Companion Animal',
          })
        : Promise.resolve(),
      notifyAdminOrderOverwrite({
        orderId: order.orderId,
        actorName: 'Admin HQ Recovery',
        changesSummary: [
          `Failed order returned to Breeder (${updated.vendor?.name || input.newVendorId}) for replacement pet`,
          'Delivery Agent recalled until Breeder accepts the replacement order',
          input.notes ? `Resolution Note: ${input.notes}` : 'Replacement request queued across all portals.',
        ],
      }),
    ]);

    return updated;
  }

  if (input.decision === 'CANCEL_REFUND') {
    const resolvedRefundAmount =
      input.refundAmount !== undefined && input.refundAmount !== null
        ? Number(input.refundAmount)
        : Number(order.advancePaid || 0);

    const updated = await prisma.$transaction(async (tx) => {
      const txOrder = await tx.order.findUnique({ where: { id: order.id } });
      if (!txOrder) throw new Error('Order not found');
      if (txOrder.status === 'DELIVERY_COMPLETED') {
        throw new Error('Cannot cancel/refund an already delivered order.');
      }

      if (txOrder.petId) {
        await tx.pet.update({
          where: { id: txOrder.petId },
          data: {
            status: ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(txOrder.status)
              ? 'RETURNED'
              : 'AVAILABLE',
          },
        });
      }

      await tx.deliveryRecord.deleteMany({ where: { orderId: txOrder.id } });
      await tx.certificate.deleteMany({ where: { orderId: txOrder.id } });
      await tx.document.deleteMany({
        where: {
          orderId: txOrder.id,
          type: {
            in: [
              'PET_PICKUP_PHOTO',
              'KENNEL_VACCINATION_CARD',
              'KENNEL_DEWORMING_RECORD',
              'KENNEL_KCI_PEDIGREE',
              'KENNEL_PEDIGREE_CERTIFICATE',
              'VET_MEDICAL_CERTIFICATE',
              'VET_VIRAL_TEST_REPORT',
              'VET_EXTRA_DOCUMENT',
              'DELIVERY_HANDOVER_PHOTO',
              'DELIVERY_SIGNED_REPORT',
            ],
          },
        },
      });

      return tx.order.update({
        where: { id: txOrder.id },
        data: {
          petId: null, // Unlink pet cleanly so AVAILABLE pets are bookable & returned pets remain decoupled
          status: 'CANCELLED_REFUNDED',
          paymentStatus: 'REFUNDED',
          vendorPayoutStatus: txOrder.vendorId ? 'REFUNDED' : txOrder.vendorPayoutStatus,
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
    });

    await Promise.allSettled([
      order.vendorId
        ? notifyOrderReverted({
            orderId: order.orderId,
            breedName: order.breed?.name || 'Companion Animal',
            revertTargetLabel: 'Order Cancelled & Customer Refunded',
            previousVendorId: order.vendorId,
            notifyVendor: true,
            notifyAgent: false,
          })
        : Promise.resolve(),
      order.agentId
        ? notifyAgentDispatchChange({
            orderId: order.orderId,
            breedName: order.breed?.name || 'Companion Animal',
            newAgentId: null,
            previousAgentId: order.agentId,
          })
        : Promise.resolve(),
      notifyAdminOrderOverwrite({
        orderId: order.orderId,
        actorName: 'Admin HQ Recovery',
        changesSummary: [
          `Order CANCELLED & REFUNDED cleanly (₹${resolvedRefundAmount.toLocaleString('en-IN')})`,
          input.refundRef ? `Refund Ref: ${input.refundRef}` : 'Synced across Customer, Sales, Breeder & Agent portals',
        ],
      }),
    ]);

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
  parvoTestResult?: string | null;
  distemperTestResult?: string | null;
  coronaTestResult?: string | null;
  medicalNotes?: string | null;
  syncExtraMedicalDocs?: boolean;
  documents?: Array<{
    type: string;
    visibility: string;
    fileUrl: string;
    fileName: string;
  }>;
}

/**
 * Admin Overwrite (or Assigned Agent Stage 3 Update) for Veterinary Medical Examination & Certificates
 * Allows modifying results, failure reasons, proof documents, or clinic metadata cleanly.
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
  if (
    input.result === 'APPROVED' &&
    [input.parvoTestResult, input.distemperTestResult, input.coronaTestResult].some(
      (v) => String(v || '').toUpperCase() === 'POSITIVE'
    )
  ) {
    throw new Error('Cannot approve medical clearance when Parvo, Corona, or Distemper screen is POSITIVE.');
  }

  const targetOrderStatus =
    input.targetOrderStatus ||
    (input.result === 'APPROVED'
      ? ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status)
        ? order.status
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
    const overwriteDocTypes = Array.from(
      new Set([
        ...((input.documents || []).map((d) => d.type).filter(Boolean)),
        ...(input.syncExtraMedicalDocs ? ['VET_EXTRA_DOCUMENT'] : []),
      ])
    );
    if (overwriteDocTypes.length > 0 && order.petId) {
      await tx.document.deleteMany({
        where: { orderId: order.id, type: { in: overwriteDocTypes } },
      });
    }
    if (input.documents && input.documents.length > 0 && order.petId) {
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
      if (input.result === 'APPROVED') orderUpdateData.vendorPayoutStatus = 'ELIGIBLE_FOR_PAYOUT';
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

