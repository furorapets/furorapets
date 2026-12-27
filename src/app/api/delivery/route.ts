import { NextRequest, NextResponse } from 'next/server';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { submitDeliveryCompletion, overwriteDeliveryCompletion } from '@/lib/delivery-service';

export const dynamic = 'force-dynamic';

// POST /api/delivery - Agent submits proof of delivery report
export async function POST(req: NextRequest) {
  try {
    const agent = await assertRole(req, ['DELIVERY_AGENT', 'ADMIN']);
    const body = await req.json();

    const {
      orderId,
      photo,
      video,
      photoWithCustomer,
      customerIdCaptured,
      govIdType,
      signedDeliveryReport,
      customerAcknowledgement,
      deliveryOtp,
      balanceCollectedAmount,
      balancePaymentMethod,
      balancePaymentRef,
      balancePaymentProofUrl,
      balancePaymentProofName,
      extraDocuments,
    } = body;

    if (!orderId) {
      return NextResponse.json({ error: 'orderId is required' }, { status: 400 });
    }

    const res = await submitDeliveryCompletion({
      orderId,
      agentId: agent.id,
      photo,
      video,
      photoWithCustomer,
      customerIdCaptured,
      govIdType,
      signedDeliveryReport,
      customerAcknowledgement,
      deliveryOtp,
      balanceCollectedAmount,
      balancePaymentMethod,
      balancePaymentRef,
      balancePaymentProofUrl,
      balancePaymentProofName,
      extraDocuments: Array.isArray(extraDocuments) ? extraDocuments : undefined,
    });

    return NextResponse.json({ success: true, data: res }, { status: 201 });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to submit delivery handover' },
      { status: 400 }
    );
  }
}

// PUT /api/delivery - Admin Overwrite delivery POD photos, signed reports, and timestamps
export async function PUT(req: NextRequest) {
  try {
    const admin = await assertRole(req, ['ADMIN']);
    const body = await req.json();

    const {
      orderId,
      photo,
      video,
      photoWithCustomer,
      customerIdCaptured,
      signedDeliveryReport,
      customerAcknowledgement,
      dateTime,
      targetOrderStatus,
    } = body;

    if (!orderId) {
      return NextResponse.json({ success: false, error: 'orderId is required' }, { status: 400 });
    }

    const res = await overwriteDeliveryCompletion({
      orderId,
      actorId: admin.id,
      photo,
      video,
      photoWithCustomer,
      customerIdCaptured,
      signedDeliveryReport,
      customerAcknowledgement,
      dateTime,
      targetOrderStatus,
    });

    return NextResponse.json({
      success: true,
      data: res,
      message: 'Delivery Proof of Delivery (POD) overwritten by Admin',
    });
  } catch (error: any) {
    if (error?.name === 'UnauthorizedError' || error?.name === 'ForbiddenError') {
      return rbacErrorResponse(error);
    }
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to overwrite delivery record' },
      { status: 400 }
    );
  }
}
