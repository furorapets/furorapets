import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { assertRole, rbacErrorResponse } from '@/lib/rbac';
import { getCurrentUser } from '@/lib/auth';
import { calculateAge } from '@/lib/age-calculator';
import { validatePetTransition } from '@/lib/state-machine';
import { logAudit } from '@/lib/audit';
import { PetStatus } from '@/types';
import { generatePetQr } from '@/lib/pet-qr';
import { verifyQrAccessToken } from '@/lib/qr-auth';

// GET /api/pets/[id] - Secured Pet Profile & QR Endpoint (requires role ownership or valid HMAC QR signature)
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await getCurrentUser(req);
    const { id } = params;
    const tokenParam = req.nextUrl?.searchParams?.get('t');

    const pet = await prisma.pet.findFirst({
      where: { OR: [{ id }, { petId: id }] },
      include: {
        category: true,
        breed: true,
        vendor: { select: { id: true, name: true, email: true } },
        order: {
          select: {
            id: true,
            orderId: true,
            status: true,
            customerId: true,
            agentId: true,
            customerName: true,
            customerContact: true,
            deliveryAddress: true,
            productOrPackage: true,
          },
        },
      },
    });

    if (!pet) {
      return NextResponse.json({ error: 'Pet not found' }, { status: 404 });
    }

    const hasValidPetToken = verifyQrAccessToken(tokenParam, [pet.id, pet.petId], 'PET');
    const hasValidOrderToken = pet.order
      ? verifyQrAccessToken(tokenParam, [pet.order.id, pet.order.orderId], 'RECORD')
      : false;
    const hasValidQrToken = hasValidPetToken || hasValidOrderToken;

    // Role-based visibility checks
    if (user?.role === 'VENDOR' && pet.vendorId !== user.id) {
      return NextResponse.json({ error: 'Vendor unauthorized to access this pet' }, { status: 403 });
    }

    if (user?.role === 'SALES' && pet.status !== 'AVAILABLE' && !hasValidQrToken) {
      return NextResponse.json({ error: 'Sales team can only access available inventory' }, { status: 403 });
    }

    if (pet.status !== 'AVAILABLE') {
      const isAuthorizedAssigned =
        user?.role === 'ADMIN' ||
        (user?.role === 'VENDOR' && pet.vendorId === user.id) ||
        (user?.role === 'CUSTOMER' && pet.order?.customerId === user.id) ||
        (user?.role === 'DELIVERY_AGENT' && pet.order?.agentId === user.id) ||
        hasValidQrToken;

      if (!isAuthorizedAssigned) {
        return NextResponse.json(
          { error: 'Access Restricted: This pet profile is locked to its authorized order/QR holder.' },
          { status: user ? 403 : 401 }
        );
      }
    } else if (!user && !hasValidQrToken) {
      return NextResponse.json(
        { error: 'Access Restricted: Valid Furora QR verification token or account sign-in is required.' },
        { status: 401 }
      );
    }

    const ageInfo = calculateAge(pet.dob);

    let photos: string[] = [];
    let videos: string[] = [];
    let fatherDocs: string[] = [];
    let motherDocs: string[] = [];
    let kciDocuments: string[] = [];
    try { photos = JSON.parse(pet.photos || '[]'); } catch (e) {}
    try { videos = JSON.parse(pet.videos || '[]'); } catch (e) {}
    try { fatherDocs = JSON.parse(pet.fatherDocs || '[]'); } catch (e) {}
    try { motherDocs = JSON.parse(pet.motherDocs || '[]'); } catch (e) {}
    try { kciDocuments = JSON.parse(pet.kciDocuments || '[]'); } catch (e) {}

    const host = req.headers.get('host');
    const proto = req.headers.get('x-forwarded-proto') || 'https';
    const baseUrl = host ? `${proto}://${host}` : undefined;
    const { qrCodeUrl, verificationUrl } = await generatePetQr(pet.petId, baseUrl);

    // Verified Public QR / Customer / Sales / Delivery Agent view (never exposes vendor details or raw customer PII)
    if (!user || user.role === 'CUSTOMER' || user.role === 'SALES' || user.role === 'DELIVERY_AGENT') {
      return NextResponse.json({
        success: true,
        data: {
          id: pet.id,
          petId: pet.petId,
          category: pet.category,
          breed: pet.breed,
          dob: pet.dob,
          age: ageInfo.formatted,
          sex: pet.sex,
          colour: pet.colour,
          microchipNumber: pet.microchipNumber,
          otherDetails: pet.otherDetails,
          photos,
          videos,
          fatherName: pet.fatherName,
          fatherPhoto: pet.fatherPhoto,
          fatherVideo: pet.fatherVideo,
          fatherDocs: user?.role === 'SALES' ? [] : fatherDocs,
          motherName: pet.motherName,
          motherPhoto: pet.motherPhoto,
          motherVideo: pet.motherVideo,
          motherDocs: user?.role === 'SALES' ? [] : motherDocs,
          kciRegistered: pet.kciRegistered,
          kciDocuments: user?.role === 'SALES' ? [] : kciDocuments,
          status: pet.status,
          qrCodeUrl: user?.role === 'DELIVERY_AGENT' ? null : qrCodeUrl,
          verificationUrl: user?.role === 'DELIVERY_AGENT' ? null : verificationUrl,
          qrVerified: true,
          issuer: 'Furora Pet Health & Provenance Authority',
        },
      });
    }

    // Admin / Vendor management view (Strictly redact customer info & QR codes for VENDOR role)
    if (user?.role === 'VENDOR') {
      const { order: _ord, ...safeVendorPet } = pet as any;
      const cappedPetStatus = ['READY_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED'].includes(pet.status)
        ? 'MEDICAL_APPROVED'
        : pet.status;
      return NextResponse.json({
        success: true,
        data: {
          ...safeVendorPet,
          status: cappedPetStatus,
          order: _ord
            ? {
                id: _ord.id,
                orderId: _ord.orderId,
                status: ['READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(_ord.status)
                  ? 'MEDICAL_APPROVED'
                  : _ord.status,
                productOrPackage: _ord.productOrPackage,
              }
            : null,
          photos,
          videos,
          fatherDocs,
          motherDocs,
          kciDocuments,
          age: ageInfo.formatted,
          qrCodeUrl: null,
          verificationUrl: null,
          qrVerified: false,
        },
      });
    }

    // Admin full management view
    return NextResponse.json({
      success: true,
      data: {
        ...pet,
        photos,
        videos,
        fatherDocs,
        motherDocs,
        kciDocuments,
        age: ageInfo.formatted,
        qrCodeUrl,
        verificationUrl,
        qrVerified: true,
      },
    });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}

