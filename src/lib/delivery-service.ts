import prisma from './prisma';
import { logAudit } from './audit';
import { assertAgentOrderAccess } from './rbac';
import { sendCustomerDeliveryCompletedEmail } from './email';
import { notifyAdminOrderOverwrite } from './breeder-compliance';
import { verifyPassword } from './password';
import { checkRateLimit, resetRateLimit } from './rate-limiter';
import { generatePetCertificate } from './certificate-service';
import { validateOrderTransition, mapOrderStatusToPetStatus } from './state-machine';
import { validateGovId, type GovIdType } from './gov-id-validation';
import { resolveOrderCustomerEmail } from './email-utils';
import { OrderStatus } from '@/types';

export interface SubmitDeliveryInput {
  orderId: string;
  agentId: string;
  photo: string;
  video?: string | null;
  photoWithCustomer?: string | null;
  customerIdCaptured: string;
  govIdType?: GovIdType;
  signedDeliveryReport: string;
  customerAcknowledgement: string;
  deliveryOtp: string;
  balanceCollectedAmount?: number | string | null;
  balancePaymentMethod?: string | null;
  balancePaymentRef?: string | null;
  balancePaymentProofUrl?: string | null;
  balancePaymentProofName?: string | null;
  extraDocuments?: Array<{ name: string; fileUrl: string }>;
}

