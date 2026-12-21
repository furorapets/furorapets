import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { calculateAge } from '@/lib/age-calculator';

export const dynamic = 'force-dynamic';

// GET /api/agent/current-order - Returns the active order (or specific ?orderId=) assigned to the current agent
export async function GET(req: NextRequest) {
  try {
    const agent = await assertRole(req, ['DELIVERY_AGENT', 'ADMIN']);
    const targetOrderId = new URL(req.url).searchParams.get('orderId')?.trim() || null;

    const order = await prisma.order.findFirst({
      where: {
        ...(agent.role === 'DELIVERY_AGENT' ? { agentId: agent.id } : {}),
        ...(targetOrderId
          ? { OR: [{ id: targetOrderId }, { orderId: targetOrderId }] }
          : {
              status: {
                notIn: ['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'],
              },
            }),
      },
      include: {
        category: true,
        breed: true,
        pet: true,
        clinic: true,
        vendor: {
          select: {
            id: true,
            name: true,
            phone: true,
            address: true,
            mapUrl: true,
            secondaryAddress: true,
            secondaryMapUrl: true,
          },
        },
        inspections: { orderBy: { timestamp: 'desc' } },
        medicalRecords: { orderBy: { timestamp: 'desc' } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    if (!order) {
      return NextResponse.json({ success: true, data: null, message: 'No active orders assigned to you' });
    }

    let photos = [];
    if (order.pet?.photos) {
      try { photos = JSON.parse(order.pet.photos); } catch (e) {}
    }

    const ageInfo = order.pet ? calculateAge(order.pet.dob) : null;
    const { deliveryOtpHash, ...baseSafeOrder } = order as any;
    const hasActiveDeliveryOtp = Boolean(
      deliveryOtpHash &&
        order.deliveryOtpExpiresAt &&
        new Date(order.deliveryOtpExpiresAt).getTime() > Date.now()
    );

    if (agent.role === 'DELIVERY_AGENT') {
      const {
        procurementCost: _pc,
        vendorPayoutStatus: _vps,
        vendorPayoutRef: _vpr,
        vendorPayoutAt: _vpa,
        vendorPayoutNotes: _vpn,
        vendorPayoutProofUrl: _vppu,
        refundAmount: _ra,
        refundRef: _rr,
        refundReason: _rs,
        refundProofUrl: _rpu,
        refundedAt: _rat,
        internalNotes: _in,
        ...safeAgentOrder
      } = baseSafeOrder;
      return NextResponse.json({
        success: true,
        data: {
          ...safeAgentOrder,
          hasActiveDeliveryOtp,
          pet: order.pet ? { ...order.pet, photos, age: ageInfo?.formatted } : null,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        ...baseSafeOrder,
        hasActiveDeliveryOtp,
        pet: order.pet ? {
          ...order.pet,
          photos,
          age: ageInfo?.formatted,
        } : null,
      },
    });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}
