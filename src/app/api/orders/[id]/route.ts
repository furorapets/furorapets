import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { getCurrentUser } from '@/lib/auth';
import { linkPetToOrder } from '@/lib/order-service';
import { validateOrderTransition, validatePetTransition } from '@/lib/state-machine';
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
  if (pendingVendorAccepted === true || order.vendorAccepted === true) {
    return null;
  }
  // Direct Furora HQ in-stock allocation without an external breeder waiting to accept
  if (!order.vendorId && order.petId && order.status === 'PET_ASSIGNED') {
    return null;
  }
  if (['ORDER_RECEIVED', 'VENDOR_ASSIGNED', 'VENDOR_REJECTED', 'CANCELLED_REFUNDED'].includes(order.status)) {
    return order.vendorId
      ? 'A Delivery Agent can only be assigned after the assigned Breeder / Seller has accepted the order.'
      : 'Please assign a Breeder (and wait for acceptance) or allocate an in-stock Furora pet before assigning a Delivery Agent.';
  }
  if (['VENDOR_ACCEPTED', 'PET_ASSIGNED', 'AGENT_ASSIGNED', 'PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'PICKUP_ACCEPTED', 'MEDICAL_CHECK', 'MEDICAL_APPROVED', 'READY_FOR_DELIVERY'].includes(order.status)) {
    return null;
  }
  return `Cannot dispatch a Delivery Agent while order is in status ${order.status}. Please resolve or reassign the order first.`;
}

