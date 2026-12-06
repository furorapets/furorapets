import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { generatePetCertificate } from '@/lib/certificate-service';
import { verifyQrAccessToken } from '@/lib/qr-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const actor = await getCurrentUser(req);
    if (actor?.role === 'VENDOR') {
      return NextResponse.json(
        { error: 'Breeder / Seller accounts cannot access customer provenance certificates or QR codes.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { orderId, token: bodyToken } = body;

    if (!orderId) {
      return NextResponse.json({ error: 'orderId is required' }, { status: 400 });
    }

    const order = await prisma.order.findFirst({
      where: { OR: [{ orderId }, { id: orderId }] },
      select: { id: true, orderId: true, customerId: true, agentId: true },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const urlToken = req.nextUrl.searchParams.get('t') || bodyToken;
    const hasValidQrToken = verifyQrAccessToken(urlToken, [order.orderId, order.id], 'RECORD');
    const isAuthorizedActor =
      actor?.role === 'ADMIN' ||
      (actor?.role === 'CUSTOMER' && order.customerId === actor.id) ||
      (actor?.role === 'DELIVERY_AGENT' && order.agentId === actor.id);

    if (!isAuthorizedActor && !hasValidQrToken) {
      return NextResponse.json(
        { error: 'Access Restricted: Valid Furora QR verification signature or owner login required.' },
        { status: actor ? 403 : 401 }
      );
    }

    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'breeder.furora.in';
    const protocol = req.headers.get('x-forwarded-proto') || 'https';
    let baseUrl = `${protocol}://${host}`;
    if (baseUrl.includes('localhost') && (process.env.VERCEL || process.env.NODE_ENV === 'production' || host?.includes('furora.in'))) {
      baseUrl = 'https://breeder.furora.in';
    }

    const cert = await generatePetCertificate(orderId, baseUrl);
    return NextResponse.json({ success: true, data: cert });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