export async function submitDeliveryCompletion(input: SubmitDeliveryInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: {
      pet: true,
      breed: true,
      agent: { select: { name: true } },
      customer: { select: { email: true } },
    },
  });

  if (!order) throw new Error('Order not found');
  if (!order.petId || !order.pet) throw new Error('Order has no linked pet');

  // Enforce agent scoping
  await assertAgentOrderAccess(input.agentId, order.id);

  if (order.status !== 'READY_FOR_DELIVERY') {
    throw new Error(
      `Cannot complete delivery for order in status '${order.status}'. Order must be 'READY_FOR_DELIVERY'`
    );
  }

  // Mandatory fields including doorstep handover photo & uploaded/captured signed customer document
  if (!input.photo || !input.customerIdCaptured || !input.signedDeliveryReport || !input.customerAcknowledgement) {
    throw new Error(
      'Mandatory delivery fields required: customer handover photo, customer ID captured, signed customer handover document, and customer acknowledgement'
    );
  }

  // Validate & mask Government ID (Aadhaar Verhoeff checksum + UIDAI-safe masking; rejects bare invalid digit strings)
  let storedCustomerId = String(input.customerIdCaptured).trim();
  if (input.govIdType) {
    const idCheck = validateGovId(input.govIdType, storedCustomerId);
    if (!idCheck.valid) {
      throw new Error(idCheck.error || 'Invalid Government ID number.');
    }
    storedCustomerId = idCheck.maskedForStorage;
  } else if (/^\d{13,20}$/.test(storedCustomerId.replace(/\s+/g, ''))) {
    throw new Error('Invalid Government ID number — Aadhaar must be exactly 12 digits.');
  }

  // Enforce verified Email OTP (sent to both Customer and Admin fallback)
  const cleanOtp = String(input.deliveryOtp || '').trim();
  if (!cleanOtp) {
    throw new Error('Customer/Admin 6-digit Delivery Email OTP is required before completing delivery.');
  }
  if (!order.deliveryOtpHash || !order.deliveryOtpExpiresAt) {
    throw new Error('No active Delivery Email OTP found. Click "Send Delivery OTP" to email the customer & admin first.');
  }
  if (new Date(order.deliveryOtpExpiresAt).getTime() < Date.now()) {
    throw new Error('The Delivery Verification OTP has expired (valid 30 mins). Please send a fresh OTP.');
  }
  const otpRate = checkRateLimit(`delivery_otp_verify:${order.id}`, 5, 10 * 60 * 1000);
  if (!otpRate.allowed) {
    await prisma.order
      .update({
        where: { id: order.id },
        data: { deliveryOtpHash: null, deliveryOtpExpiresAt: null },
      })
      .catch(() => {});
    throw new Error(
      `Too many invalid Delivery OTP attempts. Existing OTP invalidated — please send a fresh OTP (retry in ${otpRate.retryAfterSeconds}s).`
    );
  }
  const otpCheck = await verifyPassword(cleanOtp, order.deliveryOtpHash);
  if (!otpCheck.valid) {
    throw new Error('Invalid 6-digit Delivery OTP. Please verify the code from the Customer or HQ Admin email.');
  }
  resetRateLimit(`delivery_otp_verify:${order.id}`);

  // Validate optional/remaining doorstep balance collection
  const currentTotal = Number(order.totalAmount || 0);
  const currentPaid = Number(order.advancePaid || 0);
  const dueBalance = Math.max(0, currentTotal - currentPaid);
  const hasBalanceAmount =
    input.balanceCollectedAmount !== undefined &&
    input.balanceCollectedAmount !== null &&
    String(input.balanceCollectedAmount).trim() !== '';
  const balanceCollected = hasBalanceAmount ? Number(input.balanceCollectedAmount) : 0;
  const cleanBalanceProofUrl = String(input.balancePaymentProofUrl || '').trim();
  const cleanBalanceMethod = String(input.balancePaymentMethod || 'UPI').trim().toUpperCase();
  const cleanBalanceRef = String(input.balancePaymentRef || '').trim();

  if (hasBalanceAmount && (!Number.isFinite(balanceCollected) || balanceCollected < 0)) {
    throw new Error('Balance collected amount must be a valid non-negative number.');
  }
  if (balanceCollected > 0 && dueBalance <= 0) {
    throw new Error(
      'No remaining balance is due on this order. Delivery agents cannot record extra payments.'
    );
  }
  if (balanceCollected > dueBalance + 0.01) {
    throw new Error(
      `Collected amount (₹${balanceCollected.toLocaleString('en-IN')}) cannot exceed remaining balance due (₹${dueBalance.toLocaleString('en-IN')}).`
    );
  }
  if (balanceCollected > 0 && !cleanBalanceProofUrl) {
    throw new Error(
      'Balance Payment Proof upload or camera photo is required when recording a remaining balance payment.'
    );
  }

  const deliveryRecord = await prisma.$transaction(async (tx) => {
    const newAdvancePaid = balanceCollected > 0 ? currentPaid + balanceCollected : currentPaid;
    const nextPaymentStatus =
      balanceCollected > 0 && currentTotal > 0 && newAdvancePaid + 0.01 >= currentTotal
        ? 'PAID'
        : undefined;

    // 0. Atomically claim the order and consume OTP inside the transaction to prevent double completion
    const claimed = await tx.order.updateMany({
      where: {
        id: order.id,
        status: 'READY_FOR_DELIVERY',
        deliveryOtpHash: order.deliveryOtpHash,
      },
      data: {
        status: 'DELIVERY_COMPLETED',
        deliveryOtpVerifiedAt: new Date(),
        deliveryOtpHash: null,
        deliveryOtpExpiresAt: null,
        ...(balanceCollected > 0 ? { advancePaid: newAdvancePaid } : {}),
        ...(nextPaymentStatus ? { paymentStatus: nextPaymentStatus } : {}),
      },
    });
    if (claimed.count === 0) {
      throw new Error('Concurrent delivery completion detected or OTP invalidated. Please refresh and try again.');
    }

    // 1. Create Delivery Record
    const record = await tx.deliveryRecord.create({
      data: {
        orderId: order.id,
        petId: order.petId!,
        agentId: input.agentId,
        photo: input.photo,
        video: input.video || null,
        photoWithCustomer: input.photoWithCustomer || null,
        customerIdCaptured: storedCustomerId,
        signedDeliveryReport: input.signedDeliveryReport,
        customerAcknowledgement: input.customerAcknowledgement,
        status: 'DELIVERY COMPLETED',
      },
    });

    // 2. Register Delivery Documents for verified Customer & Admin viewing
    await tx.document.create({
      data: {
        orderId: order.id,
        petId: order.petId!,
        type: 'DELIVERY_HANDOVER_PHOTO',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: 'Customer Doorstep Handover Photo.jpg',
        fileUrl: input.photoWithCustomer || input.photo,
        uploadedById: input.agentId,
      },
    });

    const signedExt = String(input.signedDeliveryReport || '').toLowerCase().includes('.pdf') ? 'pdf' : 'jpg';
    await tx.document.create({
      data: {
        orderId: order.id,
        petId: order.petId!,
        type: 'DELIVERY_SIGNED_REPORT',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: `Customer Signed Handover Document.${signedExt}`,
        fileUrl: input.signedDeliveryReport,
        uploadedById: input.agentId,
      },
    });

    if (cleanBalanceProofUrl) {
      const defaultProofLabel = `Balance Payment Proof${balanceCollected > 0 ? ` — ₹${balanceCollected.toLocaleString('en-IN')}` : ''} (${cleanBalanceMethod}${cleanBalanceRef ? ` • Ref: ${cleanBalanceRef}` : ''})`;
      await tx.document.deleteMany({
        where: { orderId: order.id, type: 'BALANCE_PAYMENT_PROOF' },
      });
      await tx.document.create({
        data: {
          orderId: order.id,
          petId: order.petId!,
          type: 'BALANCE_PAYMENT_PROOF',
          visibility: 'CUSTOMER_VISIBLE',
          fileName: input.balancePaymentProofName?.trim() || defaultProofLabel,
          fileUrl: cleanBalanceProofUrl,
          uploadedById: input.agentId,
        },
      });
    }

    const validExtraDocs = Array.isArray(input.extraDocuments)
      ? input.extraDocuments.filter((d) => d && String(d.fileUrl || '').trim())
      : [];
    if (validExtraDocs.length > 0) {
      await tx.document.deleteMany({
        where: { orderId: order.id, type: 'DELIVERY_EXTRA_DOCUMENT' },
      });
      for (const extra of validExtraDocs) {
        await tx.document.create({
          data: {
            orderId: order.id,
            petId: order.petId!,
            type: 'DELIVERY_EXTRA_DOCUMENT',
            visibility: 'CUSTOMER_VISIBLE',
            fileName: String(extra.name || '').trim() || 'Additional Handover Document',
            fileUrl: String(extra.fileUrl).trim(),
            uploadedById: input.agentId,
          },
        });
      }
    }

    // 3. Transition Pet to DELIVERED
    await tx.pet.update({
      where: { id: order.petId! },
      data: { status: 'DELIVERED' },
    });

    // 4. Reload updated Order for callers
    const updatedOrder = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { pet: true },
    });

    return { record, order: updatedOrder };
  });

  // Automatically issue verifiable public certificate post-completion
  await generatePetCertificate(order.id).catch(() => {});

  // Log audit
  await logAudit({
    orderId: order.id,
    userId: input.agentId,
    action: 'DELIVERY_COMPLETED',
    fromState: 'READY_FOR_DELIVERY',
    toState: 'DELIVERY_COMPLETED',
    metadata: {
      orderId: order.orderId,
      petId: order.pet.petId,
      customerIdCaptured: input.customerIdCaptured,
      ...(balanceCollected > 0
        ? {
            balanceCollectedAmount: balanceCollected,
            balancePaymentMethod: cleanBalanceMethod,
            balancePaymentRef: cleanBalanceRef || null,
            hasBalancePaymentProof: Boolean(cleanBalanceProofUrl),
          }
        : {}),
    },
  });

  // Notify Customer (white-label QR link) and HQ Admins ONLY (never breeder/vendor on delivery)
  const targetEmail = resolveOrderCustomerEmail(order);

  if (targetEmail) {
    await sendCustomerDeliveryCompletedEmail({
      customerEmail: targetEmail,
      customerName: order.customerName,
      orderId: order.orderId,
      breedName: order.breed?.name || 'Companion Animal',
      petIdLabel: order.pet.petId,
      sex: order.pet.sex,
      colour: order.pet.colour,
      microchipNumber: order.pet.microchipNumber,
      clinicName: order.vetClinicName,
      doctorName: order.vetDoctorName,
      agentName: order.agent?.name || null,
      deliveredAtLabel: new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      }),
    }).catch(() => {});
  }

  await notifyAdminOrderOverwrite({
    orderId: order.orderId,
    actorName: 'Delivery Agent / Logistics',
    changesSummary: [
      `Final Customer Delivery Completed for ${order.customerName} (Pet: ${order.pet.petId})`,
      `Customer Verification: ${input.customerIdCaptured}`,
      ...(balanceCollected > 0
        ? [
            `Remaining Balance Collected: ₹${balanceCollected.toLocaleString('en-IN')} via ${cleanBalanceMethod}${cleanBalanceRef ? ` (Ref: ${cleanBalanceRef})` : ''}`,
            ...(cleanBalanceProofUrl ? ['Balance Payment Proof attached & synced to Customer QR'] : []),
          ]
        : []),
    ],
  }).catch(() => {});

  return deliveryRecord;
}

