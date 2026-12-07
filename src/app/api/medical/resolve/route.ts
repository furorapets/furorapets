import { NextRequest, NextResponse } from 'next/server';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { resolveMedicalFailure } from '@/lib/medical-service';

export const dynamic = 'force-dynamic';

// POST /api/medical/resolve - Admin only decision workflow after Medical Failure
export async function POST(req: NextRequest) {
  try {
    const admin = await assertRole(req, ['ADMIN']);
    const body = await req.json();

    const {
      orderId,
      decision,
      newPetId,
      newVendorId,
      newAgentId,
      procurementCost,
      refundAmount,
      refundRef,
      refundProofUrl,
      notes,
      forceRecovery,
    } = body;

    if (!orderId || !decision) {
      return NextResponse.json({ error: 'orderId and decision are required' }, { status: 400 });
    }

    const updatedOrder = await resolveMedicalFailure({
      orderId,
      adminId: admin.id,
      decision,
      newPetId,
      newVendorId,
      newAgentId,
      procurementCost: procurementCost !== undefined && procurementCost !== '' ? Number(procurementCost) : undefined,
      refundAmount: refundAmount !== undefined && refundAmount !== '' ? Number(refundAmount) : undefined,
      refundRef,
      refundProofUrl,
      notes,
      forceRecovery: Boolean(forceRecovery),
    });

    return NextResponse.json({ success: true, data: updatedOrder });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json({ error: error?.message || 'Failed to resolve order' }, { status: 400 });
  }
}