function mapOrderStatusToPetStatus(orderStatus: string, fallbackPetStatus?: string): string | null {
  switch (orderStatus) {
    case 'ORDER_RECEIVED':
      return 'AVAILABLE';
    case 'VENDOR_ASSIGNED':
    case 'VENDOR_ACCEPTED':
    case 'PET_ASSIGNED':
      return 'ASSIGNED_TO_ORDER';
    case 'PICKUP_ASSIGNED':
    case 'PICKUP_INSPECTION':
      return 'PICKUP_PENDING';
    case 'PICKUP_ACCEPTED':
    case 'MEDICAL_CHECK':
      return 'MEDICAL_PENDING';
    case 'MEDICAL_APPROVED':
    case 'READY_FOR_DELIVERY':
      return 'MEDICAL_APPROVED';
    case 'DELIVERY_COMPLETED':
      return 'DELIVERED';
    case 'INSPECTION_FAILED':
    case 'MEDICAL_FAILED':
      return 'RETURNED';
    case 'CANCELLED_REFUNDED':
      return fallbackPetStatus === 'RETURNED' ? 'RETURNED' : 'AVAILABLE';
    default:
      return null;
  }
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
        inspections: { orderBy: { timestamp: 'desc' } },
        medicalRecords: { orderBy: { timestamp: 'desc' } },
        documents: { orderBy: { uploadedAt: 'desc' } },
        deliveryRecord: true,
        certificate: true,
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const { deliveryOtpHash: _otpHash, ...safeOrder } = order as any;
    const hasActiveDeliveryOtp = Boolean(
      _otpHash &&
        order.deliveryOtpExpiresAt &&
        new Date(order.deliveryOtpExpiresAt).getTime() > Date.now()
    );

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
    if (user.role === 'SALES') {
      return NextResponse.json({ error: 'Sales team cannot view order processing' }, { status: 403 });
    }

    if (user.role === 'VENDOR') {
      const isMedicalDone = [
        'MEDICAL_APPROVED',
        'READY_FOR_DELIVERY',
        'DELIVERY_COMPLETED',
      ].includes(order.status);
      const isAtMedical = ['PICKUP_ACCEPTED', 'MEDICAL_CHECK'].includes(order.status);

      const {
        customerEmail: _ce,
        customerId: _cid,
        internalNotes: _in,
        advancePaid: _ap,
        paymentStatus: _ps,
        paymentMode: _pm,
        adCampaign: _ac,
        orderSource: _os,
        refundAmount: _ra,
        refundRef: _rr,
        refundReason: _rs,
        refundProofUrl: _rpu,
        refundedAt: _rat,
        certificate: _cert,
        deliveryRecord: _dr,
        ...restOrder
      } = order as any;

      const sanitizedDocs = Array.isArray(order.documents)
        ? order.documents.filter(
            (d: any) =>
              !['DELIVERY_HANDOVER_PHOTO', 'DELIVERY_SIGNED_REPORT', 'DELIVERY_REPORT', 'CUSTOMER_REFUND_PROOF'].includes(d.type) &&
              d.visibility !== 'ADMIN_ONLY'
          )
        : [];

      const sanitizedOrder = {
        ...restOrder,
        pet: order.pet
          ? {
              ...order.pet,
              status: ['READY_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED'].includes(order.pet.status)
                ? 'MEDICAL_APPROVED'
                : order.pet.status,
            }
          : null,
        customerName: 'Furora Client (Protected)',
        customerContact: 'Furora Escrow Protected',
        deliveryAddress: 'Furora Partner Logistics Hub',
        certificate: null,
        deliveryRecord: null,
        deliveryDriverLat: null,
        deliveryDriverLng: null,
        estimatedDeliveryTime: null,
        documents: sanitizedDocs,
        status: isMedicalDone ? 'MEDICAL_APPROVED' : isAtMedical ? 'MEDICAL_CHECK' : order.status,
        vendorLifecycleStatus: isMedicalDone ? 'MEDICAL_APPROVED' : isAtMedical ? 'MEDICAL_CHECK' : order.status,
      };
      return NextResponse.json({ success: true, data: sanitizedOrder });
    }

    if (user.role === 'DELIVERY_AGENT') {
      const {
        procurementCost: _pc,
        vendorPayoutStatus: _vps,
        vendorPayoutRef: _vpr,
        vendorPayoutAt: _vpa,
        vendorPayoutNotes: _vpn,
        refundAmount: _ra,
        refundRef: _rr,
        refundReason: _rs,
        refundProofUrl: _rpu,
        refundedAt: _rat,
        internalNotes: _in,
        vendor: _v,
        ...rest
      } = safeOrder;
      return NextResponse.json({
        success: true,
        data: {
          ...rest,
          hasActiveDeliveryOtp,
          vendor: _v
            ? {
                id: _v.id,
                name: _v.name,
                phone: _v.phone,
                address: _v.address,
                mapUrl: _v.mapUrl,
                secondaryAddress: _v.secondaryAddress,
                secondaryMapUrl: _v.secondaryMapUrl,
              }
            : null,
          documents: Array.isArray(order.documents)
            ? order.documents.filter((d: any) => d.visibility !== 'ADMIN_ONLY')
            : [],
        },
      });
    }

    if (user.role === 'CUSTOMER') {
      const {
        vendor: _v,
        vendorId: _vid,
        procurementCost: _pc,
        vendorPayoutStatus: _vps,
        vendorPayoutRef: _vpr,
        vendorPayoutAt: _vpa,
        vendorPayoutNotes: _vpn,
        internalNotes: _in,
        ...rest
      } = safeOrder;
      return NextResponse.json({
        success: true,
        data: {
          ...rest,
          documents: Array.isArray(order.documents)
            ? order.documents.filter((d: any) => d.visibility === 'CUSTOMER_VISIBLE')
            : [],
        },
      });
    }

    return NextResponse.json({ success: true, data: { ...safeOrder, hasActiveDeliveryOtp } });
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
        notifyAdminOrderOverwrite({
          orderId: existingOrder.orderId,
          actorName: `${user.name || 'Sales Executive'} (${user.role})`,
          changesSummary: [
            refundRequested ? 'Customer declined replacement & requested REFUND' : `Sales coordination log (${tag || 'Note'})`,
            cleanNote,
          ],
        }).catch(() => {});
      }

      const {
        procurementCost: _pc,
        vendorPayoutStatus: _vps,
        vendorPayoutRef: _vpr,
        vendorPayoutAt: _vpa,
        vendorPayoutNotes: _vpn,
        ...salesSafeUpdated
      } = updatedNoteOrder as any;

      return NextResponse.json({
        success: true,
        data: user.role === 'SALES' ? salesSafeUpdated : updatedNoteOrder,
        message: 'Coordination note recorded onto booking timeline.',
      });
    }

    // 0. Manual Vendor Acceptance / Decline Actions
    if (action === 'VENDOR_ACCEPT' || vendorAccepted === true) {
      if (user.role === 'VENDOR' && existingOrder.vendorId !== user.id) {
        return NextResponse.json({ error: 'Unauthorized to accept order assigned to another breeder' }, { status: 403 });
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
      const updated = await prisma.order.update({
        where: { id: existingOrder.id },
        data: {
          vendorAccepted: true,
          vendorDeclineReason: null,
          status: 'VENDOR_ACCEPTED',
        },
        include: { pet: true, vendor: true, agent: true, breed: true },
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'VENDOR_ORDER_ACCEPTED',
        fromState: existingOrder.status,
        toState: 'VENDOR_ACCEPTED',
        metadata: { vendorId: user.id },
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

      return NextResponse.json({ success: true, data: updated, message: 'Order successfully accepted by breeder' });
    }

    if (action === 'VENDOR_DECLINE' || vendorAccepted === false) {
      if (user.role === 'VENDOR' && existingOrder.vendorId !== user.id) {
        return NextResponse.json({ error: 'Unauthorized to decline order assigned to another breeder' }, { status: 403 });
      }
      const declineMsg = vendorDeclineReason || body.reason || 'Breeder / Seller unable to fulfill requested pet order';
      const decliningVendorId = existingOrder.vendorId || user.id;
      const updated = await prisma.order.update({
        where: { id: existingOrder.id },
        data: {
          vendorAccepted: false,
          vendorDeclineReason: declineMsg,
          vendorId: null,
          status: 'ORDER_RECEIVED',
        },
        include: { pet: true, vendor: true, agent: true, breed: true },
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'VENDOR_ORDER_DECLINED',
        fromState: existingOrder.status,
        toState: 'ORDER_RECEIVED',
        metadata: { vendorId: user.id, reason: declineMsg },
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

      return NextResponse.json({ success: true, data: updated, message: 'Order declined by breeder and reset to pool' });
    }

    // 0.05 Delivery Agent Acceptance & Kennel Arrival Actions
    if (action === 'AGENT_ACCEPT') {
      if (!['DELIVERY_AGENT', 'ADMIN'].includes(user.role)) {
        return NextResponse.json({ error: 'Only Delivery Agent or Admin can accept pickup dispatch' }, { status: 403 });
      }
      if (user.role === 'DELIVERY_AGENT' && existingOrder.agentId !== user.id) {
        return NextResponse.json({ error: 'This order is not currently assigned to your delivery account' }, { status: 403 });
      }
      if (['CANCELLED_REFUNDED', 'DELIVERY_COMPLETED'].includes(existingOrder.status)) {
        return NextResponse.json({ error: `Cannot accept order in status ${existingOrder.status}` }, { status: 400 });
      }
      if (['ORDER_RECEIVED', 'VENDOR_ASSIGNED', 'VENDOR_REJECTED'].includes(existingOrder.status) && !existingOrder.vendorAccepted) {
        return NextResponse.json(
          { error: 'Breeder must accept this order before pickup dispatch can start.' },
          { status: 400 }
        );
      }

      const nextAgentStatus = ['VENDOR_ACCEPTED', 'PET_ASSIGNED', 'AGENT_ASSIGNED', 'PICKUP_ASSIGNED'].includes(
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
        notifyAdminAndBreederStage({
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
        data: updated,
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
      if (!['VENDOR_ACCEPTED', 'PET_ASSIGNED', 'AGENT_ASSIGNED', 'PICKUP_ASSIGNED', 'PICKUP_INSPECTION'].includes(existingOrder.status)) {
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
        notifyAdminAndBreederStage({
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
        data: updated,
        message: 'Arrival confirmed! Stage 2 Inspection & Document Collection is now open.',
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

      // Clear any stale delivery / certificate child records if reverting back before completion
      await prisma.deliveryRecord.deleteMany({ where: { orderId: existingOrder.id } }).catch(() => {});
      await prisma.certificate.deleteMany({ where: { orderId: existingOrder.id } }).catch(() => {});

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
      };

      if (revertTarget === 'ORDER_RECEIVED') {
        if (prevPetId) {
          await prisma.pet.update({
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
          status: 'ORDER_RECEIVED',
        });
      } else if (revertTarget === 'VENDOR_ASSIGNED') {
        if (prevPetId) {
          await prisma.pet.update({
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
          status: 'VENDOR_ASSIGNED',
        });
      } else {
        // PET_ASSIGNED: retain breeder + allocated pet, revoke pickup/delivery/clinic stages
        if (prevPetId) {
          await prisma.pet.update({
            where: { id: prevPetId },
            data: { status: 'ASSIGNED_TO_ORDER' },
          });
        }
        Object.assign(revertUpdate, {
          vendorAccepted: true,
          vendorPayoutStatus: existingOrder.vendorId ? 'PENDING_PICKUP' : 'UNASSIGNED',
          vendorPayoutRef: null,
          vendorPayoutAt: null,
          status: 'PET_ASSIGNED',
        });
      }

      const updated = await prisma.order.update({
        where: { id: existingOrder.id },
        data: revertUpdate,
        include: { pet: true, vendor: true, agent: true, breed: true },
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
        data: updated,
        message: `Order reverted cleanly to ${revertTarget.replace(/_/g, ' ')} across all linked portals.`,
      });
    }

    // 1. Pet Linking request (delegates to permanent linking service)
    if (petId) {
      const updated = await linkPetToOrder(
        existingOrder.id,
        petId,
        user.id,
        Boolean(isMedicalReassignment)
      );
      return NextResponse.json({ success: true, data: updated });
    }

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
      if (body.advancePaid !== undefined) {
        updateData.advancePaid = body.advancePaid === '' || body.advancePaid === null ? null : Number(body.advancePaid);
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
          updateData.refundAmount = body.refundAmount === '' || body.refundAmount === null ? null : Number(body.refundAmount);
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

      // Admin Overwrite Pet Link (swap or unlink pet cleanly without immutable block)
      if (body.overwritePetId !== undefined) {
        const nextPetTarget = body.overwritePetId ? String(body.overwritePetId).trim() : null;
        if (existingOrder.petId && existingOrder.petId !== nextPetTarget) {
          await prisma.pet.update({
            where: { id: existingOrder.petId },
            data: { status: 'AVAILABLE' },
          });
        }
        if (nextPetTarget) {
          const targetPet = await prisma.pet.findFirst({
            where: { OR: [{ id: nextPetTarget }, { petId: nextPetTarget }] },
          });
          if (!targetPet) {
            return NextResponse.json({ error: `Pet '${nextPetTarget}' not found` }, { status: 404 });
          }
          await prisma.pet.update({
            where: { id: targetPet.id },
            data: { status: 'ASSIGNED_TO_ORDER' },
          });
          updateData.petId = targetPet.id;
        } else {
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
      if (vendorId !== existingOrder.vendorId && body.vendorAcceptedOverride === undefined) {
        updateData.vendorAccepted = null;
        updateData.vendorDeclineReason = null;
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
    } else if (user.role === 'ADMIN') {
      if (body.vendorPayoutRef !== undefined) {
        updateData.vendorPayoutRef = body.vendorPayoutRef ? String(body.vendorPayoutRef).trim() : null;
      }
      if (body.vendorPayoutNotes !== undefined) {
        updateData.vendorPayoutNotes = body.vendorPayoutNotes ? String(body.vendorPayoutNotes).trim() : null;
      }
    }

    // Allow assigned Delivery Agent to update their own dispatch progress / estimatedDeliveryTime
    if (user.role === 'DELIVERY_AGENT' && body.estimatedDeliveryTime !== undefined) {
      if (existingOrder.agentId !== user.id) {
        return NextResponse.json({ error: 'Delivery agent unauthorized for this order' }, { status: 403 });
      }
      updateData.estimatedDeliveryTime = body.estimatedDeliveryTime ? String(body.estimatedDeliveryTime).trim() : null;
    }

    // Delivery Agent assignment (Admin only - enforces Breeder-Accept-First rule)
    if (agentId !== undefined) {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can assign delivery agent' }, { status: 403 });
      }
      if (agentId) {
        const effectiveOrderForCheck = {
          ...existingOrder,
          ...(updateData.vendorId !== undefined ? { vendorId: updateData.vendorId } : {}),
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
      if (!status && agentId && ['PET_ASSIGNED', 'VENDOR_ACCEPTED', 'AGENT_ASSIGNED'].includes(existingOrder.status)) {
        updateData.status = 'PICKUP_ASSIGNED';
        if (existingOrder.petId) {
          await prisma.pet.update({
            where: { id: existingOrder.petId },
            data: { status: 'PICKUP_PENDING' },
          });
        }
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
      // Role permission check: Delivery Agent can transition status on their assigned order
      if (user.role === 'DELIVERY_AGENT') {
        if (existingOrder.agentId !== user.id) {
          return NextResponse.json({ error: 'Delivery agent unauthorized for this order' }, { status: 403 });
        }
      } else if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Unauthorized to change order status' }, { status: 403 });
      }

      // Validate transition
      validateOrderTransition(
        existingOrder.status as OrderStatus,
        status as OrderStatus,
        user.role === 'ADMIN'
      );
      updateData.status = status;
    }

    const updated = await prisma.order.update({
      where: { id: existingOrder.id },
      data: updateData,
      include: {
        category: true,
        breed: true,
        pet: true,
        vendor: true,
        agent: true,
        customer: { select: { id: true, email: true } },
        documents: true,
        inspections: true,
        medicalRecords: true,
        deliveryRecord: true,
      },
    });

    // Sync Pet.status automatically when Admin overwrites status on an order with a linked pet
    const effectivePetId = updated.petId;
    if (user.role === 'ADMIN' && effectivePetId && updateData.status) {
      const syncedPetStatus = mapOrderStatusToPetStatus(updateData.status, updated.pet?.status);
      if (syncedPetStatus && updated.pet?.status !== syncedPetStatus) {
        await prisma.pet
          .update({
            where: { id: effectivePetId },
            data: { status: syncedPetStatus },
          })
          .catch(() => {});
      }
    }

    // Resolve customer email for payment/refund/swap notifications
    const targetCustomerEmail =
      updated.customerEmail ||
      (updated.customerContact?.includes('@') ? updated.customerContact : null) ||
      (updated.customer?.email && !updated.customer.email.endsWith('@customer.furora.in')
        ? updated.customer.email
        : null);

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
          vendorId: existingOrder.vendorId,
        },
      });
    }

    // Customer notifications for Admin overwrites (Pet swap, Payment change, Refund)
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

      const refundTriggered =
        (updateData.paymentStatus === 'REFUNDED' || updateData.status === 'CANCELLED_REFUNDED') &&
        (existingOrder.paymentStatus !== 'REFUNDED' || existingOrder.status !== 'CANCELLED_REFUNDED' || body.sendRefundEmail);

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

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    if (error.name === 'OrderPetLinkImmutableError' || error.name === 'InvalidStateTransitionError') {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return rbacErrorResponse(error);
  }
}
