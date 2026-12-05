import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

// PUT /api/documents/[id] - Admin Overwrite: Replace uploaded file URL, filename, type, or visibility
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const admin = await assertRole(req, ['ADMIN']);
    const { id } = params;
    const body = await req.json();

    const existing = await prisma.document.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Document not found' }, { status: 404 });
    }

    const { fileUrl, fileName, fileSize, type, visibility } = body;

    const validVisibilities = [
      'ADMIN_ONLY',
      'INTERNAL_FURORA',
      'VENDOR_VISIBLE',
      'CUSTOMER_VISIBLE',
      'DELIVERY_AGENT_VISIBLE',
    ];

    if (visibility !== undefined && !validVisibilities.includes(visibility)) {
      return NextResponse.json(
        { success: false, error: `visibility must be one of [${validVisibilities.join(', ')}]` },
        { status: 400 }
      );
    }

    const updated = await prisma.document.update({
      where: { id },
      data: {
        ...(fileUrl !== undefined && { fileUrl: String(fileUrl).trim() }),
        ...(fileName !== undefined && { fileName: String(fileName).trim() }),
        ...(fileSize !== undefined && { fileSize: fileSize ? Number(fileSize) : null }),
        ...(type !== undefined && { type: String(type).trim() }),
        ...(visibility !== undefined && { visibility }),
        uploadedById: admin.id,
        uploadedAt: new Date(),
      },
    });

    await logAudit({
      orderId: existing.orderId || null,
      userId: admin.id,
      action: 'DOCUMENT_OVERWRITTEN',
      fromState: existing.fileUrl,
      toState: updated.fileUrl,
      metadata: {
        documentId: updated.id,
        fileName: updated.fileName,
        type: updated.type,
        visibility: updated.visibility,
        petId: existing.petId,
      },
    });

    return NextResponse.json({
      success: true,
      data: updated,
      message: 'Document successfully overwritten by Admin',
    });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}

// DELETE /api/documents/[id] - Admin Overwrite: Remove mistaken document upload
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const admin = await assertRole(req, ['ADMIN']);
    const { id } = params;

    const existing = await prisma.document.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Document not found' }, { status: 404 });
    }

    await prisma.document.delete({ where: { id } });

    await logAudit({
      orderId: existing.orderId || null,
      userId: admin.id,
      action: 'DOCUMENT_DELETED',
      fromState: existing.fileUrl,
      toState: null,
      metadata: {
        documentId: existing.id,
        fileName: existing.fileName,
        type: existing.type,
        petId: existing.petId,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'Document deleted successfully',
    });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}
