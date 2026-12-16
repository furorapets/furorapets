import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hashPassword } from '@/lib/password';
import { sendStaffAccountCreatedEmail } from '@/lib/email';

function parseDocs(raw: any) {
  if (!raw) return [];
  let arr = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr.filter((d) => d && typeof d.url === 'string' && d.url.trim());
}

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required' },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (currentUser.role !== 'ADMIN' && currentUser.id !== id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized to view another account profile' },
        { status: 403 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            agentOrders: true,
            vendorOrders: true,
            petsCreated: true,
            deliveryRecords: true,
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'User not found' },
        { status: 404 }
      );
    }

    // Never return raw password or tempPassword fields over API responses
    const { password: storedPw, tempPassword: _tempPw, ...safeUser } = user as any;
    return NextResponse.json({
      success: true,
      data: {
        ...safeUser,
        hasPassword: Boolean(storedPw),
        isPasswordEncrypted: Boolean(storedPw && String(storedPw).startsWith('scrypt$')),
        parsedStaffDocs: parseDocs((user as any).staffDocs),
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch user' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser || currentUser.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Only Furora Admins can update staff accounts or reset passwords' },
        { status: 403 }
      );
    }

    const { id } = await params;
    const body = await req.json();
    const {
      name,
      email,
      phone,
      address,
      role,
      username,
      password,
      assignedHub,
      twoFactorEnabled,
      staffDocs,
      sendCredentialsEmail,
    } = body;

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'User not found' },
        { status: 404 }
      );
    }

    // Single-Admin Policy Enforcement
    if (role === 'ADMIN' && existing.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Single-Admin Policy: Cannot promote non-admin accounts to Administrator.' },
        { status: 403 }
      );
    }
    if (existing.role === 'ADMIN' && role && role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'The Root Administrator role cannot be downgraded.' },
        { status: 400 }
      );
    }

    // Check email uniqueness if changed
    let cleanEmail: string | undefined;
    if (email !== undefined && email.trim() && email.trim().toLowerCase() !== existing.email.toLowerCase()) {
      cleanEmail = email.trim().toLowerCase();
      const emailTaken = await prisma.user.findUnique({ where: { email: cleanEmail } });
      if (emailTaken && emailTaken.id !== id) {
        return NextResponse.json(
          { success: false, error: `Email "${cleanEmail}" is already taken.` },
          { status: 400 }
        );
      }
    }

    // Check username uniqueness if changed
    if (username && username.trim().toLowerCase() !== existing.username) {
      const formattedUsername = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      const taken = await prisma.user.findUnique({ where: { username: formattedUsername } });
      if (taken && taken.id !== id) {
        return NextResponse.json(
          { success: false, error: `Username "${formattedUsername}" is already taken.` },
          { status: 400 }
        );
      }
    }

    const cleanPassword = password && password.trim() ? password.trim() : null;
    const passwordData = cleanPassword
      ? {
          password: await hashPassword(cleanPassword),
          tempPassword: null,
        }
      : {};

    const normalizedDocs = staffDocs !== undefined ? parseDocs(staffDocs) : undefined;

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(name && { name: name.trim() }),
        ...(cleanEmail && { email: cleanEmail }),
        ...(phone !== undefined && { phone: phone ? phone.trim() : null }),
        ...(address !== undefined && { address: address ? address.trim() : null }),
        ...(role && { role }),
        ...(username && { username: username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') }),
        ...(assignedHub !== undefined && { assignedHub: assignedHub ? assignedHub.trim() : null }),
        ...(typeof twoFactorEnabled === 'boolean' && { twoFactorEnabled }),
        ...(normalizedDocs !== undefined && { staffDocs: JSON.stringify(normalizedDocs) }),
        ...passwordData,
      },
    });

    // Record newly uploaded Admin staff docs into Document table
    if (normalizedDocs && normalizedDocs.length > 0) {
      const existingDocUrls = new Set(
        (
          await prisma.document.findMany({
            where: { fileUrl: { in: normalizedDocs.map((d: any) => d.url) } },
            select: { fileUrl: true },
          })
        ).map((d) => d.fileUrl)
      );
      for (const nd of normalizedDocs) {
        if (!existingDocUrls.has(nd.url)) {
          await prisma.document.create({
            data: {
              type: nd.category || 'STAFF_ACCOUNT_DOCUMENT',
              visibility: 'ADMIN_ONLY',
              fileName: nd.name || 'Staff Document',
              fileUrl: nd.url,
              uploadedById: currentUser.id,
            },
          });
        }
      }
    }

    // Record audit log
    await prisma.auditLog.create({
      data: {
        action: cleanPassword ? 'RESET_STAFF_PASSWORD' : 'UPDATE_USER_ACCOUNT',
        userId: currentUser.id,
        metadata: JSON.stringify({
          updatedUserId: updated.id,
          name: updated.name,
          email: updated.email,
          passwordChanged: Boolean(cleanPassword),
          twoFactorEnabled: updated.twoFactorEnabled,
        }),
      },
    });

    // Dispatch credential notification email whenever Admin resets password (or explicitly requests it)
    let emailSent = false;
    if (cleanPassword && sendCredentialsEmail !== false) {
      try {
        const res = await sendStaffAccountCreatedEmail({
          email: updated.email,
          name: updated.name,
          role: updated.role,
          password: cleanPassword,
          assignedHub: updated.assignedHub,
          twoFactorEnabled: updated.twoFactorEnabled,
          isPasswordReset: true,
        });
        emailSent = Boolean((res as any)?.success);
      } catch (emailErr: any) {
        console.error('[UPDATE_USER_EMAIL_ERROR]:', emailErr?.message);
      }
    }

    const { password: _pw, tempPassword: _tpw, ...safeUpdated } = updated as any;

    return NextResponse.json({
      success: true,
      emailSent,
      data: {
        ...safeUpdated,
        hasPassword: Boolean(updated.password),
        isPasswordEncrypted: Boolean(updated.password?.startsWith('scrypt$')),
        parsedStaffDocs: parseDocs((updated as any).staffDocs),
      },
      message: cleanPassword
        ? emailSent
          ? `Password updated, encrypted, and emailed to ${updated.email}.`
          : 'Staff password encrypted & reset by Admin.'
        : 'User updated successfully.',
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to update user' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser || currentUser.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'Only Furora Admins can remove staff accounts' },
        { status: 403 }
      );
    }

    const { id } = await params;

    // Prevent deleting default root admin
    if (id === 'usr_admin') {
      return NextResponse.json(
        { success: false, error: 'The primary system admin account cannot be deleted.' },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            agentOrders: true,
            vendorOrders: true,
            customerOrders: true,
            vendorPets: true,
            petsCreated: true,
            uploadedDocuments: true,
            inspectionRecords: true,
            deliveryRecords: true,
          },
        },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'User not found' },
        { status: 404 }
      );
    }

    const totalLinked =
      existing._count.agentOrders +
      existing._count.vendorOrders +
      existing._count.customerOrders +
      existing._count.vendorPets +
      existing._count.petsCreated +
      existing._count.uploadedDocuments +
      existing._count.inspectionRecords +
      existing._count.deliveryRecords;

    if (totalLinked > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete user with ${totalLinked} linked operational records (orders, pets, inspections, deliveries, or documents). Deactivate or reassign records first.`,
        },
        { status: 400 }
      );
    }

    await prisma.user.delete({ where: { id } });

    await prisma.auditLog.create({
      data: {
        action: 'DELETE_USER_ACCOUNT',
        userId: currentUser.id,
        metadata: JSON.stringify({
          deletedUserId: id,
          deletedUserName: existing.name,
          deletedUserRole: existing.role,
        }),
      },
    });

    return NextResponse.json({
      success: true,
      message: `Account ${existing.name} removed successfully.`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to delete user' },
      { status: 500 }
    );
  }
}
