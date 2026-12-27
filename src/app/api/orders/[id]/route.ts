import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { getCurrentUser } from '@/lib/auth';
import { linkPetToOrder } from '@/lib/order-service';
import { validateOrderTransition, validatePetTransition, mapOrderStatusToPetStatus } from '@/lib/state-machine';
import { sanitizeOrderForRole } from '@/lib/order-sanitizer';
import { logAudit } from '@/lib/audit';
import { OrderStatus, PetStatus } from '@/types';
import {
  sendVendorPayoutSettledEmail,
  sendCustomerPaymentUpdateEmail,
  sendCustomerOrderRefundEmail,
  sendCustomerPetReassignedEmail,
} from '@/lib/email';
import {
  assertBreederAssignable,
  assertBreederCanAccept,
  notifyAdminAndBreederStage,
  notifyOrderAssignedDual,
  notifyOrderReverted,
  notifyAgentDispatchChange,
  notifyAdminOrderOverwrite,
} from '@/lib/breeder-compliance';

function assertBreederAcceptedBeforeAgent(order: any, pendingVendorAccepted?: boolean): string | null {
  const breederAccepted =
    pendingVendorAccepted === true || order.vendorAccepted === true || (!order.vendorId && Boolean(order.petId));
  if (!breederAccepted) {
    return order.vendorId
      ? 'A Delivery Agent can only be assigned after the assigned Breeder / Seller has accepted the order.'
      : 'Please assign a Breeder (and wait for acceptance) or allocate an in-stock Furora pet before assigning a Delivery Agent.';
  }
  if (
    [
      'ORDER_RECEIVED',
      'VENDOR_ASSIGNED',
      'VENDOR_REJECTED',
      'INSPECTION_FAILED',
      'MEDICAL_FAILED',
      'CANCELLED_REFUNDED',
    ].includes(order.status)
  ) {
    return `Cannot dispatch a Delivery Agent while order is in status ${order.status}. Please resolve or reassign the order first.`;
  }
  if (order.status === 'VENDOR_ACCEPTED' && !order.petId) {
    return 'Please allocate a specific Pet ID before dispatching a Delivery Agent.';
  }
  return null;
}

