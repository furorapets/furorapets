import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { evaluateBreederCompliance } from '@/lib/breeder-compliance';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/summary
 * Returns compact dashboard KPIs and the 6 most recent orders in a single lightweight pass
 * instead of loading full nested Order/Customer/Pet/Vendor payloads.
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

    const [petGroups, orders, vendors, customerUsers] = await Promise.all([
      prisma.pet.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      prisma.order.findMany({
        select: {
          id: true,
          orderId: true,
          customerId: true,
          customerName: true,
          customerContact: true,
          status: true,
          agentId: true,
          procurementCost: true,
          vendorPayoutStatus: true,
          createdAt: true,
          breed: { select: { name: true } },
          vendor: { select: { name: true } },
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
      prisma.user.findMany({
        where: { role: 'CUSTOMER' },
        select: { id: true },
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

    const customerUserIds = new Set(customerUsers.map((c) => c.id));
    const orphanCustomerKeys = new Set<string>();

    let activeOrders = 0;
    let completedOrders = 0;
    let unassignedOrders = 0;
    let readyForAgentDispatch = 0;
    let failedOrders = 0;
    let unsettledPayouts = 0;

    for (const o of orders) {
      if (!['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(o.status)) {
        activeOrders += 1;
      }
      if (o.status === 'DELIVERY_COMPLETED') {
        completedOrders += 1;
        if (Number(o.procurementCost || 0) > 0 && o.vendorPayoutStatus !== 'SETTLED') {
          unsettledPayouts += 1;
        }
      }
      if (o.status === 'ORDER_RECEIVED') {
        unassignedOrders += 1;
      }
      if (['PET_ASSIGNED', 'VENDOR_ACCEPTED'].includes(o.status) && !o.agentId) {
        readyForAgentDispatch += 1;
      }
      if (['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(o.status)) {
        failedOrders += 1;
      }
      if (!customerUserIds.has(o.customerId)) {
        const key = `${o.customerContact || o.customerName || o.id}`.toLowerCase().trim();
        orphanCustomerKeys.add(key);
      }
    }

    let approvedVendors = 0;
    let pendingVendors = 0;
    let certAlerts = 0;
    for (const v of vendors) {
      if (v.onboardingStatus === 'APPROVED') {
        approvedVendors += 1;
        const compliance = evaluateBreederCompliance(v);
        if (compliance.hasExpiredCert || compliance.hasExpiringSoonCert) {
          certAlerts += 1;
        }
      } else if (v.onboardingStatus === 'PENDING' || v.onboardingStatus === 'CHANGES_REQUESTED') {
        pendingVendors += 1;
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        stats: {
          petsCount,
          availablePets,
          ordersCount: orders.length,
          activeOrders,
          completedOrders,
          vendorsCount: vendors.length,
          approvedVendors,
          pendingVendors,
          customersCount: customerUsers.length + orphanCustomerKeys.size,
          unassignedOrders,
          readyForAgentDispatch,
          failedOrders,
          certAlerts,
          unsettledPayouts,
        },
        recentOrders: orders.slice(0, 6).map((o) => ({
          id: o.id,
          orderId: o.orderId,
          customerName: o.customerName,
          status: o.status,
          createdAt: o.createdAt,
          breed: o.breed,
          vendor: o.vendor,
        })),
      },
    });
  } catch (error: any) {
    console.error('[ADMIN_SUMMARY_ERROR]:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load admin summary' },
      { status: 500 }
    );
  }
}
