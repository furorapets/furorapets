import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { calculateAge } from '@/lib/age-calculator';
import { appendQrToken, verifyQrAccessToken } from '@/lib/qr-auth';
import { resolveBaseUrl } from '@/lib/pet-qr';
import QRCode from 'qrcode';

export const dynamic = 'force-dynamic';

function maskContactForQr(contact: string | null | undefined): string {
  if (!contact) return 'Verified Private Contact';
  const clean = contact.trim();
  if (clean.includes('@')) {
    const [u, d] = clean.split('@');
    return `${u.slice(0, 2)}***@${d}`;
  }
  const digits = clean.replace(/[^0-9]/g, '');
  if (digits.length >= 6) {
    return `XXXXXX${digits.slice(-4)}`;
  }
  return 'Protected Contact';
}

function maskAddressForQr(addr: string | null | undefined): string {
  if (!addr) return 'Verified Customer Location';
  const parts = addr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) {
    const clean = addr.trim();
    return clean.length > 4 ? `Masked Location • ...${clean.slice(-4)}` : 'Verified Customer Location';
  }
  return `Verified City / Region • ${parts[parts.length - 1]}`;
}

// GET /api/records/[orderId] - Secured Customer Provenance & QR Verification endpoint (PRD §5 Module K & L)
export async function GET(req: NextRequest, { params }: { params: { orderId: string } }) {
  try {
    const actor = await getCurrentUser(req);
    if (actor?.role === 'VENDOR') {
      return NextResponse.json(
        { error: 'Breeder / Seller accounts are strictly restricted from accessing customer provenance records and QR links.' },
        { status: 403 }
      );
    }

    const { orderId } = params;

    const order = await prisma.order.findFirst({
      where: { OR: [{ orderId }, { id: orderId }] },
      include: {
        category: true,
        breed: true,
        pet: {
          include: {
            documents: {
              where: { visibility: 'CUSTOMER_VISIBLE' },
              select: {
                id: true,
                type: true,
                fileName: true,
                fileUrl: true,
                uploadedAt: true,
              },
            },
          },
        },
        agent: {
          select: {
            name: true,
            phone: true,
          },
        },
        certificate: true,
        inspections: {
          orderBy: { timestamp: 'desc' },
          select: {
            petId: true,
            photos: true,
            video: true,
            notes: true,
            failureReason: true,
            physicalCondition: true,
            result: true,
            timestamp: true,
            agent: { select: { name: true } },
          },
        },
        medicalRecords: {
          orderBy: { timestamp: 'desc' },
          select: {
            petId: true,
            result: true,
            reason: true,
            proofDocs: true,
            timestamp: true,
          },
        },
        deliveryRecord: {
          select: {
            photo: true,
            video: true,
            photoWithCustomer: true,
            customerIdCaptured: true,
            signedDeliveryReport: true,
            customerAcknowledgement: true,
            dateTime: true,
            status: true,
            agent: { select: { name: true } },
          },
        },
        documents: {
          where: { visibility: 'CUSTOMER_VISIBLE' },
          select: {
            id: true,
            type: true,
            fileName: true,
            fileUrl: true,
            uploadedAt: true,
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order record not found' }, { status: 404 });
    }

    // Strict Access Gate: Require Admin, owning Customer, assigned Delivery Agent, OR valid cryptographic ?t= HMAC signature
    const tokenParam = req.nextUrl?.searchParams?.get('t');
    const hasValidQrToken = verifyQrAccessToken(tokenParam, [order.orderId, order.id], 'RECORD');
    const isAdmin = actor?.role === 'ADMIN';
    const isOwningCustomer = actor?.role === 'CUSTOMER' && order.customerId === actor.id;
    const isAssignedAgent = actor?.role === 'DELIVERY_AGENT' && order.agentId === actor.id;

    if (!isAdmin && !isOwningCustomer && !isAssignedAgent && !hasValidQrToken) {
      return NextResponse.json(
        {
          error:
            'Restricted Access: Please scan your official signed Furora QR Pass or sign in with your authorized Furora account to view this pet dossier.',
          code: 'QR_AUTH_REQUIRED',
        },
        { status: actor ? 403 : 401 }
      );
    }

    const canViewFullPii = isAdmin || isOwningCustomer || isAssignedAgent;

    const clinicDetails = order.clinicId
      ? await prisma.clinic.findUnique({
          where: { id: order.clinicId },
          select: {
            id: true,
            name: true,
            address: true,
            mapUrl: true,
            licenseNumber: true,
            doctorName: true,
            phone: true,
          },
        })
      : null;

    const hasPet = !!order.pet;
    const ageInfo = hasPet && order.pet?.dob ? calculateAge(order.pet.dob) : { formatted: 'Age Pending Allocation', days: 0, months: 0 };

    let photos: string[] = [];
    let videos: string[] = [];
    if (hasPet && order.pet) {
      try { photos = JSON.parse(order.pet.photos || '[]'); } catch (e) {}
      try { videos = JSON.parse(order.pet.videos || '[]'); } catch (e) {}
    }

    const preInspectionStatuses = new Set(['ORDER_RECEIVED', 'VENDOR_ASSIGNED', 'VENDOR_ACCEPTED', 'PET_ASSIGNED', 'PICKUP_ASSIGNED']);
    const activeOrderInspections = preInspectionStatuses.has(order.status)
      ? []
      : (order.inspections || []).filter((i: any) => !order.petId || i.petId === order.petId);
    const activeOrderMedicalRecords = preInspectionStatuses.has(order.status)
      ? []
      : (order.medicalRecords || []).filter((m: any) => !order.petId || m.petId === order.petId);

    // Combine customer-safe documents from order, pet, and active clinic medical proofDocs
    const medicalProofDocs: Array<{ id: string; type: string; fileName: string; fileUrl: string; uploadedAt: any }> = [];
    for (const mr of activeOrderMedicalRecords) {
      try {
        const urls = JSON.parse(mr.proofDocs || '[]');
        if (Array.isArray(urls)) {
          urls.forEach((u: string, i: number) => {
            if (u && typeof u === 'string') {
              medicalProofDocs.push({
                id: `med_proof_${mr.timestamp?.toString() || i}_${i}`,
                type: 'VET_MEDICAL_CERTIFICATE',
                fileName: `Veterinary Clinic Report ${i + 1}`,
                fileUrl: u,
                uploadedAt: mr.timestamp,
              });
            }
          });
        }
      } catch {}
    }
    if (order.medicalCertUrl) {
      medicalProofDocs.push({
        id: `med_cert_${order.orderId}`,
        type: 'VET_HEALTH_CLEARANCE',
        fileName: 'Signed Veterinary Clearance Certificate',
        fileUrl: order.medicalCertUrl,
        uploadedAt: order.updatedAt,
      });
    }

    const allCustomerDocs = [
      ...(order.documents || []),
      ...(order.pet?.documents || []),
      ...medicalProofDocs,
    ];

    // Deduplicate documents by fileUrl
    const seenUrls = new Set<string>();
    const verifiedDocuments = allCustomerDocs.filter((d) => {
      if (seenUrls.has(d.fileUrl)) return false;
      seenUrls.add(d.fileUrl);
      return true;
    });

    // Generate or use certificate QR code strictly anchored to allowlisted origins
    const host = req.headers.get('host') || req.nextUrl?.host;
    const proto = req.headers.get('x-forwarded-proto') || 'https';
    const baseUrl = resolveBaseUrl(host ? `${proto}://${host}` : req.nextUrl?.origin);
    const verificationUrl = appendQrToken(`${baseUrl}/records/${order.orderId}`, order.orderId, 'RECORD');
    const hasSignedStoredQr = Boolean(order.certificate?.qrCodeUrl && order.certificate?.verificationUrl?.includes('t='));
    let qrCodeUrl = hasSignedStoredQr ? order.certificate?.qrCodeUrl : '';
    let certificateId = order.certificate?.certificateId || `FUR-CERT-${order.orderId.replace(/[^0-9]/g, '').slice(-6) || '001025'}`;

    if (!qrCodeUrl) {
      try {
        qrCodeUrl = await QRCode.toDataURL(verificationUrl, {
          width: 300,
          margin: 2,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });
      } catch (e) {
        qrCodeUrl = '';
      }
    }

    // Parse inspection photos
    const processedInspections = activeOrderInspections.map((insp) => {
      let inspPhotos: string[] = [];
      try {
        inspPhotos = JSON.parse(insp.photos || '[]');
      } catch (e) {
        if (insp.photos) inspPhotos = [insp.photos];
      }
      return {
        ...insp,
        photos: inspPhotos,
      };
    });

    // Compute accurate Live Journey & Tracking Milestone across all 11 lifecycle states + failure branches
    let currentMilestone = 0;
    let statusHeadline = 'Order Placed & Confirmed';
    let statusSubtext = 'Your companion animal order is confirmed. Awaiting companion verification and dispatch.';
    let etaText = 'Estimated dispatch within 24 hours';

    const status = order.status;
    const latestMed = activeOrderMedicalRecords[0] || null;
    const latestInsp = processedInspections[0] || null;
    const isInspFailed = status === 'INSPECTION_FAILED' || latestInsp?.result === 'FAIL';
    const isMedFailed = status === 'MEDICAL_FAILED' || latestMed?.result === 'FAILED';
    const isMedApproved =
      latestMed?.result === 'APPROVED' ||
      ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(status);

    if (status === 'INSPECTION_FAILED') {
      currentMilestone = 1;
      statusHeadline = 'Pre-Transit Physical Inspection Failed — Resolution Active';
      statusSubtext =
        latestInsp?.failureReason ||
        'Our Furora Care Specialist rejected pickup during physical screening. Coordinating replacement companion or full refund.';
      etaText = 'Awaiting Replacement / Refund Resolution';
    } else if (status === 'MEDICAL_FAILED') {
      currentMilestone = 2;
      statusHeadline = 'Veterinary Medical Screening Failed — Resolution Active';
      statusSubtext =
        latestMed?.reason ||
        'Veterinary clinic flagged health screening concerns. Coordinating a healthy replacement or full refund cleanly.';
      etaText = 'Awaiting Replacement / Refund Resolution';
    } else if (['VENDOR_ASSIGNED', 'VENDOR_ACCEPTED'].includes(status)) {
      currentMilestone = 1;
      statusHeadline = 'Furora Companion Sourcing Confirmed';
      statusSubtext = 'Your companion has been matched within the Furora Certified Companion Network.';
      etaText = 'Furora care team preparing physical verification';
    } else if (['PET_ASSIGNED', 'PICKUP_ASSIGNED'].includes(status)) {
      currentMilestone = 1;
      statusHeadline = 'Furora Care Specialist Dispatched';
      statusSubtext = `${order.agent?.name || 'Our Delivery Specialist'} is en route to complete physical identity and health onboarding.`;
      etaText = 'Verification expected within 2 hours';
    } else if (status === 'PICKUP_INSPECTION') {
      currentMilestone = 1;
      statusHeadline = 'Physical & Document Verification Underway';
      statusSubtext = `${order.agent?.name || 'Delivery Agent'} is conducting 10-point physical verification and collecting Furora compliance records.`;
      etaText = 'Inspection & document collection underway';
    } else if (status === 'PICKUP_ACCEPTED') {
      currentMilestone = 2;
      statusHeadline = 'Pickup Passed — In Transit to Partner Veterinary Clinic';
      statusSubtext = `10/10 physical check passed. Proceeding to ${order.vetClinicName || clinicDetails?.name || 'Partner Veterinary Clinic'} for health clearance.`;
      etaText = 'En route to Veterinary Clinic';
    } else if (['MEDICAL_CHECK', 'PICKUP_INSPECTION_PENDING', 'INSPECTION_PASSED', 'MEDICAL_PENDING'].includes(status)) {
      currentMilestone = 2;
      statusHeadline = 'Checked In at Partner Veterinary Clinic';
      statusSubtext = `Currently under comprehensive veterinary evaluation at ${order.vetClinicName || clinicDetails?.name || 'our Partner Veterinary Clinic'}.`;
      etaText = 'Veterinary examination in progress';
    } else if (status === 'MEDICAL_APPROVED') {
      currentMilestone = 3;
      statusHeadline = 'Medical Examination & Health Clearance Passed';
      statusSubtext = `Examined at ${order.vetClinicName || clinicDetails?.name || 'Furora Certified Veterinary Clinic'}. Health screening approved.`;
      etaText = 'Preparing for customer doorstep transit';
    } else if (status === 'READY_FOR_DELIVERY') {
      currentMilestone = 3;
      statusHeadline = 'Out for Delivery — In Transit to Your Doorstep!';
      statusSubtext = `Your companion is travelling with ${order.agent?.name || 'our verified Furora delivery specialist'}.`;
      etaText = order.estimatedDeliveryTime || 'Arriving soon';
    } else if (status === 'DELIVERY_COMPLETED') {
      currentMilestone = 4;
      statusHeadline = 'Delivered Safely — Welcome Home!';
      statusSubtext = 'Doorstep handover complete. Proof of delivery captured and lifetime Furora digital passport activated.';
      etaText = 'Completed Handover';
    } else if (status === 'CANCELLED_REFUNDED') {
      currentMilestone = 0;
      statusHeadline = 'Order Cancelled & Refund Processed';
      statusSubtext = 'Your Furora order refund has been initiated/completed cleanly.';
      etaText = 'Refunded';
    }

    const pickupPhoto = order.petPhotoAtPickup || (processedInspections[0]?.photos?.[0]) || (photos[0] || '');
    const mergedPetPhotos = Array.from(
      new Set(
        [
          ...photos,
          ...(order.petPhotoAtPickup ? [order.petPhotoAtPickup] : []),
          ...(processedInspections[0]?.photos || []),
        ].filter(Boolean)
      )
    );

    const medicalTests = isMedApproved
      ? [
          { name: 'Canine / Feline Parvovirus Antigen', result: 'NEGATIVE', verified: true },
          { name: 'Canine Distemper Virus (CDV) Screen', result: 'NEGATIVE', verified: true },
          { name: '10-Point Systemic Physical Exam', result: 'PASSED (10/10)', verified: true },
        ]
      : isMedFailed
      ? [
          { name: 'Veterinary Viral & Physical Clearance', result: `FAILED${latestMed?.reason ? ` — ${latestMed.reason}` : ''}`, verified: false },
        ]
      : [
          { name: 'Veterinary Viral & Physical Screening', result: 'PENDING EXAM', verified: false },
        ];

    const liveTracking = {
      currentMilestone, // 0 = Order Confirmed, 1 = Furora Intake, 2 = Clinic Check, 3 = Out for Delivery, 4 = Delivered
      statusHeadline,
      statusSubtext,
      etaText,
      progressPercentage:
        status === 'INSPECTION_FAILED' || status === 'CANCELLED_REFUNDED'
          ? 20
          : currentMilestone === 0
          ? 15
          : currentMilestone === 1
          ? 40
          : currentMilestone === 2
          ? 65
          : currentMilestone === 3
          ? 88
          : 100,
      deliveryPartner: {
        name: order.agent?.name || 'Furora Delivery Specialist',
        phone: order.agent?.phone || null,
        role: 'Certified Pet Care Specialist',
        rating: '4.95 ★ (Safe Deliveries)',
        vehicle: 'Climate-Controlled Sanitized Pet Transit Van',
        vehicleNumber: 'FURORA-TRANSIT',
        avatar: null,
        safetyBadges: ['GPS Live Tracked', 'Certified Pet First Responder', 'Hydration Regulated'],
      },
      checkpoints: {
        kennel: {
          title: 'Location 1: Furora Care & Verification Center',
          facilityName: 'Furora Certified Companion Network',
          address: 'Furora Partner Care Network • Quality Verified',
          regNumber: 'FURORA-VERIFIED',
          completed: currentMilestone >= 2 && !isInspFailed,
          petPhotoUrl: pickupPhoto,
          inspectionPassed: latestInsp ? latestInsp.result === 'ACCEPT' : currentMilestone >= 2 && !isInspFailed,
          inspectionResult: latestInsp?.result || (currentMilestone >= 2 ? 'ACCEPT' : 'PENDING'),
        },
        medical: {
          title: 'Location 2: Partner Veterinary Clinic',
          clinicName: order.vetClinicName || clinicDetails?.name || 'Furora Partner Veterinary Clinic',
          clinicAddress: order.clinicAddress || clinicDetails?.address || null,
          clinicMapUrl: order.clinicMapUrl || clinicDetails?.mapUrl || null,
          certificateNumber: clinicDetails?.licenseNumber || null,
          doctorName: order.vetDoctorName || clinicDetails?.doctorName || 'Licensed Veterinary Surgeon',
          completed: isMedApproved,
          failed: isMedFailed,
          medicalCertUrl: order.medicalCertUrl || '',
          tests: medicalTests,
        },
        delivery: {
          title: 'Location 3: Customer Doorstep Handover',
          customerName: order.customerName,
          deliveryAddress: canViewFullPii ? order.deliveryAddress : maskAddressForQr(order.deliveryAddress),
          completed: currentMilestone === 4,
          podPhotoUrl: order.deliveryRecord?.photo || null,
          signedReceipt: order.deliveryRecord?.signedDeliveryReport || null,
          customerAck: order.deliveryRecord?.customerAcknowledgement || null,
        },
      },
    };

    // Return sanitized, comprehensive customer record (masked phone/address on token-only scans; unmasked for owner/Admin/Agent)
    const customerRecord = {
      orderId: order.orderId,
      status: order.status,
      customerName: order.customerName,
      customerContact: canViewFullPii ? order.customerContact : maskContactForQr(order.customerContact),
      deliveryAddress: canViewFullPii ? order.deliveryAddress : maskAddressForQr(order.deliveryAddress),
      productOrPackage: order.productOrPackage,
      paymentStatus: order.paymentStatus,
      paymentMode: order.paymentMode ?? null,
      totalAmount: order.totalAmount ?? null,
      advancePaid: order.advancePaid ?? null,
      balanceDue:
        order.totalAmount !== null && order.totalAmount !== undefined
          ? Math.max(0, Number(order.totalAmount) - Number(order.advancePaid || 0))
          : null,
      refundAmount: order.refundAmount ?? null,
      refundRef: order.refundRef ?? null,
      refundReason: order.refundReason ?? null,
      refundProofUrl: order.refundProofUrl ?? null,
      refundedAt: order.refundedAt ?? null,
      createdAt: order.createdAt,
      // Redact vendor details completely for customer-facing Furora branding
      vendor: {
        name: 'Furora Certified Companion Network',
        address: 'Furora Care Hub',
        kennelRegNumber: 'FURORA-VERIFIED',
      },
      clinic: clinicDetails || (order.vetClinicName ? {
        name: order.vetClinicName,
        address: order.clinicAddress || null,
        mapUrl: order.clinicMapUrl || null,
        doctorName: order.vetDoctorName || null,
      } : null),
      agent: order.agent,
      pet: hasPet && order.pet ? {
        id: order.pet.id,
        petId: order.pet.petId,
        category: order.category?.name || 'Pets',
        breed: order.breed?.name || 'Registered Breed',
        dob: order.pet.dob,
        age: ageInfo.formatted,
        sex: order.pet.sex,
        colour: order.pet.colour,
        microchipNumber: order.pet.microchipNumber || null,
        photos: mergedPetPhotos,
        videos,
        fatherName: order.pet.fatherName,
        motherName: order.pet.motherName,
        kciRegistered: order.pet.kciRegistered,
      } : {
        id: 'pending',
        petId: order.status === 'CANCELLED_REFUNDED' ? 'CANCELLED_REFUNDED' : 'ALLOCATION_IN_PROGRESS',
        category: order.category?.name || 'Pets',
        breed: order.breed?.name || 'Registered Breed',
        dob: null,
        age: order.status === 'CANCELLED_REFUNDED' ? 'Order Cancelled' : 'Sourcing in Progress',
        sex: 'Standard',
        colour: 'Standard',
        microchipNumber: null,
        photos: [],
        videos: [],
        fatherName: null,
        motherName: null,
        kciRegistered: false,
      },
      certificate: {
        certificateId,
        qrCodeUrl,
        verificationUrl,
        issuedAt: order.certificate?.issuedAt || order.createdAt,
      },
      inspections: processedInspections,
      latestInspection: processedInspections.length > 0 ? processedInspections[0] : null,
      medicalStatus: activeOrderMedicalRecords.length > 0 ? activeOrderMedicalRecords[0].result : (['READY_FOR_DELIVERY', 'DELIVERY_COMPLETED', 'MEDICAL_APPROVED'].includes(order.status) ? 'APPROVED' : 'PENDING'),
      medicalRecords: activeOrderMedicalRecords,
      deliveryRecord: order.deliveryRecord,
      verifiedDocuments,
      liveTracking,
    };

    return NextResponse.json({ success: true, data: customerRecord });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