// PUT /api/pets/[id] - Update pet profile or transition status (Admin or Vendor)
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await assertRole(req, ['ADMIN', 'VENDOR']);
    const { id } = params;
    const body = await req.json();

    const existingPet = await prisma.pet.findFirst({
      where: { OR: [{ id }, { petId: id }] },
      include: { order: true },
    });

    if (!existingPet) {
      return NextResponse.json({ error: 'Pet not found' }, { status: 404 });
    }

    // Vendor can only update own pets
    if (user.role === 'VENDOR' && existingPet.vendorId !== user.id) {
      return NextResponse.json({ error: 'Vendor unauthorized to modify this pet' }, { status: 403 });
    }

    // Guard: Vendor can edit AVAILABLE pets and RETURNED pets (when not linked to an active order).
    // Active assigned-order pets remain locked for immutability (swap via /vendor/orders Edit instead).
    const INACTIVE_ORDER_STATUSES = [
      'MEDICAL_FAILED',
      'INSPECTION_FAILED',
      'CANCELLED_REFUNDED',
      'VENDOR_REJECTED',
    ];
    const hasActiveOrder = Boolean(
      existingPet.order && !INACTIVE_ORDER_STATUSES.includes(existingPet.order.status)
    );
    if (user.role === 'VENDOR') {
      const canEditStatus =
        (existingPet.status === 'AVAILABLE' && !hasActiveOrder) ||
        (existingPet.status === 'RETURNED' && !hasActiveOrder);
      if (!canEditStatus) {
        return NextResponse.json(
          {
            error:
              'Cannot edit pet: This pet is assigned to an active order and is locked against modifications. To swap a wrong pet before pickup inspection, use Edit on Breeder Orders.',
          },
          { status: 403 }
        );
      }
    }

    const {
      status,
      colour,
      sex,
      dob,
      microchipNumber,
      otherDetails,
      photos,
      videos,
      fatherName,
      fatherPhoto,
      fatherVideo,
      fatherDocs,
      motherName,
      motherPhoto,
      motherVideo,
      motherDocs,
      kciRegistered,
      kciDocuments,
      reason,
      categoryId,
      breedId,
      inventoryOwner,
      vendorId,
    } = body;
    const updateData: any = {};

    if (colour) updateData.colour = colour;
    if (sex) updateData.sex = sex;
    if (dob) updateData.dob = new Date(dob);
    if (microchipNumber !== undefined) updateData.microchipNumber = microchipNumber ? String(microchipNumber).trim().toUpperCase() : null;
    if (otherDetails !== undefined) updateData.otherDetails = otherDetails;
    if (photos !== undefined) updateData.photos = Array.isArray(photos) ? JSON.stringify(photos) : photos;
    if (videos !== undefined) updateData.videos = Array.isArray(videos) ? JSON.stringify(videos) : videos;
    if (fatherName !== undefined) updateData.fatherName = fatherName;
    if (fatherPhoto !== undefined) updateData.fatherPhoto = fatherPhoto;
    if (fatherVideo !== undefined) updateData.fatherVideo = fatherVideo;
    if (fatherDocs !== undefined) updateData.fatherDocs = Array.isArray(fatherDocs) ? JSON.stringify(fatherDocs) : fatherDocs;
    if (motherName !== undefined) updateData.motherName = motherName;
    if (motherPhoto !== undefined) updateData.motherPhoto = motherPhoto;
    if (motherVideo !== undefined) updateData.motherVideo = motherVideo;
    if (motherDocs !== undefined) updateData.motherDocs = Array.isArray(motherDocs) ? JSON.stringify(motherDocs) : motherDocs;
    if (kciRegistered !== undefined) updateData.kciRegistered = Boolean(kciRegistered);
    if (kciDocuments !== undefined) updateData.kciDocuments = Array.isArray(kciDocuments) ? JSON.stringify(kciDocuments) : kciDocuments;

    // Admin can update category, breed, and ownership
    if (user.role === 'ADMIN') {
      if (categoryId) updateData.categoryId = categoryId;
      if (breedId) updateData.breedId = breedId;
      if (inventoryOwner) updateData.inventoryOwner = inventoryOwner;
      if (vendorId !== undefined) updateData.vendorId = vendorId || null;
    } else if (
      user.role === 'VENDOR' &&
      ((categoryId && categoryId !== existingPet.categoryId) ||
        (breedId && breedId !== existingPet.breedId))
    ) {
      const targetCategoryId = categoryId || existingPet.categoryId;
      const targetBreedId = breedId || existingPet.breedId;
      const vendorUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { assignedCategories: true },
      });
      let assignedIds: string[] = [];
      try {
        if (vendorUser?.assignedCategories) {
          const parsed = JSON.parse(vendorUser.assignedCategories);
          assignedIds = Array.isArray(parsed) ? parsed : [];
        }
      } catch {
        assignedIds = [];
      }
      if (assignedIds.length === 0 || !assignedIds.includes(targetCategoryId)) {
        return NextResponse.json(
          { error: 'You are not authorized to assign this pet to the selected category.' },
          { status: 403 }
        );
      }
      const nextBreed = await prisma.breed.findUnique({ where: { id: targetBreedId } });
      if (!nextBreed || nextBreed.categoryId !== targetCategoryId || !nextBreed.active) {
        return NextResponse.json(
          { error: 'Selected breed is inactive or does not belong to the chosen category.' },
          { status: 400 }
        );
      }
      updateData.categoryId = targetCategoryId;
      updateData.breedId = targetBreedId;
    }

    // Validate status transition if requested
    if (status && status !== existingPet.status) {
      validatePetTransition(
        existingPet.status as PetStatus,
        status as PetStatus,
        user.role === 'ADMIN'
      );
      updateData.status = status;

      // Log status transition audit
      await logAudit({
        userId: user.id,
        action: 'PET_STATUS_TRANSITION',
        fromState: existingPet.status,
        toState: status,
        metadata: { petId: existingPet.petId, reason: reason || 'Manual transition by operator' },
      });
    }

    if (Object.keys(updateData).some((k) => k !== 'status')) {
      await logAudit({
        userId: user.id,
        action: 'PET_UPDATED',
        fromState: existingPet.status,
        toState: updateData.status || existingPet.status,
        metadata: { petId: existingPet.petId, updatedFields: Object.keys(updateData) },
      });
    }

    const updated = await prisma.pet.update({
      where: { id: existingPet.id },
      data: updateData,
      include: { category: true, breed: true },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    if (error.name === 'InvalidStateTransitionError') {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return rbacErrorResponse(error);
  }
}

// DELETE /api/pets/[id] - Admin only: Permanently delete pet profile (with order safety check)
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await assertRole(req, ['ADMIN']);
    const { id } = params;

    const existingPet = await prisma.pet.findFirst({
      where: { OR: [{ id }, { petId: id }] },
      include: { order: true, medicalRecords: true, inspections: true, deliveryRecord: true },
    });

    if (!existingPet) {
      return NextResponse.json({ error: 'Pet not found' }, { status: 404 });
    }

    if (existingPet.order) {
      return NextResponse.json(
        { error: 'Cannot delete pet because it is linked to an existing order. Mark as UNAVAILABLE instead.' },
        { status: 400 }
      );
    }

    if (
      (existingPet.medicalRecords && existingPet.medicalRecords.length > 0) ||
      (existingPet.inspections && existingPet.inspections.length > 0) ||
      existingPet.deliveryRecord
    ) {
      return NextResponse.json(
        { error: 'Cannot delete pet because it has historical inspection, medical, or delivery records. Mark as UNAVAILABLE instead.' },
        { status: 400 }
      );
    }

    await prisma.pet.delete({ where: { id: existingPet.id } });

    await logAudit({
      userId: user.id,
      action: 'PET_DELETED',
      fromState: existingPet.status,
      toState: null,
      metadata: { petId: existingPet.petId },
    });

    return NextResponse.json({ success: true, message: 'Pet profile deleted successfully' });
  } catch (error) {
    return rbacErrorResponse(error);
  }
}
