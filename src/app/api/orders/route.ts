import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { getCurrentUser } from '@/lib/auth';
import { createOrder, linkPetToOrder, resolveOrCreateCustomerAccount } from '@/lib/order-service';
import { sendCustomerOrderConfirmationEmail } from '@/lib/email';
import { assertBreederAssignable, notifyOrderAssignedDual, notifyAgentDispatchChange } from '@/lib/breeder-compliance';
import { sanitizeOrderForRole } from '@/lib/order-sanitizer';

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
    const summaryOnly = url.searchParams.get('summaryOnly') === 'true';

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

    if (summaryOnly) {
      const summaryRows = await prisma.order.findMany({
        where,
        select: { status: true, paymentStatus: true },
      });
      return NextResponse.json({
        success: true,
        summary: {
          total: summaryRows.length,
          failed: summaryRows.filter((o) =>
            ['MEDICAL_FAILED', 'INSPECTION_FAILED', 'VENDOR_REJECTED'].includes(o.status)
          ).length,
          refunded: summaryRows.filter(
            (o) => o.status === 'CANCELLED_REFUNDED' || o.paymentStatus === 'REFUNDED'
          ).length,
        },
      });
    }

    const canSeeVendorFinancials = user.role === 'ADMIN' || user.role === 'VENDOR';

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
            ...(canSeeVendorFinancials
              ? {
                  bankAccountName: true,
                  bankAccountNumber: true,
                  bankIfsc: true,
                  bankName: true,
                  bankDetailsDoc: true,
                  bankVerified: true,
                  bankVerifiedAt: true,
                }
              : {}),
          },
        },
        agent: { select: { id: true, name: true, email: true, phone: true, assignedHub: true } },
        clinic: { select: { id: true, name: true, address: true, mapUrl: true, doctorName: true, phone: true } },
        documents: {
          select: {
            id: true,
            petId: true,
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
            petId: true,
            result: true,
            reason: true,
            proofDocs: true,
            timestamp: true,
          },
          orderBy: { timestamp: 'desc' },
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
            petId: true,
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
          take: 50,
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

    const sanitizedOrders = orders.map((o: any) =>
      sanitizeOrderForRole(o, user.role, {
        includeQrToken: user.role === 'ADMIN' || user.role === 'CUSTOMER' || user.role === 'SALES' || user.role === 'DELIVERY_AGENT',
      })
    );
    return NextResponse.json({ success: true, data: sanitizedOrders });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}

