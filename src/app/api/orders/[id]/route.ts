import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { getCurrentUser } from '@/lib/auth';
import { linkPetToOrder } from '@/lib/order-service';
import { validateOrderTransition, validatePetTransition } from '@/lib/state-machine';
import { logAudit } from '@/lib/audit';
import { OrderStatus, PetStatus } from '@/types';
import { sendVendorOrderAssignedEmail, sendVendorPayoutSettledEmail } from '@/lib/email';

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
      const isPastKennelPickup = [
        'PICKUP_ACCEPTED',
        'MEDICAL_CHECK',
        'MEDICAL_APPROVED',
        'READY_FOR_DELIVERY',
        'DELIVERY_COMPLETED',
      ].includes(order.status);

      const sanitizedOrder = {
        ...order,
        customerName: 'Furora Direct Client',
        customerContact: 'Furora Escrow Protected',
        deliveryAddress: 'Furora Partner Logistics Hub',
        deliveryRecord: null,
        deliveryDriverLat: null,
        deliveryDriverLng: null,
        estimatedDeliveryTime: null,
        status: isPastKennelPickup ? 'HANDED_OVER' : order.status,
        rawStatus: order.status,
        vendorLifecycleStatus: isPastKennelPickup ? 'HANDED_OVER' : order.status,
      };
      return NextResponse.json({ success: true, data: sanitizedOrder });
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
      } = order as any;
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

    return NextResponse.json({ success: true, data: order });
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

    // 0. Manual Vendor Acceptance / Decline Actions
    if (action === 'VENDOR_ACCEPT' || vendorAccepted === true) {
      if (user.role === 'VENDOR' && existingOrder.vendorId !== user.id) {
        return NextResponse.json({ error: 'Vendor unauthorized to accept order assigned to another kennel' }, { status: 403 });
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

      return NextResponse.json({ success: true, data: updated, message: 'Order successfully accepted by vendor' });
    }

    if (action === 'VENDOR_DECLINE' || vendorAccepted === false) {
      if (user.role === 'VENDOR' && existingOrder.vendorId !== user.id) {
        return NextResponse.json({ error: 'Vendor unauthorized to decline order assigned to another kennel' }, { status: 403 });
      }
      const declineMsg = vendorDeclineReason || body.reason || 'Vendor unable to fulfill requested pet order';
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

      return NextResponse.json({ success: true, data: updated, message: 'Order declined by vendor and reset to pool' });
    }

    // 0.1 Admin Revert Assignment Action
    if (action === 'REVERT_ASSIGNMENT') {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can revert order assignments' }, { status: 403 });
      }

      // If pet was linked, reset pet status to AVAILABLE
      if (existingOrder.petId) {
        await prisma.pet.update({
          where: { id: existingOrder.petId },
          data: { status: 'AVAILABLE' },
        });
      }

      const updated = await prisma.order.update({
        where: { id: existingOrder.id },
        data: {
          vendorId: null,
          agentId: null,
          petId: null,
          vendorAccepted: null,
          vendorDeclineReason: null,
          status: 'ORDER_RECEIVED',
        },
        include: { pet: true, vendor: true, agent: true, breed: true },
      });

      await logAudit({
        orderId: existingOrder.id,
        userId: user.id,
        action: 'ORDER_ASSIGNMENT_REVERTED',
        fromState: existingOrder.status,
        toState: 'ORDER_RECEIVED',
        metadata: { previousVendorId: existingOrder.vendorId, previousAgentId: existingOrder.agentId },
      });

      return NextResponse.json({ success: true, data: updated, message: 'Order assignments reverted back to pool' });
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

    // Admin Overwrite: Core Customer, Preference, Payment & Media Fields
    if (user.role === 'ADMIN') {
      if (body.customerName !== undefined) updateData.customerName = String(body.customerName).trim();
      if (body.customerContact !== undefined) updateData.customerContact = String(body.customerContact).trim();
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

    // Vendor assignment (Admin only - supports reassigning or setting null)
    if (vendorId !== undefined) {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can assign vendor to order' }, { status: 403 });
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
      updateData.procurementCost =
        body.procurementCost === '' || body.procurementCost === null ? null : Number(body.procurementCost);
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

    // Delivery Agent assignment (Admin only - supports reassigning or setting null)
    if (agentId !== undefined) {
      if (user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Only Admin can assign delivery agent' }, { status: 403 });
      }
      updateData.agentId = agentId || null;
      if (!status && agentId && (existingOrder.status === 'PET_ASSIGNED' || existingOrder.status === 'VENDOR_ACCEPTED')) {
        updateData.status = 'PICKUP_ASSIGNED';
        if (existingOrder.petId) {
          await prisma.pet.update({
            where: { id: existingOrder.petId },
            data: { status: 'PICKUP_PENDING' },
          });
        }
      }
    }

    // Vet Clinic & Doctor Assignment (Admin only)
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
      if (vetClinicName !== undefined) {
        updateData.vetClinicName = typeof vetClinicName === 'string' ? vetClinicName.trim() || null : vetClinicName;
      }
      if (vetDoctorName !== undefined) {
        updateData.vetDoctorName = typeof vetDoctorName === 'string' ? vetDoctorName.trim() || null : vetDoctorName;
      }
      if (clinicId !== undefined) {
        updateData.clinicId = clinicId || null;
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
        documents: true,
        inspections: true,
        medicalRecords: true,
        deliveryRecord: true,
      },
    });

    // Notify vendor via email when order is assigned
    if (updateData.vendorId && updateData.vendorId !== existingOrder.vendorId) {
      const assignedVendor = await prisma.user.findUnique({
        where: { id: updateData.vendorId },
        select: { id: true, name: true, email: true },
      });
      if (assignedVendor?.email) {
        try {
          await sendVendorOrderAssignedEmail({
            vendorEmail: assignedVendor.email,
            vendorName: assignedVendor.name,
            orderId: existingOrder.orderId,
            breedName: existingOrder.breed?.name || 'Companion Animal',
            procurementCost: updateData.procurementCost ?? existingOrder.procurementCost,
            preferredGender: existingOrder.preferredGender,
            preferredColour: existingOrder.preferredColour,
          });
        } catch (mailErr) {
          console.warn('Vendor assignment notification email failed:', mailErr);
        }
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

    // Log audit trail
    await logAudit({
      orderId: existingOrder.id,
      userId: user.id,
      action: 'ORDER_UPDATED',
      fromState: existingOrder.status,
      toState: updated.status,
      metadata: {
        vendorId: updateData.vendorId,
        agentId: updateData.agentId,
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
