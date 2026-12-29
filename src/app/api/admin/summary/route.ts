import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { evaluateBreederCompliance } from '@/lib/breeder-compliance';
import {
  AWAITING_PICKUP_STATUSES,
  NEEDS_ATTENTION_STATUSES,
  isActiveOrder,
  isReadyForAgentDispatch,
  isReadyForBreederPayout,
} from '@/lib/order-stages';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/summary
 * Returns compact dashboard KPIs and up to 6 active orders (flagged/failed first)
 * aligned 1:1 with the Orders & Dispatch stage and payout rules.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (user.role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Admin access required' }, { status: 403 });
    }

    const [petGroups, orders, vendors] = await Promise.all([
      prisma.pet.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      prisma.order.findMany({
        select: {
          id: true,
          orderId: true,
          status: true,
          petId: true,
          vendorId: true,
          vendorAccepted: true,
          agentId: true,
          procurementCost: true,
          vendorPayoutStatus: true,
          estimatedDeliveryTime: true,
          createdAt: true,
          breed: { select: { name: true } },
          agent: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.user.findMany({
        where: { role: 'VENDOR' },
        select: {
          id: true,
          onboardingStatus: true,
          kennelRegExpiry: true,
          kciExpiryDate: true,
          tradeLicenseExpiry: true,
          kennelRegDoc: true,
          tradeLicenseDoc: true,
          otherDocs: true,
        },
      }),
    ]);

    let petsCount = 0;
    let availablePets = 0;
    for (const grp of petGroups) {
      petsCount += grp._count._all;
      if (grp.status === 'AVAILABLE') {
        availablePets = grp._count._all;
      }
    }

    let activeOrdersCount = 0;
    let awaitingPickup = 0;
    let needsAttention = 0;
    let unassignedOrders = 0;
    let readyForAgentDispatch = 0;
    let unsettledPayouts = 0;
    const activeList: typeof orders = [];

    for (const o of orders) {
      if (isActiveOrder(o.status)) {
        activeOrdersCount += 1;
        activeList.push(o);
      }
      if (AWAITING_PICKUP_STATUSES.has(o.status)) {
        awaitingPickup += 1;
      }
      if (NEEDS_ATTENTION_STATUSES.has(o.status)) {
        needsAttention += 1;
      }
      if (o.status === 'ORDER_RECEIVED') {
        unassignedOrders += 1;
      }
      if (isReadyForAgentDispatch(o)) {
        readyForAgentDispatch += 1;
      }
      if (isReadyForBreederPayout(o)) {
        unsettledPayouts += 1;
      }
    }

    // Surface flagged/failed orders first, then newest active orders
    activeList.sort((a, b) => {
      const aFlagged = NEEDS_ATTENTION_STATUSES.has(a.status) ? 0 : 1;
      const bFlagged = NEEDS_ATTENTION_STATUSES.has(b.status) ? 0 : 1;
      if (aFlagged !== bFlagged) return aFlagged - bFlagged;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    let pendingVendors = 0;
    let certAlerts = 0;
    for (const v of vendors) {
      if (v.onboardingStatus === 'APPROVED') {
        const compliance = evaluateBreederCompliance(v);
        if (compliance.hasExpiredCert || compliance.hasExpiringSoonCert) {
          certAlerts += 1;
        }
      } else if (v.onboardingStatus === 'PENDING') {
        pendingVendors += 1;
      }
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          stats: {
            petsCount,
            availablePets,
            activeOrders: activeOrdersCount,
            awaitingPickup,
            needsAttention,
            unassignedOrders,
            readyForAgentDispatch,
            pendingVendors,
            certAlerts,
            unsettledPayouts,
          },
          activeOrders: activeList.slice(0, 6).map((o) => ({
            id: o.id,
            orderId: o.orderId,
            status: o.status,
            petId: o.petId,
            vendorId: o.vendorId,
            vendorAccepted: o.vendorAccepted,
            agentId: o.agentId,
            vendorPayoutStatus: o.vendorPayoutStatus,
            estimatedDeliveryTime: o.estimatedDeliveryTime,
            breedName: o.breed?.name || '—',
            ownerName: o.agent?.name || null,
          })),
        },
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (error: any) {
    console.error('[ADMIN_SUMMARY_ERROR]:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load admin summary' },
      { status: 500 }
    );
  }
}