// POST /api/orders - Create new order (Public Customer, Sales, or Admin)
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser(req);
    const body = await req.json();

    const isAdmin = user?.role === 'ADMIN';
    const isStaffOrAdmin = Boolean(user && ['ADMIN', 'SALES'].includes(user.role));

    const {
      categoryId,
      breedId,
      productOrPackage,
      customerName,
      customerContact,
      customerEmail,
      deliveryAddress,
      paymentStatus: rawPaymentStatus = 'PAID',
      orderSource: rawOrderSource = 'WEBSITE',
      adCampaign,
      totalAmount,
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

    // Only Admin can assign breeders, procurement payouts, or delivery agents during order creation
    const hasProcCostInput =
      body.procurementCost !== undefined && body.procurementCost !== null && body.procurementCost !== '';
    if ((body.vendorId || hasProcCostInput || body.agentId) && !isAdmin) {
      return NextResponse.json(
        { error: 'Only Furora Admins can assign Breeders, payouts, or Delivery Agents.' },
        { status: 403 }
      );
    }

    const paymentStatus = isStaffOrAdmin ? rawPaymentStatus : 'PENDING';
    const orderSource = isStaffOrAdmin ? rawOrderSource : 'WEBSITE';

    // Atomic double-booking guard & breeder certificate expiry guard
    if (isAdmin && body.vendorId) {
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
    if (isAdmin && body.agentId) {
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
      customerId: isStaffOrAdmin ? body.customerId : user?.role === 'CUSTOMER' ? user.id : undefined,
      customerName,
      customerEmail,
      customerContact,
      deliveryAddress,
    });

    const resolvedCreatorRole =
      user?.role || (orderSource === 'WOOCOMMERCE' ? 'WOOCOMMERCE' : 'WEBSITE');
    const resolvedCreatorName =
      user?.name || (orderSource === 'WOOCOMMERCE' ? 'WooCommerce Web Store' : 'Website / Direct Customer');

    const parsedTotalAmount =
      totalAmount !== undefined && totalAmount !== '' && totalAmount !== null
        ? Number(totalAmount)
        : undefined;
    if (parsedTotalAmount !== undefined && (!Number.isFinite(parsedTotalAmount) || parsedTotalAmount < 0)) {
      return NextResponse.json({ error: 'Please enter a valid non-negative full order amount.' }, { status: 400 });
    }
    const parsedAdvancePaid =
      advancePaid !== undefined && advancePaid !== '' && advancePaid !== null
        ? Number(advancePaid)
        : undefined;
    if (parsedAdvancePaid !== undefined && (!Number.isFinite(parsedAdvancePaid) || parsedAdvancePaid < 0)) {
      return NextResponse.json({ error: 'Please enter a valid non-negative advance payment amount.' }, { status: 400 });
    }
    const effectiveAdvancePaid =
      paymentMode === 'FULL_PREPAID' && parsedTotalAmount !== undefined && parsedAdvancePaid === undefined
        ? parsedTotalAmount
        : parsedAdvancePaid;
    const effectiveTotalAmount =
      parsedTotalAmount !== undefined
        ? parsedTotalAmount
        : paymentMode === 'FULL_PREPAID' && parsedAdvancePaid !== undefined
        ? parsedAdvancePaid
        : undefined;
    if (
      effectiveTotalAmount !== undefined &&
      effectiveTotalAmount > 0 &&
      effectiveAdvancePaid !== undefined &&
      effectiveAdvancePaid > effectiveTotalAmount
    ) {
      return NextResponse.json(
        { error: 'Advance paid amount cannot exceed the full order amount.' },
        { status: 400 }
      );
    }
    const parsedProcCost =
      body.procurementCost !== undefined && body.procurementCost !== '' && body.procurementCost !== null
        ? Number(body.procurementCost)
        : undefined;
    if (parsedProcCost !== undefined && (!Number.isFinite(parsedProcCost) || parsedProcCost < 0)) {
      return NextResponse.json({ error: 'Please enter a valid non-negative procurement amount.' }, { status: 400 });
    }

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
      totalAmount: effectiveTotalAmount,
      advancePaid: effectiveAdvancePaid,
      paymentMode,
      petId: body.petId,
      createdById: user?.id || null,
      createdByName: resolvedCreatorName,
      createdByRole: resolvedCreatorRole,
      customerEmail: resolvedCustomer.customerEmail,
    });

    let finalOrder: any = order;

    // Save preferences, internal notes (staff/admin only), and Admin-only assignments
    const updateData: any = {};
    if (preferredGender !== undefined) updateData.preferredGender = preferredGender;
    if (preferredColour !== undefined) updateData.preferredColour = preferredColour;
    if (isStaffOrAdmin && internalNotes !== undefined) updateData.internalNotes = internalNotes;

    if (isAdmin && body.vendorId) {
      updateData.vendorId = body.vendorId;
      if (!order.petId) {
        updateData.status = 'VENDOR_ASSIGNED';
      }
    }
    if (isAdmin && parsedProcCost !== undefined) {
      updateData.procurementCost = parsedProcCost;
      updateData.vendorPayoutStatus = 'PENDING_PICKUP';
    }
    if (isAdmin && body.agentId) {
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

    // Send customer order confirmation email with live tracking link (skip synthetic internal domains)
    const rawTargetEmail =
      customerEmail?.trim() ||
      (customerContact && customerContact.includes('@') ? customerContact.trim() : null) ||
      completedOrder?.customer?.email ||
      null;
    const isSyntheticEmail =
      !rawTargetEmail ||
      rawTargetEmail.endsWith('@customer.furora.in') ||
      (rawTargetEmail.startsWith('customer_wc_') && rawTargetEmail.endsWith('@furora.in'));
    const targetCustomerEmail = isSyntheticEmail ? null : rawTargetEmail;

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
          totalAmount: effectiveTotalAmount ?? effectiveAdvancePaid ?? undefined,
          liveTrackUrl: `https://breeder.furora.in/track?orderId=${encodeURIComponent(order.orderId)}`,
        });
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

    const sanitizedCreated = sanitizeOrderForRole(
      {
        ...(completedOrder || finalOrder),
        customerEmail: targetCustomerEmail || completedOrder?.customer?.email || null,
      },
      user?.role || 'CUSTOMER',
      { includeQrToken: true }
    );

    return NextResponse.json({ success: true, data: sanitizedCreated }, { status: 201 });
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
