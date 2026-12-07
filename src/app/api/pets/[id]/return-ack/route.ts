import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { logAudit } from '@/lib/audit';
import { notifyAdminAndBreederStage } from '@/lib/breeder-compliance';
import { sendEmail } from '@/lib/email';

export const dynamic = 'force-dynamic';

/**
 * POST /api/pets/[id]/return-ack
 * Confirms that a medically/inspection-failed pet physically returned to the Breeder/Seller area.
 * Allowed for ADMIN, DELIVERY_AGENT, or owning VENDOR (reset allowed for ADMIN only).
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const actor = await assertRole(req, ['ADMIN', 'DELIVERY_AGENT', 'VENDOR']);
    const { id } = params;
    const body = await req.json().catch(() => ({}));
    const action = body.action === 'RESET' ? 'RESET' : 'CONFIRM_RETURN';
    const notes = body.notes ? String(body.notes).trim() : null;

    const pet = await prisma.pet.findFirst({
      where: { OR: [{ id }, { petId: id }] },
      include: {
        breed: { select: { name: true } },
        order: { select: { id: true, orderId: true, agentId: true, procurementCost: true, vetClinicName: true } },
        vendor: { select: { id: true, name: true, email: true } },
      },
    });

    if (!pet) {
      return NextResponse.json({ success: false, error: 'Pet not found' }, { status: 404 });
    }

    if (actor.role === 'VENDOR' && pet.vendorId !== actor.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Pet does not belong to your breeder inventory' },
        { status: 403 }
      );
    }
    if (actor.role === 'DELIVERY_AGENT' && pet.order?.agentId !== actor.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Order associated with this pet is not assigned to your delivery account' },
        { status: 403 }
      );
    }

    if (action === 'RESET') {
      if (actor.role !== 'ADMIN') {
        return NextResponse.json({ success: false, error: 'Only Admin can reset return confirmation' }, { status: 403 });
      }
      const updated = await prisma.pet.update({
        where: { id: pet.id },
        data: {
          returnConfirmedAt: null,
          returnConfirmedBy: null,
          returnNotes: notes || null,
        },
      });
      await logAudit({
        orderId: pet.order?.id || null,
        userId: actor.id,
        action: 'PET_RETURN_CONFIRMATION_RESET',
        fromState: 'RETURNED',
        toState: pet.status,
        metadata: { petId: pet.petId, notes },
      });
      if (pet.order?.agentId) {
        const agentUser = await prisma.user.findUnique({
          where: { id: pet.order.agentId },
          select: { email: true, name: true },
        });
        if (agentUser?.email) {
          await sendEmail({
            to: agentUser.email,
            subject: `[Furora Ops] Return Confirmation Reset for ${pet.petId}`,
            html: `<p>Hi ${agentUser.name},</p><p>Admin HQ has reset the physical breeder return confirmation for Pet <strong>${pet.petId}</strong>${pet.order?.orderId ? ` (Order <strong>${pet.order.orderId}</strong>)` : ''}.</p><p>Reason / Notes: ${notes || 'Re-verification requested by HQ Admin'}</p>`,
          }).catch(() => {});
        }
      }
      return NextResponse.json({ success: true, data: updated, message: 'Pet return confirmation reset.' });
    }

    if (pet.status !== 'RETURNED' && actor.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: `Pet ${pet.petId} is currently '${pet.status}' (only failed/returned pets can be marked returned).` },
        { status: 400 }
      );
    }

    const updated = await prisma.pet.update({
      where: { id: pet.id },
      data: {
        status: 'RETURNED',
        returnConfirmedAt: new Date(),
        returnConfirmedBy: `${actor.name} (${actor.role === 'VENDOR' ? 'Breeder' : actor.role})`,
        returnNotes: notes || 'Failed pet physically returned to breeder kennel facility.',
      },
    });

    await logAudit({
      orderId: pet.order?.id || null,
      userId: actor.id,
      action: 'PET_RETURNED_TO_BREEDER',
      fromState: pet.status,
      toState: 'RETURNED',
      metadata: {
        petId: pet.petId,
        confirmedBy: actor.name,
        role: actor.role,
        notes: updated.returnNotes,
      },
    });

    if (pet.vendorId) {
      await notifyAdminAndBreederStage({
        orderId: pet.order?.orderId || pet.petId,
        stageTitle: 'Failed Pet Physically Returned to Breeder Area',
        stageBadge: 'RETURNED TO BREEDER',
        accentColor: 'amber',
        breedName: pet.breed?.name || 'Companion Animal',
        vendorId: pet.vendorId,
        petIdLabel: pet.petId,
        microchipNumber: pet.microchipNumber || null,
        clinicName: pet.order?.vetClinicName || null,
        notes: `Confirmed by ${actor.name}: ${updated.returnNotes}`,
      });
    }

    return NextResponse.json({
      success: true,
      data: updated,
      message: `Return confirmed for ${pet.petId} at breeder facility.`,
    });
  } catch (error: any) {
    return rbacErrorResponse(error);
  }
}