export interface OverwriteDeliveryInput {
  orderId: string;
  actorId: string;
  photo?: string;
  video?: string | null;
  photoWithCustomer?: string | null;
  customerIdCaptured?: string;
  signedDeliveryReport?: string;
  customerAcknowledgement?: string;
  dateTime?: string;
  targetOrderStatus?: string;
}

/**
 * Admin Overwrite for Proof of Delivery (POD) & Handover Record
 * Can replace wrongly uploaded POD photos, customer IDs, signed reports, or timestamps even after completion.
 */
export async function overwriteDeliveryCompletion(input: OverwriteDeliveryInput) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: input.orderId }, { orderId: input.orderId }] },
    include: {
      pet: true,
      breed: true,
      agent: { select: { name: true } },
      customer: { select: { email: true } },
      deliveryRecord: true,
    },
  });

  if (!order) throw new Error('Order not found');
  if (!order.petId || !order.pet) throw new Error('Order has no linked pet to record delivery against');

  const existing = order.deliveryRecord;
  const finalPhoto = input.photo ?? existing?.photo ?? '';
  const finalCustomerId = input.customerIdCaptured ?? existing?.customerIdCaptured ?? 'Verified by Admin';
  const finalSignedReport = input.signedDeliveryReport ?? existing?.signedDeliveryReport ?? '';
  const finalAck = input.customerAcknowledgement ?? existing?.customerAcknowledgement ?? 'Confirmed by Admin';

  if (!finalPhoto) {
    throw new Error('At least a delivery handover photo is required for Delivery Record');
  }

  const res = await prisma.$transaction(async (tx) => {
    let record: any;
    const deliveryDate = input.dateTime ? new Date(input.dateTime) : existing?.dateTime || new Date();

    if (existing) {
      record = await tx.deliveryRecord.update({
        where: { id: existing.id },
        data: {
          photo: finalPhoto,
          ...(input.video !== undefined && { video: input.video || null }),
          ...(input.photoWithCustomer !== undefined && { photoWithCustomer: input.photoWithCustomer || null }),
          customerIdCaptured: finalCustomerId,
          signedDeliveryReport: finalSignedReport || finalPhoto,
          customerAcknowledgement: finalAck,
          dateTime: deliveryDate,
          status: 'DELIVERY COMPLETED',
        },
      });
    } else {
      record = await tx.deliveryRecord.create({
        data: {
          orderId: order.id,
          petId: order.petId!,
          agentId: order.agentId || input.actorId,
          photo: finalPhoto,
          video: input.video || null,
          photoWithCustomer: input.photoWithCustomer || null,
          customerIdCaptured: finalCustomerId,
          signedDeliveryReport: finalSignedReport || finalPhoto,
          customerAcknowledgement: finalAck,
          dateTime: deliveryDate,
          status: 'DELIVERY COMPLETED',
        },
      });
    }

    // Replace Delivery Documents cleanly
    await tx.document.deleteMany({
      where: {
        orderId: order.id,
        type: { in: ['DELIVERY_HANDOVER_PHOTO', 'DELIVERY_SIGNED_REPORT'] },
      },
    });

    await tx.document.create({
      data: {
        orderId: order.id,
        petId: order.petId!,
        type: 'DELIVERY_HANDOVER_PHOTO',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: 'Customer Doorstep Handover Photo.jpg',
        fileUrl: input.photoWithCustomer || finalPhoto,
        uploadedById: input.actorId,
      },
    });

    if (finalSignedReport) {
      await tx.document.create({
        data: {
          orderId: order.id,
          petId: order.petId!,
          type: 'DELIVERY_SIGNED_REPORT',
          visibility: 'CUSTOMER_VISIBLE',
          fileName: 'Signed Recipient Delivery Handover Receipt.pdf',
          fileUrl: finalSignedReport,
          uploadedById: input.actorId,
        },
      });
    }

    const nextStatus = (input.targetOrderStatus || 'DELIVERY_COMPLETED') as OrderStatus;
    validateOrderTransition(order.status as OrderStatus, nextStatus, true);
    const updatedOrder = await tx.order.update({
      where: { id: order.id },
      data: { status: nextStatus },
      include: { pet: true, deliveryRecord: true },
    });

    const syncedPetStatus = mapOrderStatusToPetStatus(nextStatus, order.pet?.status);
    if (syncedPetStatus && order.pet?.status !== syncedPetStatus) {
      await tx.pet.update({
        where: { id: order.petId! },
        data: { status: syncedPetStatus },
      });
    }

    return { record, order: updatedOrder };
  });

  await logAudit({
    orderId: order.id,
    userId: input.actorId,
    action: 'DELIVERY_POD_OVERWRITTEN',
    fromState: order.status,
    toState: res.order.status,
    metadata: {
      orderId: order.orderId,
      customerIdCaptured: finalCustomerId,
    },
  });

  await notifyAdminOrderOverwrite({
    orderId: order.orderId,
    actorName: 'Admin HQ',
    changesSummary: [
      `Delivery POD / Customer Verification overwritten (Status: ${res.order.status})`,
      `Customer Verification Ref: ${finalCustomerId}`,
    ],
  }).catch(() => {});

  if (res.order.status === 'DELIVERY_COMPLETED') {
    const targetEmail = resolveOrderCustomerEmail(order);
    if (targetEmail) {
      await sendCustomerDeliveryCompletedEmail({
        customerEmail: targetEmail,
        customerName: order.customerName,
        orderId: order.orderId,
        breedName: order.breed?.name || 'Companion Animal',
        petIdLabel: order.pet.petId,
        sex: order.pet.sex,
        colour: order.pet.colour,
        microchipNumber: order.pet.microchipNumber,
        clinicName: order.vetClinicName,
        doctorName: order.vetDoctorName,
        agentName: order.agent?.name || null,
        deliveredAtLabel: new Date(res.record?.dateTime || input.dateTime || Date.now()).toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Kolkata',
        }),
      }).catch(() => {});
    }
  }

  return res;
}
