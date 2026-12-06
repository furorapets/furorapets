import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { appendQrToken } from '@/lib/qr-auth';

export const dynamic = 'force-dynamic';

// POST /api/track - Verifies Order ID + registered customer phone/email before issuing signed tracking pass
export async function POST(req: NextRequest) {
  try {
    const actor = await getCurrentUser(req);
    if (actor?.role === 'VENDOR') {
      return NextResponse.json(
        { error: 'Breeder / Seller accounts cannot track customer delivery dossiers.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const cleanQuery = String(body?.orderId || '').trim().toUpperCase();
    const contactInput = String(body?.contact || '').trim().toLowerCase();

    if (!cleanQuery) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    const order = await prisma.order.findFirst({
      where: { OR: [{ orderId: cleanQuery }, { id: cleanQuery }] },
      include: {
        customer: { select: { email: true, phone: true } },
      },
    });

    if (!order) {
      return NextResponse.json(
        { error: `No active delivery record found for "${cleanQuery}".` },
        { status: 404 }
      );
    }

    const isPrivilegedOwner =
      actor?.role === 'ADMIN' ||
      (actor?.role === 'CUSTOMER' && order.customerId === actor.id) ||
      (actor?.role === 'DELIVERY_AGENT' && order.agentId === actor.id);

    if (!isPrivilegedOwner) {
      if (!contactInput || contactInput.length < 4) {
        return NextResponse.json(
          {
            error:
              'Please enter the last 4 digits of your registered phone number or your customer email to verify ownership.',
          },
          { status: 400 }
        );
      }

      const storedPhones = [order.customerContact, order.customer?.phone]
        .filter(Boolean)
        .map((p) => String(p).replace(/[^0-9]/g, ''))
        .filter((digits) => digits.length >= 4);

      const inputDigits = contactInput.replace(/[^0-9]/g, '');

      const storedEmails = [order.customerEmail, order.customerContact, order.customer?.email]
        .filter((e) => e && String(e).includes('@') && !String(e).endsWith('@customer.furora.in'))
        .map((e) => String(e).trim().toLowerCase());

      const phoneMatched =
        inputDigits.length >= 4 &&
        storedPhones.some((digits) => digits === inputDigits || digits.endsWith(inputDigits));

      const emailMatched =
        contactInput.includes('@') && storedEmails.includes(contactInput);

      if (!phoneMatched && !emailMatched) {
        return NextResponse.json(
          {
            error:
              'Verification failed: Order ID and registered customer phone/email did not match.',
          },
          { status: 403 }
        );
      }
    }

    const signedRedirect = appendQrToken(`/records/${order.orderId}`, order.orderId, 'RECORD');
    return NextResponse.json({
      success: true,
      data: {
        orderId: order.orderId,
        redirectUrl: signedRedirect,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Tracking check failed' }, { status: 500 });
  }
}