// GET /api/orders/[id]
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { id } = params;

    const order = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderId: id }] },
      include: {
        customer: { select: { id: true, email: true } },
        category: true,
        breed: true,
        pet: true,
        vendor: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            address: true,
            mapUrl: true,
            secondaryAddress: true,
            secondaryMapUrl: true,
            bankAccountName: true,
            bankAccountNumber: true,
            bankIfsc: true,
            bankName: true,
            bankDetailsDoc: true,
          },
        },
        agent: { select: { id: true, name: true, email: true, phone: true } },
        clinic: true,
        inspections: { orderBy: { timestamp: 'desc' } },
        medicalRecords: { orderBy: { timestamp: 'desc' } },
        documents: { orderBy: { uploadedAt: 'desc' } },
        auditLogs: {
          orderBy: { timestamp: 'desc' },
          take: 50,
          include: { user: { select: { name: true, role: true } } },
        },
        deliveryRecord: true,
        certificate: true,
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // Role-based authorization guard (PRD §3)
    if (user.role === 'VENDOR' && order.vendorId !== user.id) {
      return NextResponse.json({ error: 'Vendor unauthorized to view unassigned order' }, { status: 403 });
    }
    if (user.role === 'DELIVERY_AGENT' && order.agentId !== user.id) {
      return NextResponse.json({ error: 'Delivery agent unauthorized to view unassigned order' }, { status: 403 });
    }
    if (user.role === 'CUSTOMER' && order.customerId !== user.id) {
      return NextResponse.json({ error: 'Customer unauthorized to view other orders' }, { status: 403 });
    }

    return NextResponse.json(
      {
        success: true,
        data: sanitizeOrderForRole(order, user.role, {
          includeQrToken: user.role === 'ADMIN' || user.role === 'CUSTOMER' || user.role === 'SALES' || user.role === 'DELIVERY_AGENT',
        }),
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (error) {
    return rbacErrorResponse(error);
  }
}

// PUT /api/orders/[id] - Transition order status or assign vendor/agent/pet
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { id } = params;
    const body = await req.json();
    const {
      status,
      vendorId,
      agentId,
      petId,
      isMedicalReassignment,
      vetClinicName,
      vetDoctorName,
      clinicId,
      clinicAddress,
      clinicMapUrl,
      action,
      vendorAccepted,
      vendorDeclineReason,
    } = body;

    const existingOrder = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderId: id }] },
      include: { pet: true, breed: true, vendor: true },
    });

    if (!existingOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // 0.0 Sales / Admin Coordination Call Log & Internal Note Append
    if (action === 'ADD_SALES_NOTE') {
      if (!['SALES', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Only Sales Team or Admin can add booking coordination notes' }, { status: 403 });
      }
      const cleanNote = String(body.note || body.salesNote || '').trim();
      if (!cleanNote) {
        return NextResponse.json({ error: 'Please enter a coordination note before saving.' }, { status: 400 });
      }
      const tag = body.tag ? String(body.tag).trim() : null;
      const refundRequested = Boolean(body.refundRequested);
      const stamp = new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      });
      const entryLine = `[${stamp} • ${user.name || user.role} (${user.role})${tag ? ` — ${tag}` : ''}]: ${cleanNote}`;
      const combinedNotes = existingOrder.internalNotes
        ? `${existingOrder.internalNotes}\n${entryLine}`
        : entryLine;

      const updatedNoteOrder = await prisma.order.update({
        where: { id: existingOrder.id },
        data: { internalNotes: combinedNotes },
        include: { pet: true, vendor: true, agent: true, breed: true },
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: refundRequested ? 'SALES_REFUND_REQUESTED' : 'SALES_NOTE_ADDED',
        fromState: existingOrder.status,
        toState: existingOrder.status,
        metadata: {
          note: cleanNote,
          tag,
          refundRequested,
          actorName: user.name,
          actorRole: user.role,
        },
      });

      if (refundRequested || tag) {
        await notifyAdminOrderOverwrite({
          orderId: existingOrder.orderId,
          actorName: `${user.name || 'Sales Executive'} (${user.role})`,
          changesSummary: [
            refundRequested ? 'Customer declined replacement & requested REFUND' : `Sales coordination log (${tag || 'Note'})`,
            cleanNote,
          ],
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updatedNoteOrder, user.role),
        message: 'Coordination note recorded onto booking timeline.',
      });
    }

    // 0. Manual Vendor Acceptance / Decline Actions
    if (action === 'VENDOR_ACCEPT' || vendorAccepted === true) {
      if (!['VENDOR', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Only assigned Breeder or Admin can accept this order' }, { status: 403 });
      }
      if (user.role === 'VENDOR' && existingOrder.vendorId !== user.id) {
        return NextResponse.json({ error: 'Unauthorized to accept order assigned to another breeder' }, { status: 403 });
      }
      if (existingOrder.status !== 'VENDOR_ASSIGNED') {
        return NextResponse.json(
          { error: `Cannot accept order in status '${existingOrder.status}'. Order must be in 'VENDOR_ASSIGNED'.` },
          { status: 400 }
        );
      }
      if (existingOrder.vendorId) {
        try {
          await assertBreederCanAccept(existingOrder.vendorId);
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
      }
      const updated = await prisma.$transaction(async (tx) => {
        const claimed = await tx.order.updateMany({
          where: {
            id: existingOrder.id,
            status: 'VENDOR_ASSIGNED',
            ...(user.role === 'VENDOR' ? { vendorId: user.id } : {}),
          },
          data: {
            vendorAccepted: true,
            vendorDeclineReason: null,
            status: 'VENDOR_ACCEPTED',
          },
        });
        if (claimed.count === 0) {
          throw new Error('Order is no longer available in VENDOR_ASSIGNED status');
        }
        return tx.order.findUniqueOrThrow({
          where: { id: existingOrder.id },
          include: { pet: true, vendor: true, agent: true, breed: true },
        });
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'VENDOR_ORDER_ACCEPTED',
        fromState: existingOrder.status,
        toState: 'VENDOR_ACCEPTED',
        metadata: { vendorId: existingOrder.vendorId || user.id },
      });

      if (updated.vendorId) {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle: 'Order Accepted by Breeder / Seller',
          stageBadge: 'ORDER ACCEPTED',
          accentColor: 'emerald',
          breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
          vendorId: updated.vendorId,
          petIdLabel: updated.pet?.petId || null,
          procurementCost: updated.procurementCost,
          notes: 'Breeder accepted this order assignment cleanly.',
        });
      }

      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updated, user.role),
        message: 'Order successfully accepted by breeder',
      });
    }

    if (action === 'VENDOR_DECLINE' || vendorAccepted === false) {
      if (!['VENDOR', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Only assigned Breeder or Admin can decline this order' }, { status: 403 });
      }
      if (user.role === 'VENDOR' && existingOrder.vendorId !== user.id) {
        return NextResponse.json({ error: 'Unauthorized to decline order assigned to another breeder' }, { status: 403 });
      }
      if (existingOrder.status !== 'VENDOR_ASSIGNED' || !existingOrder.vendorId) {
        return NextResponse.json(
          { error: `Cannot decline order in status '${existingOrder.status}'.` },
          { status: 400 }
        );
      }
      const declineMsg = vendorDeclineReason || body.reason || 'Breeder / Seller unable to fulfill requested pet order';
      const decliningVendorId = existingOrder.vendorId;
      const updated = await prisma.$transaction(async (tx) => {
        const claimed = await tx.order.updateMany({
          where: {
            id: existingOrder.id,
            status: 'VENDOR_ASSIGNED',
            ...(user.role === 'VENDOR' ? { vendorId: user.id } : {}),
          },
          data: {
            vendorAccepted: false,
            vendorDeclineReason: declineMsg,
            vendorId: null,
            status: 'ORDER_RECEIVED',
          },
        });
        if (claimed.count === 0) {
          throw new Error('Order is no longer available in VENDOR_ASSIGNED status');
        }
        return tx.order.findUniqueOrThrow({
          where: { id: existingOrder.id },
          include: { pet: true, vendor: true, agent: true, breed: true },
        });
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'VENDOR_ORDER_DECLINED',
        fromState: existingOrder.status,
        toState: 'ORDER_RECEIVED',
        metadata: { vendorId: decliningVendorId, reason: declineMsg },
      });

      if (decliningVendorId) {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle: 'Order Declined by Breeder / Seller',
          stageBadge: 'ORDER DECLINED',
          accentColor: 'rose',
          breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
          vendorId: decliningVendorId,
          procurementCost: existingOrder.procurementCost,
          notes: `Decline Reason: ${declineMsg}`,
        });
      }

      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updated, user.role),
        message: 'Order declined by breeder and reset to pool',
      });
    }

    // 0.05 Delivery Agent Acceptance, Kennel Arrival, Clinic Check-in & Delivery Dispatch Actions
    if (action === 'AGENT_ACCEPT') {
      if (!['DELIVERY_AGENT', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Only Delivery Agent or Admin can accept pickup dispatch' }, { status: 403 });
      }
      if (user.role === 'DELIVERY_AGENT' && existingOrder.agentId !== user.id) {
        return NextResponse.json({ error: 'This order is not currently assigned to your delivery account' }, { status: 403 });
      }
      if (['CANCELLED_REFUNDED', 'DELIVERY_COMPLETED', 'INSPECTION_FAILED', 'MEDICAL_FAILED', 'VENDOR_REJECTED'].includes(existingOrder.status)) {
        return NextResponse.json({ error: `Cannot accept order in status ${existingOrder.status}` }, { status: 400 });
      }
      if (['ORDER_RECEIVED', 'VENDOR_ASSIGNED'].includes(existingOrder.status) && !existingOrder.vendorAccepted) {
        return NextResponse.json(
          { error: 'Breeder must accept this order before pickup dispatch can start.' },
          { status: 400 }
        );
      }
      if (!existingOrder.petId) {
        return NextResponse.json(
          { error: 'A specific Pet ID must be allocated to this order before agent dispatch acceptance.' },
          { status: 400 }
        );
      }

      const nextAgentStatus = ['PET_ASSIGNED', 'AGENT_ASSIGNED', 'PICKUP_ASSIGNED'].includes(
        existingOrder.status
      )
        ? 'PICKUP_ASSIGNED'
        : existingOrder.status;

      if (existingOrder.petId && existingOrder.pet?.status && ['AVAILABLE', 'RESERVED', 'ASSIGNED_TO_ORDER'].includes(existingOrder.pet.status)) {
        await prisma.pet
          .update({
            where: { id: existingOrder.petId },
            data: { status: 'PICKUP_PENDING' },
          })
          .catch(() => {});
      }

      const updated = await prisma.order.update({
        where: { id: existingOrder.id },
        data: {
          status: nextAgentStatus,
          estimatedDeliveryTime: body.estimatedDeliveryTime || 'EN_ROUTE_TO_BREEDER',
        },
        include: { pet: true, vendor: true, agent: true, breed: true },
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'AGENT_ASSIGNMENT_ACCEPTED',
        fromState: existingOrder.status,
        toState: nextAgentStatus,
        metadata: { agentId: user.id, estimatedDeliveryTime: updated.estimatedDeliveryTime },
      });

      if (updated.vendorId) {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle: 'Delivery Agent Accepted & En Route to Breeder Kennel',
          stageBadge: 'AGENT EN ROUTE',
          accentColor: 'blue',
          breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
          vendorId: updated.vendorId,
          petIdLabel: updated.pet?.petId || null,
          agentName: updated.agent?.name || user.name || null,
          agentPhone: updated.agent?.phone || null,
          clinicName: updated.vetClinicName || null,
          notes: 'The assigned Furora delivery executive accepted the dispatch and is en route to pick up the pet.',
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updated, user.role),
        message: 'Assignment accepted! You are now en route to the breeder kennel facility.',
      });
    }

    if (action === 'AGENT_ARRIVE_KENNEL') {
      if (!['DELIVERY_AGENT', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Only Delivery Agent or Admin can mark kennel arrival' }, { status: 403 });
      }
      if (user.role === 'DELIVERY_AGENT' && existingOrder.agentId !== user.id) {
        return NextResponse.json({ error: 'This order is not currently assigned to your delivery account' }, { status: 403 });
      }
      if (!existingOrder.petId) {
        return NextResponse.json({ error: 'A linked Pet ID is required before kennel inspection can start.' }, { status: 400 });
      }
      if (!['PET_ASSIGNED', 'AGENT_ASSIGNED', 'PICKUP_ASSIGNED', 'PICKUP_INSPECTION'].includes(existingOrder.status)) {
        return NextResponse.json({ error: `Cannot mark kennel arrival from status ${existingOrder.status}` }, { status: 400 });
      }

      if (existingOrder.petId) {
        await prisma.pet
          .update({
            where: { id: existingOrder.petId },
            data: { status: 'PICKUP_PENDING' },
          })
          .catch(() => {});
      }

      const updated = await prisma.order.update({
        where: { id: existingOrder.id },
        data: {
          status: 'PICKUP_INSPECTION',
          estimatedDeliveryTime: body.estimatedDeliveryTime || 'ARRIVED_AT_KENNEL',
        },
        include: { pet: true, vendor: true, agent: true, breed: true },
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'AGENT_ARRIVED_AT_KENNEL',
        fromState: existingOrder.status,
        toState: 'PICKUP_INSPECTION',
        metadata: { agentId: user.id },
      });

      if (updated.vendorId) {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle: 'Operations Agent Arrived at Breeder Area for Pickup',
          stageBadge: 'ARRIVED AT BREEDER',
          accentColor: 'amber',
          breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
          vendorId: updated.vendorId,
          petIdLabel: updated.pet?.petId || null,
          agentName: updated.agent?.name || user.name || null,
          agentPhone: updated.agent?.phone || null,
          notes: 'Agent has reached the breeder kennel location and started physical pickup verification.',
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updated, user.role),
        message: 'Arrival confirmed! Pickup Inspection & Document Collection is now open.',
      });
    }

    if (action === 'AGENT_ARRIVE_CLINIC') {
      if (!['DELIVERY_AGENT', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Only Delivery Agent or Admin can check pet into clinic' }, { status: 403 });
      }
      if (user.role === 'DELIVERY_AGENT' && existingOrder.agentId !== user.id) {
        return NextResponse.json({ error: 'This order is not currently assigned to your delivery account' }, { status: 403 });
      }
      if (!['PICKUP_ACCEPTED', 'MEDICAL_CHECK'].includes(existingOrder.status)) {
        return NextResponse.json(
          { error: `Cannot enter Vet Clinic Check-in from status '${existingOrder.status}'. Complete Pickup Inspection first.` },
          { status: 400 }
        );
      }

      const clinicRecord = clinicId
        ? await prisma.clinic.findUnique({ where: { id: String(clinicId) } })
        : null;

      const updated = await prisma.$transaction(async (tx) => {
        if (existingOrder.petId) {
          await tx.pet.update({
            where: { id: existingOrder.petId },
            data: { status: 'MEDICAL_PENDING' },
          });
        }
        return tx.order.update({
          where: { id: existingOrder.id },
          data: {
            status: 'MEDICAL_CHECK',
            estimatedDeliveryTime: body.estimatedDeliveryTime || 'ARRIVED_AT_CLINIC',
            ...(clinicRecord
              ? {
                  clinicId: clinicRecord.id,
                  vetClinicName: clinicRecord.name,
                  vetDoctorName: existingOrder.vetDoctorName || clinicRecord.doctorName || null,
                  clinicAddress: clinicRecord.address,
                  clinicMapUrl: clinicRecord.mapUrl || null,
                }
              : {}),
          },
          include: { pet: true, vendor: true, agent: true, breed: true, clinic: true },
        });
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'AGENT_ARRIVED_AT_CLINIC',
        fromState: existingOrder.status,
        toState: 'MEDICAL_CHECK',
        metadata: { agentId: user.id, clinicName: updated.vetClinicName, clinicId: updated.clinicId },
      });

      if (updated.vendorId) {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle: 'Pet Arrived & Checked In at Veterinary Clinic Area',
          stageBadge: 'AT MEDICAL CLINIC',
          accentColor: 'indigo',
          breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
          vendorId: updated.vendorId,
          petIdLabel: updated.pet?.petId || null,
          agentName: updated.agent?.name || user.name || null,
          agentPhone: updated.agent?.phone || null,
          clinicName: updated.vetClinicName || 'Partner Veterinary Clinic',
          doctorName: updated.vetDoctorName || null,
          notes: 'Agent has checked the pet in at the assigned veterinary clinic for comprehensive health evaluation.',
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updated, user.role),
        message: 'Checked in at Veterinary Clinic! Clinical examination is now active.',
      });
    }

    if (action === 'AGENT_DEPART_DELIVERY') {
      if (!['DELIVERY_AGENT', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Only Delivery Agent or Admin can depart for customer delivery' }, { status: 403 });
      }
      if (user.role === 'DELIVERY_AGENT' && existingOrder.agentId !== user.id) {
        return NextResponse.json({ error: 'This order is not currently assigned to your delivery account' }, { status: 403 });
      }
      if (!['MEDICAL_APPROVED', 'READY_FOR_DELIVERY'].includes(existingOrder.status)) {
        return NextResponse.json(
          { error: `Cannot depart for delivery from status '${existingOrder.status}'. Veterinary medical clearance is required first.` },
          { status: 400 }
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (existingOrder.petId) {
          await tx.pet.update({
            where: { id: existingOrder.petId },
            data: { status: 'MEDICAL_APPROVED' },
          });
        }
        return tx.order.update({
          where: { id: existingOrder.id },
          data: {
            status: 'READY_FOR_DELIVERY',
            estimatedDeliveryTime: body.estimatedDeliveryTime || 'OUT_FOR_DELIVERY',
          },
          include: { pet: true, vendor: true, agent: true, breed: true },
        });
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'AGENT_DEPARTED_FOR_DELIVERY',
        fromState: existingOrder.status,
        toState: 'READY_FOR_DELIVERY',
        metadata: { agentId: user.id },
      });

      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updated, user.role),
        message: 'Delivery dispatch started! You can now verify the Customer Delivery OTP at handover.',
      });
    }

    // 0.1 Admin Full or Stage-by-Stage Revert Action (Syncs Order, Pet, Breeder, Delivery Agent & Emails)
    if (action === 'REVERT_ASSIGNMENT' || action === 'REVERT_STAGE') {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can revert order assignments' }, { status: 403 });
      }

      const revertTarget: 'ORDER_RECEIVED' | 'VENDOR_ASSIGNED' | 'PET_ASSIGNED' =
        body.revertTarget === 'VENDOR_ASSIGNED'
          ? 'VENDOR_ASSIGNED'
          : body.revertTarget === 'PET_ASSIGNED' && existingOrder.petId
          ? 'PET_ASSIGNED'
          : 'ORDER_RECEIVED';

      const prevVendorId = existingOrder.vendorId;
      const prevAgentId = existingOrder.agentId;
      const prevPetId = existingOrder.petId;
      const reasonNote = body.reason ? String(body.reason).trim() : null;

      const revertUpdate: any = {
        agentId: null,
        clinicId: null,
        vetClinicName: null,
        vetDoctorName: null,
        clinicAddress: null,
        clinicMapUrl: null,
        petPhotoAtPickup: null,
        medicalCertUrl: null,
        estimatedDeliveryTime: null,
        vendorDeclineReason: null,
        deliveryOtpHash: null,
        deliveryOtpExpiresAt: null,
        deliveryOtpVerifiedAt: null,
        refundAmount: null,
        refundRef: null,
        refundReason: null,
        refundProofUrl: null,
        refundedAt: null,
      };

      const updated = await prisma.$transaction(async (tx) => {
        await tx.deliveryRecord.deleteMany({ where: { orderId: existingOrder.id } });
        await tx.certificate.deleteMany({ where: { orderId: existingOrder.id } });
        await tx.inspectionRecord.deleteMany({ where: { orderId: existingOrder.id } });
        await tx.medicalRecord.deleteMany({ where: { orderId: existingOrder.id } });

        const docTypesToClear =
          revertTarget === 'PET_ASSIGNED'
            ? [
                'PET_PICKUP_PHOTO',
                'VET_MEDICAL_CERTIFICATE',
                'VET_VIRAL_TEST_REPORT',
                'VET_EXTRA_DOCUMENT',
                'DELIVERY_HANDOVER_PHOTO',
                'DELIVERY_SIGNED_REPORT',
                'DELIVERY_EXTRA_DOCUMENT',
                'DELIVERY_REPORT',
                'BALANCE_PAYMENT_PROOF',
                'CUSTOMER_REFUND_PROOF',
              ]
            : [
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
                'DELIVERY_EXTRA_DOCUMENT',
                'DELIVERY_REPORT',
                'BALANCE_PAYMENT_PROOF',
                'CUSTOMER_REFUND_PROOF',
              ];
        await tx.document.deleteMany({
          where: {
            orderId: existingOrder.id,
            type: { in: docTypesToClear },
          },
        });

        if (revertTarget === 'ORDER_RECEIVED') {
          if (prevPetId) {
            await tx.pet.update({
              where: { id: prevPetId },
              data: { status: 'AVAILABLE' },
            });
          }
          Object.assign(revertUpdate, {
            vendorId: null,
            petId: null,
            vendorAccepted: false,
            procurementCost: null,
            vendorPayoutStatus: 'UNASSIGNED',
            vendorPayoutRef: null,
            vendorPayoutAt: null,
            vendorPayoutNotes: null,
            vendorPayoutProofUrl: null,
            status: 'ORDER_RECEIVED',
          });
        } else if (revertTarget === 'VENDOR_ASSIGNED') {
          if (prevPetId) {
            await tx.pet.update({
              where: { id: prevPetId },
              data: { status: 'AVAILABLE' },
            });
          }
          Object.assign(revertUpdate, {
            petId: null,
            vendorAccepted: false,
            vendorPayoutStatus: existingOrder.vendorId ? 'PENDING_PICKUP' : 'UNASSIGNED',
            vendorPayoutRef: null,
            vendorPayoutAt: null,
            vendorPayoutProofUrl: null,
            status: 'VENDOR_ASSIGNED',
          });
        } else {
          if (prevPetId) {
            await tx.pet.update({
              where: { id: prevPetId },
              data: { status: 'ASSIGNED_TO_ORDER' },
            });
          }
          Object.assign(revertUpdate, {
            vendorAccepted: true,
            vendorPayoutStatus: existingOrder.vendorId ? 'PENDING_PICKUP' : 'UNASSIGNED',
            vendorPayoutRef: null,
            vendorPayoutAt: null,
            vendorPayoutProofUrl: null,
            status: 'PET_ASSIGNED',
          });
        }

        return tx.order.update({
          where: { id: existingOrder.id },
          data: revertUpdate,
          include: { pet: true, vendor: true, agent: true, breed: true },
        });
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: `ORDER_REVERTED_TO_${revertTarget}`,
        fromState: existingOrder.status,
        toState: revertTarget,
        metadata: {
          previousVendorId: prevVendorId,
          previousAgentId: prevAgentId,
          previousPetId: prevPetId,
          reason: reasonNote,
        },
      });

      await notifyOrderReverted({
        orderId: existingOrder.orderId,
        breedName: existingOrder.breed?.name || 'Companion Animal',
        revertTargetLabel: revertTarget.replace(/_/g, ' '),
        reason: reasonNote,
        previousVendorId: prevVendorId,
        previousAgentId: prevAgentId,
        notifyVendor: revertTarget === 'ORDER_RECEIVED' || revertTarget === 'VENDOR_ASSIGNED',
        notifyAgent: Boolean(prevAgentId),
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updated, user.role),
        message: `Order reverted cleanly to ${revertTarget.replace(/_/g, ' ')} across all linked portals.`,
      });
    }

    // 1. Pet Linking request (delegates to permanent linking service)
    if (petId) {
      if (!['ADMIN', 'VENDOR'].includes(user.role)) {
        return NextResponse.json(
          { error: 'Only Admin or the assigned Breeder can link a pet to an order' },
          { status: 403 }
        );
      }
      if (user.role === 'VENDOR' && existingOrder.vendorId !== user.id) {
        return NextResponse.json(
          { error: 'Unauthorized: this order is not assigned to your breeder account' },
          { status: 403 }
        );
      }
      if (body.procurementCost !== undefined && user.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Only Admin can quote or update pet procurement price' },
          { status: 403 }
        );
      }
      let parsedQuoteOnLink: number | null | undefined = undefined;
      if (user.role === 'ADMIN' && body.procurementCost !== undefined) {
        if (body.procurementCost === '' || body.procurementCost === null) {
          parsedQuoteOnLink = null;
        } else {
          const parsed = Number(body.procurementCost);
          if (!Number.isFinite(parsed) || parsed < 0) {
            return NextResponse.json(
              { error: 'Please enter a valid non-negative procurement amount.' },
              { status: 400 }
            );
          }
          parsedQuoteOnLink = parsed;
        }
      }
      let updated = await linkPetToOrder(
        existingOrder.id,
        petId,
        user.id,
        Boolean(isMedicalReassignment)
      );
      if (user.role === 'ADMIN' && parsedQuoteOnLink !== undefined) {
        updated = await prisma.order.update({
          where: { id: existingOrder.id },
          data: {
            procurementCost: parsedQuoteOnLink,
            ...(parsedQuoteOnLink !== null &&
            (!updated.vendorPayoutStatus || updated.vendorPayoutStatus === 'UNASSIGNED')
              ? { vendorPayoutStatus: 'PENDING_PICKUP' }
              : {}),
          },
          include: {
            pet: true,
            vendor: { select: { id: true, name: true, email: true, phone: true, address: true } },
            category: true,
            breed: true,
          },
        });
        await logAudit({
          orderId: existingOrder.id,
          userId: user.id,
          action: 'ORDER_PROCUREMENT_PRICE_QUOTED',
          fromState: existingOrder.procurementCost != null ? String(existingOrder.procurementCost) : null,
          toState: parsedQuoteOnLink != null ? String(parsedQuoteOnLink) : null,
          metadata: {
            orderId: existingOrder.orderId,
            petId: updated.pet?.petId || petId,
            vendorId: updated.vendorId,
            procurementCost: parsedQuoteOnLink,
          },
        });
      }
      return NextResponse.json({
        success: true,
        data: sanitizeOrderForRole(updated, user.role),
      });
    }

    // Track transactional pet adjustments so overwritePetId and vendor swaps never leave orphaned states
    let petReleaseUpdate: { id: string; status: string } | null = null;
    let petAttachUpdate: { id: string; status: string } | null = null;

    // 2. Status Transition, Assignments & Admin Universal Overwrite
    const updateData: any = {};

    // Admin Overwrite: Core Customer, Attribution, Payment, Refund & Media Fields
    if (user.role === 'ADMIN') {
      if (body.customerName !== undefined) updateData.customerName = String(body.customerName).trim();
      if (body.customerContact !== undefined) updateData.customerContact = String(body.customerContact).trim();
      if (body.customerEmail !== undefined) {
        updateData.customerEmail = body.customerEmail ? String(body.customerEmail).trim().toLowerCase() : null;
      }
      if (body.deliveryAddress !== undefined) updateData.deliveryAddress = String(body.deliveryAddress).trim();
      if (body.categoryId !== undefined && body.categoryId) updateData.categoryId = body.categoryId;
      if (body.breedId !== undefined && body.breedId) updateData.breedId = body.breedId;
      if (body.productOrPackage !== undefined) updateData.productOrPackage = String(body.productOrPackage).trim();
      if (body.paymentStatus !== undefined) updateData.paymentStatus = body.paymentStatus;
      if (body.paymentMode !== undefined) updateData.paymentMode = body.paymentMode;
      if (body.totalAmount !== undefined) {
        if (body.totalAmount === '' || body.totalAmount === null) {
          updateData.totalAmount = null;
        } else {
          const parsedTotal = Number(body.totalAmount);
          if (!Number.isFinite(parsedTotal) || parsedTotal < 0) {
            return NextResponse.json({ error: 'Please enter a valid non-negative full order amount.' }, { status: 400 });
          }
          updateData.totalAmount = parsedTotal;
        }
      }
      if (body.advancePaid !== undefined) {
        if (body.advancePaid === '' || body.advancePaid === null) {
          updateData.advancePaid = null;
        } else {
          const parsedAdvance = Number(body.advancePaid);
          if (!Number.isFinite(parsedAdvance) || parsedAdvance < 0) {
            return NextResponse.json({ error: 'Please enter a valid non-negative advance amount.' }, { status: 400 });
          }
          updateData.advancePaid = parsedAdvance;
        }
      }
      const nextTotalAmount =
        updateData.totalAmount !== undefined ? updateData.totalAmount : existingOrder.totalAmount;
      const nextAdvancePaid =
        updateData.advancePaid !== undefined ? updateData.advancePaid : existingOrder.advancePaid;
      if (
        nextTotalAmount !== null &&
        nextTotalAmount !== undefined &&
        Number(nextTotalAmount) > 0 &&
        nextAdvancePaid !== null &&
        nextAdvancePaid !== undefined &&
        Number(nextAdvancePaid) > Number(nextTotalAmount)
      ) {
        return NextResponse.json(
          { error: 'Advance paid amount cannot exceed the full order amount.' },
          { status: 400 }
        );
      }
      if (body.orderSource !== undefined) updateData.orderSource = body.orderSource;
      if (body.adCampaign !== undefined) updateData.adCampaign = body.adCampaign ? String(body.adCampaign).trim() : null;
      if (body.createdByRole !== undefined) updateData.createdByRole = body.createdByRole ? String(body.createdByRole).trim() : null;
      if (body.createdByName !== undefined) updateData.createdByName = body.createdByName ? String(body.createdByName).trim() : null;
      if (body.preferredGender !== undefined) updateData.preferredGender = body.preferredGender || null;
      if (body.preferredColour !== undefined) updateData.preferredColour = body.preferredColour ? String(body.preferredColour).trim() : null;
      if (body.internalNotes !== undefined) updateData.internalNotes = body.internalNotes ? String(body.internalNotes).trim() : null;
      if (body.estimatedDeliveryTime !== undefined) {
        updateData.estimatedDeliveryTime = body.estimatedDeliveryTime ? String(body.estimatedDeliveryTime).trim() : null;
      }
      if (body.petPhotoAtPickup !== undefined) updateData.petPhotoAtPickup = body.petPhotoAtPickup || null;
      if (body.medicalCertUrl !== undefined) updateData.medicalCertUrl = body.medicalCertUrl || null;
      if (body.vendorDeclineReason !== undefined) updateData.vendorDeclineReason = body.vendorDeclineReason || null;
      if (typeof body.vendorAcceptedOverride === 'boolean' || body.vendorAcceptedOverride === null) {
        updateData.vendorAccepted = body.vendorAcceptedOverride;
      }

      // Admin Overwrite: Customer Refund Fields
      if (body.clearRefund) {
        updateData.refundAmount = null;
        updateData.refundRef = null;
        updateData.refundReason = null;
        updateData.refundProofUrl = null;
        updateData.refundedAt = null;
      } else {
        if (body.refundAmount !== undefined) {
          if (body.refundAmount === '' || body.refundAmount === null) {
            updateData.refundAmount = null;
          } else {
            const parsedRefund = Number(body.refundAmount);
            if (!Number.isFinite(parsedRefund) || parsedRefund < 0) {
              return NextResponse.json({ error: 'Please enter a valid non-negative refund amount.' }, { status: 400 });
            }
            updateData.refundAmount = parsedRefund;
          }
        }
        if (body.refundRef !== undefined) updateData.refundRef = body.refundRef ? String(body.refundRef).trim() : null;
        if (body.refundReason !== undefined) updateData.refundReason = body.refundReason ? String(body.refundReason).trim() : null;
        if (body.refundProofUrl !== undefined) updateData.refundProofUrl = body.refundProofUrl ? String(body.refundProofUrl).trim() : null;
        if (body.refundedAt !== undefined) {
          updateData.refundedAt = body.refundedAt ? new Date(body.refundedAt) : null;
        } else if (
          (body.paymentStatus === 'REFUNDED' || body.status === 'CANCELLED_REFUNDED') &&
          !existingOrder.refundedAt
        ) {
          updateData.refundedAt = new Date();
        }
      }

      // Admin Overwrite Pet Link (swap or unlink pet cleanly without double-booking non-AVAILABLE pets)
      if (body.overwritePetId !== undefined) {
        const nextPetTarget = body.overwritePetId ? String(body.overwritePetId).trim() : null;
        if (nextPetTarget) {
          const targetPet = await prisma.pet.findFirst({
            where: { OR: [{ id: nextPetTarget }, { petId: nextPetTarget }] },
          });
          if (!targetPet) {
            return NextResponse.json({ error: `Pet '${nextPetTarget}' not found` }, { status: 404 });
          }
          if (targetPet.id !== existingOrder.petId && targetPet.status !== 'AVAILABLE') {
            return NextResponse.json(
              { error: `Pet '${targetPet.petId}' cannot be linked because its status is '${targetPet.status}' (must be AVAILABLE).` },
              { status: 409 }
            );
          }
          if (existingOrder.petId && existingOrder.petId !== targetPet.id) {
            petReleaseUpdate = {
              id: existingOrder.petId,
              status: ['INSPECTION_FAILED', 'MEDICAL_FAILED'].includes(existingOrder.status) ? 'RETURNED' : 'AVAILABLE',
            };
          }
          petAttachUpdate = {
            id: targetPet.id,
            status: mapOrderStatusToPetStatus(status || existingOrder.status, 'ASSIGNED_TO_ORDER') || 'ASSIGNED_TO_ORDER',
          };
          updateData.petId = targetPet.id;
          if (vendorId === undefined && targetPet.vendorId) {
            updateData.vendorId = targetPet.vendorId;
          }
        } else {
          if (existingOrder.petId) {
            petReleaseUpdate = {
              id: existingOrder.petId,
              status: ['INSPECTION_FAILED', 'MEDICAL_FAILED'].includes(existingOrder.status) ? 'RETURNED' : 'AVAILABLE',
            };
          }
          updateData.petId = null;
        }
      }
    }

    // Vendor / Breeder assignment (Admin only - enforces certificate expiry guard)
    if (vendorId !== undefined) {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can assign a Breeder / Seller to an order' }, { status: 403 });
      }
      if (vendorId) {
        try {
          await assertBreederAssignable(vendorId);
        } catch (certErr: any) {
          return NextResponse.json(
            {
              error: certErr.message,
              code: 'CERT_EXPIRED',
            },
            { status: 400 }
          );
        }
      }
      updateData.vendorId = vendorId || null;
      if (vendorId !== existingOrder.vendorId) {
        if (body.vendorAcceptedOverride === undefined) {
          updateData.vendorAccepted = null;
          updateData.vendorDeclineReason = null;
        }
        // Release stale pet from previous vendor if vendor changes without explicit overwritePetId
        if (existingOrder.petId && body.overwritePetId === undefined) {
          petReleaseUpdate = {
            id: existingOrder.petId,
            status: ['INSPECTION_FAILED', 'MEDICAL_FAILED'].includes(existingOrder.status) || existingOrder.pet?.status === 'RETURNED'
              ? 'RETURNED'
              : 'AVAILABLE',
          };
          updateData.petId = null;
        }
      }
      if (!status && vendorId && (existingOrder.status === 'ORDER_RECEIVED' || existingOrder.status === 'VENDOR_REJECTED')) {
        updateData.status = 'VENDOR_ASSIGNED';
      }
    }

    // Quoted Vendor Procurement Price (Admin only)
    if (body.procurementCost !== undefined) {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can set quoted vendor price' }, { status: 403 });
      }
      if (body.procurementCost === '' || body.procurementCost === null) {
        updateData.procurementCost = null;
      } else {
        const parsedCost = Number(body.procurementCost);
        if (!Number.isFinite(parsedCost) || parsedCost < 0) {
          return NextResponse.json({ error: 'Please enter a valid non-negative procurement amount.' }, { status: 400 });
        }
        const existingQuote =
          existingOrder.procurementCost !== null && existingOrder.procurementCost !== undefined
            ? Number(existingOrder.procurementCost)
            : 0;
        if (
          body.vendorPayoutStatus === 'SETTLED' &&
          !body.allowQuoteOverwrite &&
          existingQuote > 0 &&
          Math.abs(parsedCost - existingQuote) > 0.01
        ) {
          return NextResponse.json(
            {
              error: `Cannot modify the agreed Breeder Quote (₹${existingQuote.toLocaleString('en-IN')}) while recording payout settlement. Use Edit Breeder Quote explicitly if the quote changed.`,
            },
            { status: 400 }
          );
        }
        updateData.procurementCost = parsedCost;
      }
      if (body.vendorPayoutStatus === undefined && (!existingOrder.vendorPayoutStatus || existingOrder.vendorPayoutStatus === 'UNASSIGNED')) {
        updateData.vendorPayoutStatus = 'PENDING_PICKUP';
      }
    }

    // Vendor Payout Settlement / Overwrite (Admin only)
    if (body.vendorPayoutStatus !== undefined) {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can settle or overwrite vendor payouts' }, { status: 403 });
      }
      const allowedPayoutStatuses = new Set([
        'UNASSIGNED',
        'PENDING_PICKUP',
        'HELD_IN_ESCROW',
        'ELIGIBLE_FOR_PAYOUT',
        'APPROVED_FOR_PAYOUT',
        'SETTLED',
        'REFUNDED',
      ]);
      if (!allowedPayoutStatuses.has(body.vendorPayoutStatus)) {
        return NextResponse.json({ error: `Invalid vendorPayoutStatus '${body.vendorPayoutStatus}'` }, { status: 400 });
      }
      updateData.vendorPayoutStatus = body.vendorPayoutStatus;
      if (body.vendorPayoutRef !== undefined) {
        updateData.vendorPayoutRef = body.vendorPayoutRef ? String(body.vendorPayoutRef).trim() : null;
      }
      if (body.vendorPayoutStatus === 'SETTLED') {
        updateData.vendorPayoutAt = body.vendorPayoutAt ? new Date(body.vendorPayoutAt) : (existingOrder.vendorPayoutAt || new Date());
      } else if (body.clearPayoutTimestamp) {
        updateData.vendorPayoutAt = null;
      }
      if (body.vendorPayoutNotes !== undefined) {
        updateData.vendorPayoutNotes = body.vendorPayoutNotes ? String(body.vendorPayoutNotes).trim() : null;
      }
      if (body.vendorPayoutProofUrl !== undefined) {
        updateData.vendorPayoutProofUrl = body.vendorPayoutProofUrl ? String(body.vendorPayoutProofUrl).trim() : null;
      }
    } else if (user.role === 'ADMIN') {
      if (body.vendorPayoutRef !== undefined) {
        updateData.vendorPayoutRef = body.vendorPayoutRef ? String(body.vendorPayoutRef).trim() : null;
      }
      if (body.vendorPayoutNotes !== undefined) {
        updateData.vendorPayoutNotes = body.vendorPayoutNotes ? String(body.vendorPayoutNotes).trim() : null;
      }
      if (body.vendorPayoutProofUrl !== undefined) {
        updateData.vendorPayoutProofUrl = body.vendorPayoutProofUrl ? String(body.vendorPayoutProofUrl).trim() : null;
      }
    }

    // Allow assigned Delivery Agent to update their own dispatch progress / estimatedDeliveryTime
    if (user.role === 'DELIVERY_AGENT' && body.estimatedDeliveryTime !== undefined) {
      if (existingOrder.agentId !== user.id) {
        return NextResponse.json({ error: 'Delivery agent unauthorized for this order' }, { status: 403 });
      }
      updateData.estimatedDeliveryTime = body.estimatedDeliveryTime ? String(body.estimatedDeliveryTime).trim() : null;
    }

    // Delivery Agent assignment (Admin only - enforces Breeder-Accept-First & Pet-Allocated rules)
    if (agentId !== undefined) {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can assign delivery agent' }, { status: 403 });
      }
      if (agentId) {
        const effectiveOrderForCheck = {
          ...existingOrder,
          ...(updateData.vendorId !== undefined ? { vendorId: updateData.vendorId } : {}),
          ...(updateData.petId !== undefined ? { petId: updateData.petId } : {}),
          ...(updateData.status !== undefined ? { status: updateData.status } : {}),
          ...(updateData.vendorAccepted !== undefined ? { vendorAccepted: updateData.vendorAccepted } : {}),
        };
        const gateErr = assertBreederAcceptedBeforeAgent(
          effectiveOrderForCheck,
          body.vendorAcceptedOverride === true
        );
        if (gateErr) {
          return NextResponse.json(
            { error: gateErr, code: 'BREEDER_NOT_ACCEPTED' },
            { status: 400 }
          );
        }
      }
      updateData.agentId = agentId || null;
      const effectivePetIdForDispatch = updateData.petId !== undefined ? updateData.petId : existingOrder.petId;
      if (!status && agentId && effectivePetIdForDispatch && ['PET_ASSIGNED', 'AGENT_ASSIGNED'].includes(existingOrder.status)) {
        updateData.status = 'PICKUP_ASSIGNED';
        petAttachUpdate = { id: effectivePetIdForDispatch, status: 'PICKUP_PENDING' };
      }
    }

    // Vet Clinic & Doctor Assignment (Admin only - auto-hydrates Clinic preset when clinicId is supplied)
    if (
      vetClinicName !== undefined ||
      vetDoctorName !== undefined ||
      clinicId !== undefined ||
      clinicAddress !== undefined ||
      clinicMapUrl !== undefined
    ) {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can assign vet clinic details' }, { status: 403 });
      }
      if (clinicId !== undefined) {
        updateData.clinicId = clinicId || null;
        if (clinicId) {
          const presetClinic = await prisma.clinic.findUnique({ where: { id: String(clinicId) } });
          if (presetClinic) {
            if (vetClinicName === undefined) updateData.vetClinicName = presetClinic.name;
            if (vetDoctorName === undefined) updateData.vetDoctorName = presetClinic.doctorName || null;
            if (clinicAddress === undefined) updateData.clinicAddress = presetClinic.address || null;
            if (clinicMapUrl === undefined) updateData.clinicMapUrl = presetClinic.mapUrl || null;
          }
        }
      }
      if (vetClinicName !== undefined) {
        updateData.vetClinicName = typeof vetClinicName === 'string' ? vetClinicName.trim() || null : vetClinicName;
      }
      if (vetDoctorName !== undefined) {
        updateData.vetDoctorName = typeof vetDoctorName === 'string' ? vetDoctorName.trim() || null : vetDoctorName;
      }
      if (clinicAddress !== undefined) {
        updateData.clinicAddress = typeof clinicAddress === 'string' ? clinicAddress.trim() || null : clinicAddress;
      }
      if (clinicMapUrl !== undefined) {
        updateData.clinicMapUrl = typeof clinicMapUrl === 'string' ? clinicMapUrl.trim() || null : clinicMapUrl;
      }
    }

    // Direct status change
    if (status && status !== existingOrder.status) {
      // Role permission check: Delivery Agent can advance operational pickup/delivery stages via assigned order
      if (user.role === 'DELIVERY_AGENT') {
        if (existingOrder.agentId !== user.id) {
          return NextResponse.json({ error: 'Delivery agent unauthorized for this order' }, { status: 403 });
        }
        if (!['PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'MEDICAL_CHECK', 'READY_FOR_DELIVERY'].includes(status)) {
          return NextResponse.json(
            { error: 'Please use dedicated inspection, medical, or OTP delivery endpoints to complete verification stages.' },
            { status: 403 }
          );
        }
      } else if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Unauthorized to change order status' }, { status: 403 });
      }

      validateOrderTransition(
        existingOrder.status as OrderStatus,
        status as OrderStatus,
        user.role === 'ADMIN'
      );
      updateData.status = status;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (petReleaseUpdate) {
        await tx.pet.update({
          where: { id: petReleaseUpdate.id },
          data: { status: petReleaseUpdate.status },
        });
      }
      if (petAttachUpdate) {
        await tx.pet.update({
          where: { id: petAttachUpdate.id },
          data: { status: petAttachUpdate.status },
        });
      }

      const nextOrder = await tx.order.update({
        where: { id: existingOrder.id },
        data: updateData,
        include: {
          category: true,
          breed: true,
          pet: true,
          vendor: true,
          agent: true,
          clinic: true,
          customer: { select: { id: true, email: true } },
          documents: true,
          inspections: true,
          medicalRecords: true,
          deliveryRecord: true,
        },
      });

      const effectivePetId = nextOrder.petId;
      if (effectivePetId && updateData.status) {
        const syncedPetStatus = mapOrderStatusToPetStatus(updateData.status, nextOrder.pet?.status);
        if (syncedPetStatus && nextOrder.pet?.status !== syncedPetStatus) {
          await tx.pet.update({
            where: { id: effectivePetId },
            data: { status: syncedPetStatus },
          });
          nextOrder.pet = { ...nextOrder.pet!, status: syncedPetStatus };
        }
      }

      return nextOrder;
    });

    // Resolve customer email for payment/refund/swap notifications
    const targetCustomerEmail =
      updated.customerEmail ||
      (updated.customerContact?.includes('@') ? updated.customerContact : null) ||
      (updated.customer?.email && !updated.customer.email.endsWith('@customer.furora.in')
        ? updated.customer.email
        : null);

    // Audit standalone Admin procurement quote updates
    if (
      user.role === 'ADMIN' &&
      body.procurementCost !== undefined &&
      updateData.procurementCost !== existingOrder.procurementCost
    ) {
      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'ORDER_PROCUREMENT_PRICE_QUOTED',
        fromState: existingOrder.procurementCost != null ? String(existingOrder.procurementCost) : null,
        toState: updateData.procurementCost != null ? String(updateData.procurementCost) : null,
        metadata: {
          orderId: existingOrder.orderId,
          petId: updated.pet?.petId || null,
          vendorId: updated.vendorId,
          procurementCost: updateData.procurementCost,
        },
      });
    }

    // 1. Vendor change notifications: recall old vendor (if changed) & email new vendor + admin
    if (vendorId !== undefined && updated.vendorId !== existingOrder.vendorId) {
      if (existingOrder.vendorId) {
        await notifyOrderReverted({
          orderId: existingOrder.orderId,
          breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
          revertTargetLabel: updated.vendorId ? 'Reassigned to Another Breeder / Seller' : 'Unassigned by Admin',
          previousVendorId: existingOrder.vendorId,
          notifyVendor: true,
          notifyAgent: false,
        }).catch(() => {});
      }
      if (updated.vendorId) {
        await notifyOrderAssignedDual({
          vendorId: updated.vendorId,
          orderId: existingOrder.orderId,
          breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
          procurementCost: updateData.procurementCost ?? existingOrder.procurementCost,
          preferredGender: updated.preferredGender,
          preferredColour: updated.preferredColour,
        }).catch(() => {});
      }
    }

    // 2. Delivery Agent assignment / change notifications (Agent Dispatch + Old Agent Recall + Breeder/Admin)
    if (agentId !== undefined && updated.agentId !== existingOrder.agentId) {
      await notifyAgentDispatchChange({
        orderId: existingOrder.orderId,
        breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
        petIdLabel: updated.pet?.petId || null,
        newAgentId: updated.agentId,
        previousAgentId: existingOrder.agentId,
        vendorName: updated.vendor?.name || null,
        vendorAddress: updated.vendor?.address || null,
        vendorMapUrl: updated.vendor?.mapUrl || null,
        clinicName: updated.vetClinicName || null,
        clinicAddress: updated.clinicAddress || null,
        clinicMapUrl: updated.clinicMapUrl || null,
      }).catch(() => {});

      if (updated.agentId && updated.vendorId) {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle: 'Pickup Delivery Agent Dispatched',
          stageBadge: 'PICKUP DISPATCHED',
          accentColor: 'blue',
          breedName: updated.breed?.name || existingOrder.breed?.name || 'Companion Animal',
          vendorId: updated.vendorId,
          petIdLabel: updated.pet?.petId || null,
          procurementCost: updated.procurementCost,
          agentName: updated.agent?.name || null,
          agentPhone: updated.agent?.phone || null,
          clinicName: updated.vetClinicName || null,
          notes: 'A Furora operations pickup agent has been scheduled to pick up the pet from the breeder facility.',
        }).catch(() => {});
      }
    }

    // Notify BOTH Admin & Breeder on status milestones up to Medical Clinic (strictly stops before customer handover)
    const nextStatus = updated.status;
    if (status && status !== existingOrder.status && updated.vendorId) {
      if (nextStatus === 'PICKUP_INSPECTION') {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle: 'Operations Agent Arrived at Breeder Area for Pickup',
          stageBadge: 'ARRIVED AT BREEDER',
          accentColor: 'amber',
          breedName: existingOrder.breed?.name || 'Companion Animal',
          vendorId: updated.vendorId,
          petIdLabel: updated.pet?.petId || null,
          agentName: updated.agent?.name || null,
          agentPhone: updated.agent?.phone || null,
          notes: 'Agent has reached the breeder kennel location and started physical pickup verification.',
        });
      } else if (nextStatus === 'PICKUP_ACCEPTED' || nextStatus === 'MEDICAL_CHECK') {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle: 'Pet Picked Up & Checked In at Medical Clinic Area',
          stageBadge: 'AT MEDICAL CLINIC',
          accentColor: 'indigo',
          breedName: existingOrder.breed?.name || 'Companion Animal',
          vendorId: updated.vendorId,
          petIdLabel: updated.pet?.petId || null,
          agentName: updated.agent?.name || null,
          clinicName: updated.vetClinicName || 'Partner Veterinary Clinic',
          doctorName: updated.vetDoctorName || null,
          notes: 'Pet has been transferred to the veterinary clinic area for clinical clearance.',
        });
      } else if (nextStatus === 'MEDICAL_APPROVED' || nextStatus === 'MEDICAL_FAILED') {
        await notifyAdminAndBreederStage({
          orderId: existingOrder.orderId,
          stageTitle:
            nextStatus === 'MEDICAL_APPROVED'
              ? 'Medical Clinic Check PASSED — Breeder Fulfillment Complete'
              : 'Medical Clinic Check FAILED — Action Required',
          stageBadge: nextStatus === 'MEDICAL_APPROVED' ? 'CLINIC PASS' : 'CLINIC FAIL',
          accentColor: nextStatus === 'MEDICAL_APPROVED' ? 'emerald' : 'rose',
          breedName: existingOrder.breed?.name || 'Companion Animal',
          vendorId: updated.vendorId,
          petIdLabel: updated.pet?.petId || null,
          clinicName: updated.vetClinicName || 'Partner Veterinary Clinic',
          doctorName: updated.vetDoctorName || null,
        });
      }
    }

    // Notify vendor via email when payout is newly settled (or resend requested)
    const targetPayoutVendorId = updated.vendorId || existingOrder.vendorId;
    if (
      body.vendorPayoutStatus === 'SETTLED' &&
      (existingOrder.vendorPayoutStatus !== 'SETTLED' || body.resendPayoutEmail) &&
      targetPayoutVendorId
    ) {
      const vendorUser = await prisma.user.findUnique({
        where: { id: targetPayoutVendorId },
        select: { id: true, name: true, email: true, bankName: true, bankAccountNumber: true },
      });
      if (vendorUser?.email) {
        const maskedAccount = vendorUser.bankAccountNumber
          ? `••••${vendorUser.bankAccountNumber.slice(-4)}`
          : null;
        try {
          await sendVendorPayoutSettledEmail({
            vendorEmail: vendorUser.email,
            vendorName: vendorUser.name,
            orderId: existingOrder.orderId,
            petId: updated.pet?.petId || null,
            breedName: existingOrder.breed?.name || 'Companion Animal',
            payoutAmount: updateData.procurementCost ?? existingOrder.procurementCost ?? 0,
            paymentRef: updateData.vendorPayoutRef || existingOrder.vendorPayoutRef || 'Verified',
            settledAt: updateData.vendorPayoutAt || new Date(),
            bankAccountMasked: maskedAccount,
            bankName: vendorUser.bankName,
            payoutProofUrl: updateData.vendorPayoutProofUrl ?? existingOrder.vendorPayoutProofUrl ?? null,
          });
        } catch (mailErr) {
          console.warn('Vendor payout settlement email notification failed:', mailErr);
        }
      }

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'VENDOR_PAYOUT_SETTLED',
        fromState: existingOrder.vendorPayoutStatus,
        toState: 'SETTLED',
        metadata: {
          amount: updateData.procurementCost ?? existingOrder.procurementCost,
          ref: updateData.vendorPayoutRef,
          notes: updateData.vendorPayoutNotes,
          proofUrl: updateData.vendorPayoutProofUrl ?? existingOrder.vendorPayoutProofUrl ?? null,
          vendorId: existingOrder.vendorId,
        },
      });
    }

    // Customer + Breeder/Agent notifications for Admin overwrites (Pet swap, Payment change, Refund)
    const refundTriggered =
      user.role === 'ADMIN' &&
      (updateData.paymentStatus === 'REFUNDED' || updateData.status === 'CANCELLED_REFUNDED') &&
      (existingOrder.paymentStatus !== 'REFUNDED' || existingOrder.status !== 'CANCELLED_REFUNDED' || body.sendRefundEmail);

    if (refundTriggered && (existingOrder.vendorId || updated.vendorId || existingOrder.agentId || updated.agentId)) {
      await notifyOrderReverted({
        orderId: updated.orderId,
        breedName: updated.breed?.name || 'Companion Animal',
        revertTargetLabel: 'Order Cancelled & Customer Refunded',
        reason: updated.refundReason || 'Cancelled and refunded by Furora HQ Admin.',
        previousVendorId: updated.vendorId || existingOrder.vendorId,
        previousAgentId: updated.agentId || existingOrder.agentId,
        notifyVendor: Boolean(updated.vendorId || existingOrder.vendorId),
        notifyAgent: Boolean(updated.agentId || existingOrder.agentId),
      }).catch(() => {});
    }

    if (user.role === 'ADMIN' && targetCustomerEmail) {
      if (body.overwritePetId !== undefined && updated.petId && updated.petId !== existingOrder.petId) {
        await sendCustomerPetReassignedEmail({
          customerEmail: targetCustomerEmail,
          customerName: updated.customerName,
          orderId: updated.orderId,
          breedName: updated.breed?.name || 'Companion Animal',
          petIdLabel: updated.pet?.petId || null,
        }).catch(() => {});
      }

      if (refundTriggered) {
        await sendCustomerOrderRefundEmail({
          customerEmail: targetCustomerEmail,
          customerName: updated.customerName,
          orderId: updated.orderId,
          breedName: updated.breed?.name || 'Companion Animal',
          refundAmount: updated.refundAmount ?? updated.advancePaid ?? 0,
          refundRef: updated.refundRef,
          refundReason: updated.refundReason,
        }).catch(() => {});
      } else if (
        (updateData.paymentStatus !== undefined && updateData.paymentStatus !== existingOrder.paymentStatus) ||
        (updateData.totalAmount !== undefined && updateData.totalAmount !== existingOrder.totalAmount) ||
        (updateData.advancePaid !== undefined && updateData.advancePaid !== existingOrder.advancePaid) ||
        body.notifyCustomerPayment
      ) {
        await sendCustomerPaymentUpdateEmail({
          customerEmail: targetCustomerEmail,
          customerName: updated.customerName,
          orderId: updated.orderId,
          breedName: updated.breed?.name || 'Companion Animal',
          paymentStatus: updated.paymentStatus,
          paymentMode: updated.paymentMode,
          advancePaid: updated.advancePaid,
        }).catch(() => {});
      }
    }

    // Send Admin Audit Summary Email whenever an Admin performs an Overwrite / Payout change
    if (user.role === 'ADMIN') {
      const changesSummary: string[] = [];
      if (updateData.status && updateData.status !== existingOrder.status) {
        changesSummary.push(`Order status updated: ${existingOrder.status} -> ${updateData.status}`);
      }
      if (updateData.paymentStatus && updateData.paymentStatus !== existingOrder.paymentStatus) {
        changesSummary.push(`Customer payment status updated: ${existingOrder.paymentStatus} -> ${updateData.paymentStatus}`);
      }
      if (updateData.totalAmount !== undefined && updateData.totalAmount !== existingOrder.totalAmount) {
        changesSummary.push(`Customer full order amount set to ₹${Number(updateData.totalAmount || 0).toLocaleString('en-IN')}`);
      }
      if (updateData.advancePaid !== undefined && updateData.advancePaid !== existingOrder.advancePaid) {
        changesSummary.push(`Customer paid/advance amount set to ₹${Number(updateData.advancePaid || 0).toLocaleString('en-IN')}`);
      }
      if (updateData.refundAmount !== undefined && updateData.refundAmount !== existingOrder.refundAmount) {
        changesSummary.push(`Customer refund recorded: ₹${Number(updateData.refundAmount || 0).toLocaleString('en-IN')}${updateData.refundRef ? ` (Ref: ${updateData.refundRef})` : ''}`);
      }
      if (updateData.procurementCost !== undefined && updateData.procurementCost !== existingOrder.procurementCost) {
        changesSummary.push(`Breeder agreed payout updated to ₹${Number(updateData.procurementCost || 0).toLocaleString('en-IN')}`);
      }
      if (updateData.vendorPayoutStatus && updateData.vendorPayoutStatus !== existingOrder.vendorPayoutStatus) {
        changesSummary.push(`Breeder payout status updated: ${existingOrder.vendorPayoutStatus || 'UNASSIGNED'} -> ${updateData.vendorPayoutStatus}`);
      }
      if (body.overwritePetId !== undefined && updated.petId !== existingOrder.petId) {
        changesSummary.push(`Allocated Pet updated to ${updated.pet?.petId || 'Unlinked'}`);
      }
      if (changesSummary.length > 0) {
        await notifyAdminOrderOverwrite({
          orderId: updated.orderId,
          actorName: user.name || 'Admin HQ',
          changesSummary,
        }).catch(() => {});
      }
    }

    // Log audit trail
    await logAudit({
      orderId: existingOrder.id,
      userId: user.id,
      action: user.role === 'ADMIN' && Object.keys(updateData).length > 1 ? 'ORDER_ADMIN_OVERWRITTEN' : 'ORDER_UPDATED',
      fromState: existingOrder.status,
      toState: updated.status,
      metadata: {
        vendorId: updateData.vendorId,
        agentId: updateData.agentId,
        paymentStatus: updateData.paymentStatus,
        vendorPayoutStatus: updateData.vendorPayoutStatus,
        vetClinicName: updateData.vetClinicName,
        vetDoctorName: updateData.vetDoctorName,
      },
    });

    return NextResponse.json({
      success: true,
      data: sanitizeOrderForRole(updated, user.role, {
        includeQrToken: user.role === 'ADMIN' || user.role === 'CUSTOMER' || user.role === 'SALES' || user.role === 'DELIVERY_AGENT',
      }),
    });
  } catch (error: any) {
    if (error.name === 'OrderPetLinkImmutableError' || error.name === 'InvalidStateTransitionError') {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return rbacErrorResponse(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await assertRole(req, ['ADMIN']);
    const idOrCode = params.id;

    const existing = await prisma.order.findFirst({
      where: {
        OR: [{ id: idOrCode }, { orderId: idOrCode }],
      },
      include: {
        pet: { select: { id: true, petId: true, status: true } },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Order not found' },
        { status: 404 }
      );
    }

    const releasedPetStatus =
      ['INSPECTION_FAILED', 'MEDICAL_FAILED'].includes(existing.status) ||
      existing.pet?.status === 'RETURNED'
        ? 'RETURNED'
        : 'AVAILABLE';

    await prisma.$transaction(async (tx) => {
      await tx.certificate.deleteMany({ where: { orderId: existing.id } });
      await tx.deliveryRecord.deleteMany({ where: { orderId: existing.id } });
      await tx.medicalRecord.deleteMany({ where: { orderId: existing.id } });
      await tx.inspectionRecord.deleteMany({ where: { orderId: existing.id } });
      await tx.document.deleteMany({ where: { orderId: existing.id } });
      await tx.auditLog.updateMany({
        where: { orderId: existing.id },
        data: { orderId: null },
      });

      await tx.order.delete({ where: { id: existing.id } });

      if (existing.petId) {
        await tx.pet.update({
          where: { id: existing.petId },
          data: { status: releasedPetStatus },
        });
      }

      await tx.auditLog.create({
        data: {
          action: 'ORDER_DELETED',
          userId: user.id,
          fromState: existing.status,
          toState: 'DELETED',
          metadata: JSON.stringify({
            deletedOrderDbId: existing.id,
            deletedOrderId: existing.orderId,
            customerName: existing.customerName,
            previousStatus: existing.status,
            releasedPetId: existing.pet?.petId || null,
            releasedPetStatus: existing.petId ? releasedPetStatus : null,
          }),
        },
      });
    });

    return NextResponse.json({
      success: true,
      message: existing.pet?.petId
        ? `Order ${existing.orderId} deleted permanently. Pet ${existing.pet.petId} returned to ${releasedPetStatus}.`
        : `Order ${existing.orderId} deleted permanently.`,
    });
  } catch (error: any) {
    return rbacErrorResponse(error);
  }
}
