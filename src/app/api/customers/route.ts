import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { getRealEmail } from '@/lib/email-utils';

export const dynamic = 'force-dynamic';

function safeJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch {
    return [];
  }
}

interface CollectedDocItem {
  stage: 'PET_MEDIA' | 'KENNEL_PICKUP' | 'VET_CLINIC' | 'DELIVERY_POD' | 'REFUND' | 'OTHER';
  label: string;
  url: string;
  visibility?: string;
  timestamp?: string | Date | null;
}

/**
 * Aggregates EVERY collected document & media file from start to end of an order's lifecycle
 * so Admin has a single end-to-end audit dossier.
 */
function collectEndToEndDocuments(ord: any): CollectedDocItem[] {
  const items: CollectedDocItem[] = [];
  const seen = new Set<string>();
  const addItem = (item: CollectedDocItem) => {
    const u = (item.url || '').trim();
    if (!u || seen.has(u)) return;
    seen.add(u);
    items.push({ ...item, url: u });
  };

  // 1. Pet Media & Pedigree
  if (ord.pet) {
    safeJsonArray(ord.pet.photos).forEach((url, idx) =>
      addItem({ stage: 'PET_MEDIA', label: `Pet Profile Photo ${idx + 1}`, url, timestamp: ord.pet.createdAt })
    );
    safeJsonArray(ord.pet.videos).forEach((url, idx) =>
      addItem({ stage: 'PET_MEDIA', label: `Pet Profile Video ${idx + 1}`, url, timestamp: ord.pet.createdAt })
    );
    if (ord.pet.fatherPhoto) {
      addItem({ stage: 'PET_MEDIA', label: 'Sire (Father) Photo', url: ord.pet.fatherPhoto, timestamp: ord.pet.createdAt });
    }
    if (ord.pet.motherPhoto) {
      addItem({ stage: 'PET_MEDIA', label: 'Dam (Mother) Photo', url: ord.pet.motherPhoto, timestamp: ord.pet.createdAt });
    }
    safeJsonArray(ord.pet.fatherDocs).forEach((url, idx) =>
      addItem({ stage: 'PET_MEDIA', label: `Sire Pedigree Doc ${idx + 1}`, url, timestamp: ord.pet.createdAt })
    );
    safeJsonArray(ord.pet.motherDocs).forEach((url, idx) =>
      addItem({ stage: 'PET_MEDIA', label: `Dam Pedigree Doc ${idx + 1}`, url, timestamp: ord.pet.createdAt })
    );
    safeJsonArray(ord.pet.kciDocuments).forEach((url, idx) =>
      addItem({ stage: 'PET_MEDIA', label: `KCI Certificate ${idx + 1}`, url, timestamp: ord.pet.createdAt })
    );
  }

  // 2. Kennel Pickup & Inspections
  if (ord.petPhotoAtPickup) {
    addItem({ stage: 'KENNEL_PICKUP', label: 'Kennel Pickup Verification Photo', url: ord.petPhotoAtPickup, timestamp: ord.updatedAt });
  }
  for (const insp of ord.inspections || []) {
    safeJsonArray(insp.photos).forEach((url, idx) =>
      addItem({ stage: 'KENNEL_PICKUP', label: `Pickup Inspection Photo ${idx + 1} (${insp.result})`, url, timestamp: insp.timestamp })
    );
    if (insp.video) {
      addItem({ stage: 'KENNEL_PICKUP', label: 'Pickup Inspection Video', url: insp.video, timestamp: insp.timestamp });
    }
  }

  // 3. Vet Clinic Medical Documents
  if (ord.medicalCertUrl) {
    addItem({ stage: 'VET_CLINIC', label: 'Primary Vet Health Clearance Certificate', url: ord.medicalCertUrl, timestamp: ord.updatedAt });
  }
  for (const mr of ord.medicalRecords || []) {
    safeJsonArray(mr.proofDocs).forEach((url, idx) =>
      addItem({ stage: 'VET_CLINIC', label: `Clinic Report / Test Proof ${idx + 1} (${mr.result})`, url, timestamp: mr.timestamp })
    );
  }

  // 4. Delivery Handover Proof of Delivery
  if (ord.deliveryRecord) {
    if (ord.deliveryRecord.photo) {
      addItem({ stage: 'DELIVERY_POD', label: 'Delivery Handover Photo (POD)', url: ord.deliveryRecord.photo, timestamp: ord.deliveryRecord.dateTime });
    }
    if (ord.deliveryRecord.photoWithCustomer) {
      addItem({ stage: 'DELIVERY_POD', label: 'Customer Handover Photo', url: ord.deliveryRecord.photoWithCustomer, timestamp: ord.deliveryRecord.dateTime });
    }
    if (ord.deliveryRecord.video) {
      addItem({ stage: 'DELIVERY_POD', label: 'Delivery Handover Video', url: ord.deliveryRecord.video, timestamp: ord.deliveryRecord.dateTime });
    }
    if (ord.deliveryRecord.customerIdCaptured && ord.deliveryRecord.customerIdCaptured.startsWith('http')) {
      addItem({ stage: 'DELIVERY_POD', label: 'Customer ID Capture', url: ord.deliveryRecord.customerIdCaptured, timestamp: ord.deliveryRecord.dateTime });
    }
  }

  // 5. All Attached Order & Pet Document Vault Rows
  const combinedVaultDocs = [...(ord.documents || []), ...(ord.pet?.documents || [])];
  for (const d of combinedVaultDocs) {
    const t = String(d.type || '').toUpperCase();
    let stage: CollectedDocItem['stage'] = 'OTHER';
    if (t.includes('MEDICAL') || t.includes('VET') || t.includes('VACCIN') || t.includes('TEST')) stage = 'VET_CLINIC';
    else if (t.includes('PICKUP') || t.includes('KENNEL') || t.includes('DEWORM')) stage = 'KENNEL_PICKUP';
    else if (t.includes('DELIVERY') || t.includes('POD')) stage = 'DELIVERY_POD';
    else if (t.includes('REFUND')) stage = 'REFUND';
    addItem({
      stage,
      label: d.fileName || d.type,
      url: d.fileUrl,
      visibility: d.visibility,
      timestamp: d.uploadedAt,
    });
  }

  // 6. Refund Proof
  if (ord.refundProofUrl) {
    addItem({ stage: 'REFUND', label: 'Customer Refund Payment Proof', url: ord.refundProofUrl, visibility: 'ADMIN_ONLY', timestamp: ord.refundedAt });
  }

  return items;
}

