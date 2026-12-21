import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { rbacErrorResponse } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

function formatMonthKey(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return 'UNKNOWN';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  })
    .format(d)
    .slice(0, 7); // YYYY-MM
}

function formatMonthLabel(monthKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// GET /api/agents/[id] - Complete delivery agent statement, month-wise stats & trip history
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const actor = await getCurrentUser(req);
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { id } = params;
    if (actor.role !== 'ADMIN' && !(actor.role === 'DELIVERY_AGENT' && actor.id === id)) {
      return NextResponse.json({ error: 'Unauthorized to access delivery agent history' }, { status: 403 });
    }

    const agent = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        address: true,
        assignedHub: true,
        twoFactorEnabled: true,
        staffDocs: true,
        createdAt: true,
      },
    });

    if (!agent || agent.role !== 'DELIVERY_AGENT') {
      return NextResponse.json({ error: 'Delivery agent not found' }, { status: 404 });
    }

    const url = new URL(req.url);
    const monthFilter = url.searchParams.get('month'); // Optional YYYY-MM

    const allOrders = await prisma.order.findMany({
      where: {
        OR: [
          { agentId: id },
          { inspections: { some: { agentId: id } } },
          { deliveryRecord: { agentId: id } },
        ],
      },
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
            microchipNumber: true,
            photos: true,
          },
        },
        vendor: {
          select: {
            id: true,
            name: true,
            phone: true,
            address: true,
          },
        },
        inspections: {
          orderBy: { timestamp: 'desc' },
          select: {
            id: true,
            agentId: true,
            result: true,
            failureReason: true,
            physicalCondition: true,
            notes: true,
            timestamp: true,
          },
        },
        medicalRecords: {
          orderBy: { timestamp: 'desc' },
          select: {
            id: true,
            result: true,
            reason: true,
            timestamp: true,
          },
        },
        deliveryRecord: {
          select: {
            id: true,
            agentId: true,
            photo: true,
            photoWithCustomer: true,
            signedDeliveryReport: true,
            dateTime: true,
            status: true,
          },
        },
        auditLogs: {
          orderBy: { timestamp: 'desc' },
          take: 15,
          select: {
            id: true,
            action: true,
            fromState: true,
            toState: true,
            timestamp: true,
            metadata: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Summarize and enrich every trip for clear Delivered / Failed / Re-delivered analytics
    const monthMap = new Map<
      string,
      {
        month: string;
        label: string;
        total: number;
        delivered: number;
        pickupFailed: number;
        medicalFailed: number;
        failedThenRedelivered: number;
        cancelled: number;
        inProgress: number;
      }
    >();

    const summary = {
      totalTrips: allOrders.length,
      deliveredCount: 0,
      pickupFailedCount: 0,
      medicalFailedCount: 0,
      failedThenRedeliveredCount: 0,
      cancelledRefundedCount: 0,
      inProgressCount: 0,
    };

    const enrichedOrders = allOrders.map((o: any) => {
      const hasMedicalFailure =
        o.status === 'MEDICAL_FAILED' ||
        (Array.isArray(o.medicalRecords) && o.medicalRecords.some((m: any) => m.result === 'FAILED'));
      const hasPickupFailure =
        o.status === 'INSPECTION_FAILED' ||
        (Array.isArray(o.inspections) && o.inspections.some((ins: any) => ins.result === 'FAIL'));
      const wasPreviouslyFailed = hasMedicalFailure || hasPickupFailure;
      const isDelivered = o.status === 'DELIVERY_COMPLETED';
      const isFailedThenRedelivered = isDelivered && wasPreviouslyFailed;

      const eventDate = o.deliveryRecord?.dateTime || o.updatedAt || o.createdAt;
      const monthKey = formatMonthKey(eventDate);

      if (!monthMap.has(monthKey)) {
        monthMap.set(monthKey, {
          month: monthKey,
          label: formatMonthLabel(monthKey),
          total: 0,
          delivered: 0,
          pickupFailed: 0,
          medicalFailed: 0,
          failedThenRedelivered: 0,
          cancelled: 0,
          inProgress: 0,
        });
      }
      const mBucket = monthMap.get(monthKey)!;
      mBucket.total += 1;

      if (isDelivered) {
        summary.deliveredCount += 1;
        mBucket.delivered += 1;
        if (isFailedThenRedelivered) {
          summary.failedThenRedeliveredCount += 1;
          mBucket.failedThenRedelivered += 1;
        }
      } else if (o.status === 'INSPECTION_FAILED') {
        summary.pickupFailedCount += 1;
        mBucket.pickupFailed += 1;
      } else if (o.status === 'MEDICAL_FAILED') {
        summary.medicalFailedCount += 1;
        mBucket.medicalFailed += 1;
      } else if (o.status === 'CANCELLED_REFUNDED') {
        summary.cancelledRefundedCount += 1;
        mBucket.cancelled += 1;
      } else {
        summary.inProgressCount += 1;
        mBucket.inProgress += 1;
      }

      const latestFailReason =
        o.medicalRecords?.find((m: any) => m.result === 'FAILED')?.reason ||
        o.inspections?.find((ins: any) => ins.result === 'FAIL')?.failureReason ||
        null;

      // Redact Admin wholesale payout data & sensitive hashes for non-Admin
      const {
        procurementCost,
        vendorPayoutStatus,
        vendorPayoutRef,
        vendorPayoutAt,
        vendorPayoutNotes,
        vendorPayoutProofUrl,
        deliveryOtpHash: _otpHash,
        ...safeRest
      } = o;

      return {
        ...(actor.role === 'ADMIN'
          ? { ...safeRest, procurementCost, vendorPayoutStatus, vendorPayoutRef, vendorPayoutAt, vendorPayoutProofUrl }
          : safeRest),
        monthKey,
        hasMedicalFailure,
        hasPickupFailure,
        wasPreviouslyFailed,
        isFailedThenRedelivered,
        latestFailReason,
        currentlyAssignedToMe: o.agentId === id,
      };
    });

    const filteredOrders =
      monthFilter && monthFilter !== 'ALL'
        ? enrichedOrders.filter((o: any) => o.monthKey === monthFilter)
        : enrichedOrders;

    const monthSummary = Array.from(monthMap.values()).sort((a, b) => b.month.localeCompare(a.month));

    let parsedDocs: any[] = [];
    try {
      parsedDocs = agent.staffDocs ? JSON.parse(agent.staffDocs) : [];
    } catch {
      parsedDocs = [];
    }

    return NextResponse.json({
      success: true,
      data: {
        agent: {
          ...agent,
          staffDocs: parsedDocs,
        },
        summary,
        monthSummary,
        orders: filteredOrders,
      },
    });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}
