import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { hashPassword } from '@/lib/password';
import { sendDeliveryHandoverOtpEmail } from '@/lib/email';
import { getActiveAdminEmails } from '@/lib/breeder-compliance';
import { logAudit } from '@/lib/audit';
import { checkOtpRateLimit, resetRateLimit } from '@/lib/rate-limiter';

export const dynamic = 'force-dynamic';

function maskEmail(email: string): string {
  const [userPart, domain] = email.split('@');
  if (!userPart || !domain) return email;
  const visible = userPart.slice(0, Math.min(2, userPart.length));
  return `${visible}***@${domain}`;
}

// POST /api/delivery/send-otp - Generates and emails doorstep handover OTP to BOTH Customer and HQ Admin(s)
export async function POST(req: NextRequest) {
  try {
    const actor = await assertRole(req, ['DELIVERY_AGENT', 'ADMIN']);
    const body = await req.json();
    const { orderId } = body;

    if (!orderId) {
      return NextResponse.json({ error: 'orderId is required' }, { status: 400 });
    }

    const order = await prisma.order.findFirst({
      where: { OR: [{ id: orderId }, { orderId }] },
      include: {
        pet: { select: { id: true, petId: true } },
        breed: { select: { name: true } },
        agent: { select: { id: true, name: true } },
        customer: { select: { id: true, email: true } },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (actor.role === 'DELIVERY_AGENT' && order.agentId !== actor.id) {
      return NextResponse.json(
        { error: 'Unauthorized: You are not assigned to this delivery order.' },
        { status: 403 }
      );
    }

    if (order.status !== 'READY_FOR_DELIVERY') {
      return NextResponse.json(
        {
          error: `Delivery OTP can only be issued after Veterinary Medical Clearance (status is '${order.status}', expected 'READY_FOR_DELIVERY').`,
        },
        { status: 400 }
      );
    }

    const rateCheck = checkOtpRateLimit(`delivery_otp:${order.id}`);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Too many OTP requests for this order. Wait ${rateCheck.retryAfterSeconds}s before resending.`,
        },
        { status: 429 }
      );
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const deliveryOtpHash = await hashPassword(otp);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes validity
    resetRateLimit(`delivery_otp_verify:${order.id}`);

    await prisma.order.update({
      where: { id: order.id },
      data: {
        deliveryOtpHash,
        deliveryOtpExpiresAt: expiresAt,
        deliveryOtpVerifiedAt: null,
      },
    });

    const customerEmail =
      order.customerEmail?.trim().toLowerCase() ||
      (order.customerContact?.includes('@') ? order.customerContact.trim().toLowerCase() : null) ||
      (order.customer?.email && !order.customer.email.endsWith('@customer.furora.in')
        ? order.customer.email.trim().toLowerCase()
        : null);

    const adminEmails = await getActiveAdminEmails();

    const dispatchPromises: Promise<any>[] = [];

    if (customerEmail && customerEmail.includes('@')) {
      dispatchPromises.push(
        sendDeliveryHandoverOtpEmail({
          to: customerEmail,
          recipientRole: 'CUSTOMER',
          customerName: order.customerName,
          orderId: order.orderId,
          breedName: order.breed?.name || 'Companion Animal',
          petIdLabel: order.pet?.petId || null,
          otp,
          agentName: order.agent?.name || actor.name || 'Furora Delivery Agent',
          deliveryAddress: order.deliveryAddress,
        }).catch(() => {})
      );
    }

    for (const adminEmail of adminEmails) {
      if (adminEmail === customerEmail) continue; // Avoid double-sending if test customer is admin email
      dispatchPromises.push(
        sendDeliveryHandoverOtpEmail({
          to: adminEmail,
          recipientRole: 'ADMIN',
          customerName: order.customerName,
          orderId: order.orderId,
          breedName: order.breed?.name || 'Companion Animal',
          petIdLabel: order.pet?.petId || null,
          otp,
          agentName: order.agent?.name || actor.name || 'Furora Delivery Agent',
          deliveryAddress: order.deliveryAddress,
        }).catch(() => {})
      );
    }

    const dispatchResults = await Promise.all(dispatchPromises);
    const emailDelivered = dispatchResults.some((r) => r?.success);

    if (
      (dispatchPromises.length === 0 || !emailDelivered) &&
      process.env.NODE_ENV !== 'test' &&
      !process.env.VITEST
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            dispatchPromises.length === 0
              ? 'No valid Customer or Admin email inbox is available to receive the Delivery OTP.'
              : 'Failed to deliver Verification OTP email to Customer or HQ Admin. Verify SMTP connection and retry.',
        },
        { status: 502 }
      );
    }

    await logAudit({
      orderId: order.id,
      userId: actor.id,
      action: 'DELIVERY_HANDOVER_OTP_SENT',
      fromState: order.status,
      toState: order.status,
      metadata: {
        sentToCustomer: Boolean(customerEmail),
        customerEmailMasked: customerEmail ? maskEmail(customerEmail) : null,
        adminRecipientsCount: adminEmails.length,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        orderId: order.orderId,
        expiresAt: expiresAt.toISOString(),
        emailDelivered,
        sentToCustomer: Boolean(customerEmail),
        customerEmailMasked: customerEmail ? maskEmail(customerEmail) : null,
        adminRecipientsCount: adminEmails.length,
      },
      message: customerEmail
        ? `6-digit Delivery Verification OTP sent to Customer (${maskEmail(customerEmail)}) and ${adminEmails.length} HQ Admin fallback inbox(es).`
        : `6-digit Delivery Verification OTP sent to ${adminEmails.length} HQ Admin fallback inbox(es) (no customer email on file).`,
    });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}