/**
 * GET /api/customers
 * Returns unified Customer Buyer profiles + complete end-to-end Admin Audit order metadata.
 * Also synthesizes profiles for any legacy orders whose customerId pointed to Admin/Staff so zero orders vanish.
 */
export async function GET(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser || !['ADMIN', 'SALES'].includes(currentUser.role)) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Admin or Sales access required' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get('q')?.trim().toLowerCase() || '';

    const orderInclude = {
      category: { select: { id: true, name: true } },
      breed: { select: { id: true, name: true } },
      pet: {
        include: {
          documents: {
            orderBy: { uploadedAt: 'desc' as const },
          },
        },
      },
      vendor: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          address: true,
          mapUrl: true,
          secondaryAddress: true,
          secondaryMapUrl: true,
          kennelRegNumber: true,
        },
      },
      agent: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          assignedHub: true,
        },
      },
      documents: {
        orderBy: { uploadedAt: 'desc' as const },
      },
      inspections: {
        orderBy: { timestamp: 'desc' as const },
        include: {
          agent: { select: { id: true, name: true, phone: true } },
        },
      },
      medicalRecords: {
        orderBy: { timestamp: 'desc' as const },
      },
      deliveryRecord: {
        include: {
          agent: { select: { id: true, name: true, phone: true } },
        },
      },
      certificate: true,
      auditLogs: {
        orderBy: { timestamp: 'desc' as const },
        take: 15,
        include: {
          user: { select: { id: true, name: true, role: true, email: true } },
        },
      },
    };

    const [customerUsers, allOrders, clinics] = await Promise.all([
      prisma.user.findMany({
        where: { role: 'CUSTOMER' },
        select: {
          id: true,
          email: true,
          username: true,
          name: true,
          role: true,
          phone: true,
          address: true,
          assignedHub: true,
          staffDocs: true,
          twoFactorEnabled: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        include: orderInclude,
      }),
      prisma.clinic.findMany(),
    ]);

    const clinicById = new Map<string, any>(clinics.map((c) => [c.id, c]));

    const enrichOrder = (o: any) => {
      const resolvedClinic = o.clinicId ? clinicById.get(o.clinicId) || null : null;
      const allDocuments = collectEndToEndDocuments(o);
      const createdLog = (o.auditLogs || []).find((a: any) => a.action === 'ORDER_CREATED');
      const creatorName =
        o.createdByName ||
        createdLog?.user?.name ||
        (o.orderSource === 'WOOCOMMERCE'
          ? 'WooCommerce Store'
          : o.orderSource === 'DIRECT_SALES_ENQUIRY'
          ? 'Furora Sales Team'
          : 'System / Direct Web');
      const creatorRole =
        o.createdByRole ||
        createdLog?.user?.role ||
        (o.orderSource === 'WOOCOMMERCE'
          ? 'WOOCOMMERCE'
          : o.orderSource === 'DIRECT_SALES_ENQUIRY'
          ? 'SALES'
          : 'WEBSITE');

      const baseOrder = {
        ...o,
        creatorInfo: {
          id: o.createdById || createdLog?.user?.id || null,
          name: creatorName,
          role: creatorRole,
          source: o.orderSource || 'WEBSITE',
          createdAt: o.createdAt,
        },
        clinicInfo: resolvedClinic
          ? {
              id: resolvedClinic.id,
              name: resolvedClinic.name,
              address: resolvedClinic.address,
              mapUrl: resolvedClinic.mapUrl,
              certificateNumber: resolvedClinic.licenseNumber || null,
              licenseNumber: resolvedClinic.licenseNumber || null,
              phone: resolvedClinic.phone || null,
              doctorName: o.vetDoctorName || resolvedClinic.doctorName || null,
            }
          : o.vetClinicName || o.clinicAddress
          ? {
              id: o.clinicId || null,
              name: o.vetClinicName || 'Partner Veterinary Clinic',
              address: o.clinicAddress || null,
              mapUrl: o.clinicMapUrl || null,
              certificateNumber: null,
              phone: null,
              doctorName: o.vetDoctorName || null,
            }
          : null,
        allDocuments,
      };

      // Redact vendor financial/identity and internal admin docs if SALES queries this endpoint
      if (currentUser.role === 'SALES') {
        const {
          vendor: _v,
          vendorId: _vid,
          procurementCost: _pc,
          vendorPayoutStatus: _vps,
          vendorPayoutRef: _vpr,
          vendorPayoutAt: _vpa,
          vendorPayoutNotes: _vpn,
          vendorPayoutProofUrl: _vppu,
          allDocuments: _allDocs,
          ...salesSafe
        } = baseOrder;
        return {
          ...salesSafe,
          allDocuments: Array.isArray(_allDocs)
            ? _allDocs.filter((d: any) => !d.visibility || d.visibility === 'CUSTOMER_VISIBLE')
            : [],
        };
      }
      return baseOrder;
    };

    const ordersByCustomerId = new Map<string, any[]>();
    const orphanOrdersByKey = new Map<string, { profile: any; orders: any[] }>();
    const customerIds = new Set(customerUsers.map((c) => c.id));

    for (const rawOrd of allOrders) {
      const ord = enrichOrder(rawOrd);
      if (customerIds.has(rawOrd.customerId)) {
        const list = ordersByCustomerId.get(rawOrd.customerId) || [];
        list.push(ord);
        ordersByCustomerId.set(rawOrd.customerId, list);
      } else {
        const key = `${rawOrd.customerContact || rawOrd.customerName || rawOrd.id}`.toLowerCase().trim();
        const existingBucket = orphanOrdersByKey.get(key);
        if (existingBucket) {
          existingBucket.orders.push(ord);
        } else {
          orphanOrdersByKey.set(key, {
            profile: {
              id: `derived_${rawOrd.orderId}`,
              name: rawOrd.customerName,
              email: getRealEmail(rawOrd.customerEmail) || getRealEmail(rawOrd.customerContact) || '',
              phone: rawOrd.customerContact,
              address: rawOrd.deliveryAddress,
              role: 'CUSTOMER',
              createdAt: rawOrd.createdAt,
              isDerivedProfile: true,
            },
            orders: [ord],
          });
        }
      }
    }

    const buildCustomerRow = (userObj: any, custOrders: any[]) => {
      const { password: _pw, tempPassword: _tpw, ...safeUser } = userObj;
      safeUser.email = getRealEmail(safeUser.email) || '';
      const cleanedOrders = custOrders.map((o) => ({
        ...o,
        customerEmail: getRealEmail(o.customerEmail),
      }));
      const totalSpend = cleanedOrders.reduce(
        (sum, o) => sum + (o.paymentStatus !== 'REFUNDED' ? Number(o.advancePaid || 0) : 0),
        0
      );
      const activeOrders = cleanedOrders.filter(
        (o) => !['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'].includes(o.status)
      );
      const failedOrders = cleanedOrders.filter((o) =>
        ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(o.status)
      );
      return {
        ...safeUser,
        customerOrders: cleanedOrders,
        _count: { customerOrders: cleanedOrders.length },
        summary: {
          totalOrders: cleanedOrders.length,
          activeOrdersCount: activeOrders.length,
          deliveredOrdersCount: cleanedOrders.filter((o) => o.status === 'DELIVERY_COMPLETED').length,
          refundedOrdersCount: cleanedOrders.filter((o) => o.status === 'CANCELLED_REFUNDED' || o.paymentStatus === 'REFUNDED').length,
          failedOrdersCount: failedOrders.length,
          isActiveBuyer: activeOrders.length > 0,
          totalSpend,
        },
      };
    };

    let combinedCustomers = customerUsers.map((c) =>
      buildCustomerRow(c, ordersByCustomerId.get(c.id) || [])
    );

    orphanOrdersByKey.forEach((bucket) => {
      combinedCustomers.push(buildCustomerRow(bucket.profile, bucket.orders));
    });

    // Apply optional text search
    if (search) {
      combinedCustomers = combinedCustomers.filter((c) => {
        const matchBasic =
          c.name?.toLowerCase().includes(search) ||
          c.email?.toLowerCase().includes(search) ||
          c.phone?.toLowerCase().includes(search) ||
          c.address?.toLowerCase().includes(search);
        const matchOrders = (c.customerOrders || []).some(
          (o: any) =>
            o.orderId?.toLowerCase().includes(search) ||
            o.vendor?.name?.toLowerCase().includes(search) ||
            o.clinicInfo?.name?.toLowerCase().includes(search) ||
            o.creatorInfo?.name?.toLowerCase().includes(search)
        );
        return matchBasic || matchOrders;
      });
    }

    return NextResponse.json({
      success: true,
      data: combinedCustomers,
    });
  } catch (error: any) {
    console.error('[CUSTOMERS_GET_ERROR]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch customers' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser(req);
    if (!currentUser || !['ADMIN', 'SALES'].includes(currentUser.role)) {
      return NextResponse.json(
        { success: false, error: 'Only Furora Admins or Sales team can register customer profiles' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { name, email, phone, address } = body;

    if (!name || !name.trim()) {
      return NextResponse.json(
        { success: false, error: 'Customer name is required' },
        { status: 400 }
      );
    }

    if (!email || !email.trim()) {
      return NextResponse.json(
        { success: false, error: 'Customer email is required' },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (existing) {
      return NextResponse.json(
        { success: false, error: `A user with email ${email} already exists.` },
        { status: 400 }
      );
    }

    const customId = `usr_cust_${Date.now().toString(36)}`;
    const newCustomer = await prisma.user.create({
      data: {
        id: customId,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role: 'CUSTOMER',
        phone: phone ? phone.trim() : null,
        address: address ? address.trim() : null,
      },
    });

    await prisma.auditLog.create({
      data: {
        action: 'CREATE_CUSTOMER_ACCOUNT',
        userId: currentUser.id,
        metadata: JSON.stringify({
          customerId: newCustomer.id,
          name: newCustomer.name,
          email: newCustomer.email,
        }),
      },
    });

    const { password: _pw, tempPassword: _tpw, ...safeCustomer } = newCustomer as any;
    return NextResponse.json(
      {
        success: true,
        data: safeCustomer,
        message: `Customer ${newCustomer.name} created successfully.`,
      },
      { status: 201 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to create customer' },
      { status: 500 }
    );
  }
}
