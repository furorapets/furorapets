import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { getCurrentUser } from '@/lib/auth';
import { createOrder, linkPetToOrder, resolveOrCreateCustomerAccount } from '@/lib/order-service';
import { sendCustomerOrderConfirmationEmail } from '@/lib/email';
import { assertBreederAssignable, notifyOrderAssignedDual, notifyAgentDispatchChange } from '@/lib/breeder-compliance';
import { generateQrAccessToken } from '@/lib/qr-auth';

export const dynamic = 'force-dynamic';

// GET /api/orders - Lists orders with server-side scoping
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const url = new URL(req.url);
    const status = url.searchParams.get('status');

    const where: any = {};

    // Role-based data scoping (PRD §3)
    if (user.role === 'ADMIN') {
      if (status) where.status = status;
    } else if (user.role === 'VENDOR') {
      where.vendorId = user.id;
    } else if (user.role === 'DELIVERY_AGENT') {
      // Scoped strictly to assigned orders
      where.agentId = user.id;
    } else if (user.role === 'CUSTOMER') {
      where.customerId = user.id;
    } else if (user.role === 'SALES') {
      // Sales team can view customer orders to manage bookings and customer fulfillment
      if (status) where.status = status;
    }

    const orders = await prisma.order.findMany({
      where,
      include: {
        category: { select: { id: true, name: true } },
        breed: { select: { id: true, name: true } },
        pet: {
          select: {
            id: true,
            petId: true,
            sex: true,
            colour: true,
            status: true,
            photos: true,
            dob: true,
            microchipNumber: true,
            fatherName: true,
            motherName: true,
          },
        },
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
            kennelRegNumber: true,
            bankAccountName: true,
            bankAccountNumber: true,
            bankIfsc: true,
            bankName: true,
            bankDetailsDoc: true,
          },
        },
        agent: { select: { id: true, name: true, email: true, phone: true, assignedHub: true } },
        documents: {
          select: {
            id: true,
            type: true,
            fileName: true,
            fileUrl: true,
            uploadedAt: true,
            visibility: true,
          },
        },
        medicalRecords: {
          select: {
            id: true,
            result: true,
            reason: true,
            proofDocs: true,
            timestamp: true,
          },
        },
        deliveryRecord: {
          select: {
            id: true,
            status: true,
            photo: true,
            video: true,
            photoWithCustomer: true,
            customerIdCaptured: true,
            signedDeliveryReport: true,
            customerAcknowledgement: true,
            dateTime: true,
          },
        },
        inspections: {
          select: {
            id: true,
            result: true,
            failureReason: true,
            physicalCondition: true,
            notes: true,
            photos: true,
            video: true,
            timestamp: true,
            agent: { select: { name: true, phone: true } },
          },
          orderBy: { timestamp: 'desc' },
          take: 5,
        },
        auditLogs: {
          orderBy: { timestamp: 'asc' },
          select: {
            id: true,
            action: true,
            fromState: true,
            toState: true,
            metadata: true,
            timestamp: true,
            user: { select: { name: true, role: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedBase = orders.map((o: any) => {
      const { deliveryOtpHash, ...restBase } = o;
      return {
        ...restBase,
        hasActiveDeliveryOtp: Boolean(
          deliveryOtpHash &&
            o.deliveryOtpExpiresAt &&
            new Date(o.deliveryOtpExpiresAt).getTime() > Date.now()
        ),
      };
    });

    // Redact sensitive vendor wholesale financials, bank details, and escrow payout details for SALES role
    // Preserve assigned Breeder & Delivery Agent contact details + booking timeline for post-assignment coordination & medical-failure follow-up
    if (user.role === 'SALES') {
      const sanitizedOrders = sanitizedBase.map((o: any) => {
        const {
          procurementCost: _pc,
          vendorPayoutRef: _vpr,
          vendorPayoutStatus: _vps,
          vendorPayoutAt: _vpa,
          vendorPayoutNotes: _vpn,
          vendor: _v,
          auditLogs: _aud,
          ...safeOrder
        } = o;

        const cleanTimeline = Array.isArray(_aud)
          ? _aud.map((log: any) => {
              let parsedMeta: any = null;
              if (log.metadata) {
                try {
                  const m = typeof log.metadata === 'string' ? JSON.parse(log.metadata) : log.metadata;
                  if (m && typeof m === 'object') {
                    const { procurementCost: _mpc, vendorPayoutStatus: _mvps, ...restMeta } = m;
                    parsedMeta = restMeta;
                  }
                } catch {
                  parsedMeta = null;
                }
              }
              return {
                id: log.id,
                action: log.action,
                fromState: log.fromState,
                toState: log.toState,
                timestamp: log.timestamp,
                actorName: log.user?.name || null,
                actorRole: log.user?.role || null,
                meta: parsedMeta,
              };
            })
          : [];

        return {
          ...safeOrder,
          vendor: o.vendorId && _v
            ? {
                id: _v.id,
                name: _v.name,
                phone: _v.phone,
                email: _v.email,
                address: _v.address,
                kennelRegNumber: _v.kennelRegNumber,
              }
            : null,
          auditLogs: cleanTimeline,
          documents: Array.isArray(o.documents)
            ? o.documents.filter((d: any) => !['ADMIN_ONLY', 'VENDOR_VISIBLE'].includes(d.visibility) || d.visibility === 'CUSTOMER_VISIBLE')
            : [],
        };
      });
      return NextResponse.json({ success: true, data: sanitizedOrders });
    }

    // Enforce logistics-only boundary for DELIVERY_AGENT role (hide breeder wholesale payouts/bank & customer refund/admin internals)
    if (user.role === 'DELIVERY_AGENT') {
      const sanitizedOrders = sanitizedBase.map((o: any) => {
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
          auditLogs: _aud,
          ...restOrder
        } = o;
        return {
          ...restOrder,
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
          documents: Array.isArray(o.documents)
            ? o.documents.filter((d: any) => d.visibility !== 'ADMIN_ONLY')
            : [],
        };
      });
      return NextResponse.json({ success: true, data: sanitizedOrders });
    }

    // Enforce privacy and lifecycle boundary for VENDOR (Breeder / Seller) role:
    // 1. Redact all customer identity, email, phone, address, billing/advance, internal notes, and post-medical POD/QR proofs
    // 2. Stop breeder stage & pet status visibility cleanly at the Medical Clinic Area (no delivery tracking)
    if (user.role === 'VENDOR') {
      const sanitizedOrders = sanitizedBase.map((o: any) => {
        const isMedicalDone = [
          'MEDICAL_APPROVED',
          'READY_FOR_DELIVERY',
          'DELIVERY_COMPLETED',
        ].includes(o.status);
        const isAtMedical = ['PICKUP_ACCEPTED', 'MEDICAL_CHECK'].includes(o.status);

        const {
          customerId: _cid,
          customerEmail: _ce,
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
          deliveryRecord: _dr,
          createdByName: _cbn,
          createdByRole: _cbr,
          auditLogs: _aud,
          ...restOrder
        } = o;

        const cappedPet = o.pet
          ? {
              ...o.pet,
              status: ['READY_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED'].includes(o.pet.status)
                ? 'MEDICAL_APPROVED'
                : o.pet.status,
            }
          : null;

        const safeDocs = Array.isArray(o.documents)
          ? o.documents.filter(
              (d: any) =>
                !['DELIVERY_HANDOVER_PHOTO', 'DELIVERY_SIGNED_REPORT', 'DELIVERY_REPORT', 'CUSTOMER_REFUND_PROOF'].includes(d.type) &&
                d.visibility !== 'ADMIN_ONLY'
            )
          : [];

        return {
          ...restOrder,
          pet: cappedPet,
          customerName: 'Furora Client (Protected)',
          customerContact: 'Furora Escrow Protected',
          deliveryAddress: 'Furora Partner Logistics Hub',
          deliveryRecord: null,
          deliveryDriverLat: null,
          deliveryDriverLng: null,
          estimatedDeliveryTime: null,
          documents: safeDocs,
          status: isMedicalDone ? 'MEDICAL_APPROVED' : isAtMedical ? 'MEDICAL_CHECK' : o.status,
          vendorLifecycleStatus: isMedicalDone ? 'MEDICAL_APPROVED' : isAtMedical ? 'MEDICAL_CHECK' : o.status,
        };
      });
      return NextResponse.json({ success: true, data: sanitizedOrders });
    }

    // Enforce white-label Furora privacy for CUSTOMER role (hide vendor identity & wholesale payouts; keep clinic, agent & customer-visible docs)
    if (user.role === 'CUSTOMER') {
      const sanitizedOrders = sanitizedBase.map((o: any) => {
        const {
          vendor: _v,
          vendorId: _vid,
          procurementCost: _pc,
          vendorPayoutStatus: _vps,
          vendorPayoutRef: _vpr,
          vendorPayoutAt: _vpa,
          vendorPayoutNotes: _vpn,
          internalNotes: _in,
          auditLogs: _aud,
          ...rest
        } = o;
        return {
          ...rest,
          qrAccessToken: generateQrAccessToken(o.orderId, 'RECORD'),
          documents: Array.isArray(o.documents)
            ? o.documents.filter((d: any) => d.visibility === 'CUSTOMER_VISIBLE')
            : [],
        };
      });
      return NextResponse.json({ success: true, data: sanitizedOrders });
    }

    const adminOrders = sanitizedBase.map((o: any) => ({
      ...o,
      qrAccessToken: generateQrAccessToken(o.orderId, 'RECORD'),
    }));
    return NextResponse.json({ success: true, data: adminOrders });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}

// POST /api/orders - Create new order (Public Customer, Sales, or Admin)
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser(req);
    const body = await req.json();

    const {
      categoryId,
      breedId,
      productOrPackage,
      customerName,
      customerContact,
      customerEmail,
      deliveryAddress,
      paymentStatus = 'PAID',
      orderSource = 'WEBSITE',
      adCampaign,
      advancePaid,
      paymentMode = 'FULL_PREPAID',
      preferredGender,
      preferredColour,
      internalNotes,
    } = body;

    if (!categoryId || !breedId || !customerName || !customerContact || !deliveryAddress) {
      return NextResponse.json(
        { error: 'Category, breed, name, contact phone, and delivery address are required' },
        { status: 400 }
      );
    }

    // Atomic double-booking guard & breeder certificate expiry guard
    if (body.vendorId) {
      await assertBreederAssignable(body.vendorId);
    }

    if (body.petId) {
      const pet = await prisma.pet.findFirst({
        where: { OR: [{ id: body.petId }, { petId: body.petId }] },
      });

      if (!pet) {
        return NextResponse.json({ error: 'Pet not found' }, { status: 404 });
      }

      if (pet.status !== 'AVAILABLE') {
        return NextResponse.json(
          { error: 'This pet has already been booked or reserved. Please choose another pet.' },
          { status: 409 }
        );
      }

      if (pet.vendorId) {
        await assertBreederAssignable(pet.vendorId);
      }
    }

    // Enforce Breeder-Accept-First Rule if creating order with an immediate Delivery Agent
    if (body.agentId) {
      if (body.vendorId && body.vendorAccepted !== true) {
        return NextResponse.json(
          {
            error: 'A Delivery Agent can only be assigned after the assigned Breeder / Seller has accepted the order.',
            code: 'BREEDER_NOT_ACCEPTED',
          },
          { status: 400 }
        );
      }
      if (!body.vendorId && !body.petId) {
        return NextResponse.json(
          {
            error: 'Please allocate an in-stock Furora pet or await Breeder acceptance before assigning a Delivery Agent.',
            code: 'BREEDER_NOT_ACCEPTED',
          },
          { status: 400 }
        );
      }
    }

    // Determine / auto-create dedicated CUSTOMER User record so every order appears in Admin Customers tab
    const resolvedCustomer = await resolveOrCreateCustomerAccount({
      customerId: body.customerId,
      customerName,
      customerEmail,
      customerContact,
      deliveryAddress,
    });

    const resolvedCreatorRole =
      user?.role || (orderSource === 'WOOCOMMERCE' ? 'WOOCOMMERCE' : 'WEBSITE');
    const resolvedCreatorName =
      user?.name || (orderSource === 'WOOCOMMERCE' ? 'WooCommerce Web Store' : 'Website / Direct Customer');

    const order = await createOrder({
      customerId: resolvedCustomer.customerId,
      customerName,
      customerContact,
      deliveryAddress,
      categoryId,
      breedId,
      productOrPackage: productOrPackage || 'Standard Pet Delivery Package',
      paymentStatus,
      orderSource,
      adCampaign,
      advancePaid: advancePaid ? Number(advancePaid) : undefined,
      paymentMode,
      petId: body.petId,
      createdById: user?.id || null,
      createdByName: resolvedCreatorName,
      createdByRole: resolvedCreatorRole,
      customerEmail: resolvedCustomer.customerEmail,
    });

    let finalOrder: any = order;

    // Save preferences, internal notes, and explicit assignments
    const updateData: any = {};
    if (preferredGender !== undefined) updateData.preferredGender = preferredGender;
    if (preferredColour !== undefined) updateData.preferredColour = preferredColour;
    if (internalNotes !== undefined) updateData.internalNotes = internalNotes;

    // Only assign vendor if explicitly passed (do NOT auto-assign)
    if (body.vendorId) {
      updateData.vendorId = body.vendorId;
      if (!order.petId) {
        updateData.status = 'VENDOR_ASSIGNED';
      }
    }
    if (body.procurementCost) {
      updateData.procurementCost = Number(body.procurementCost);
      updateData.vendorPayoutStatus = 'PENDING_PICKUP';
    }
    if (body.agentId) {
      updateData.agentId = body.agentId;
      if (!updateData.status && (order.petId || body.vendorAccepted === true)) {
        updateData.status = 'PICKUP_ASSIGNED';
      }
    }

    if (Object.keys(updateData).length > 0) {
      await prisma.order.update({
        where: { id: order.id },
        data: updateData,
      });
    }

    if (body.petId && !order.petId) {
      finalOrder = await linkPetToOrder(order.id, body.petId, user?.id || resolvedCustomer.customerId);
    }

    // Refetch complete order record with relations
    const completedOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: {
        category: true,
        breed: true,
        pet: true,
        vendor: { select: { id: true, name: true, email: true, phone: true, address: true, mapUrl: true, secondaryAddress: true, secondaryMapUrl: true } },
        agent: { select: { id: true, name: true, email: true } },
        customer: { select: { id: true, name: true, email: true } },
      },
    });

    // Send customer order confirmation email with live tracking link
    const targetCustomerEmail =
      customerEmail?.trim() ||
      (customerContact && customerContact.includes('@') ? customerContact.trim() : null) ||
      completedOrder?.customer?.email;

    if (targetCustomerEmail && targetCustomerEmail.includes('@')) {
      try {
        await sendCustomerOrderConfirmationEmail({
          customerEmail: targetCustomerEmail,
          customerName,
          orderId: order.orderId,
          breedName: completedOrder?.breed?.name || 'Companion Animal',
          preferredGender,
          preferredColour,
          deliveryAddress,
          totalAmount: advancePaid ? Number(advancePaid) : undefined,
          liveTrackUrl: `https://breeder.furora.in/track?orderId=${encodeURIComponent(order.orderId)}`,
        });
        console.log(`[Order Confirmation] Sent confirmation email to ${targetCustomerEmail}`);
      } catch (emailErr: any) {
        console.error('Failed to dispatch customer order confirmation email:', emailErr.message);
      }
    }

    // Send dual assignment notification to BOTH Admin and Breeder if order already has an assigned breeder
    if (completedOrder?.vendorId) {
      await notifyOrderAssignedDual({
        vendorId: completedOrder.vendorId,
        orderId: order.orderId,
        breedName: completedOrder?.breed?.name || 'Companion Animal',
        procurementCost: completedOrder.procurementCost,
        preferredGender,
        preferredColour,
      }).catch(() => {});
    }

    if (completedOrder?.agentId) {
      await notifyAgentDispatchChange({
        orderId: order.orderId,
        breedName: completedOrder?.breed?.name || 'Companion Animal',
        petIdLabel: completedOrder?.pet?.petId || null,
        newAgentId: completedOrder.agentId,
        vendorName: completedOrder?.vendor?.name || null,
        vendorAddress: completedOrder?.vendor?.address || null,
        vendorMapUrl: completedOrder?.vendor?.mapUrl || null,
      }).catch(() => {});
    }

    const resultPayload = {
      ...(completedOrder || finalOrder),
      customerEmail: targetCustomerEmail || completedOrder?.customer?.email || null,
    };

    return NextResponse.json({ success: true, data: resultPayload }, { status: 201 });
  } catch (error: any) {
    if (error.message && error.message.includes('already booked or reserved')) {
      return NextResponse.json(
        { error: 'This pet has already been booked or reserved. Please choose another pet.' },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
