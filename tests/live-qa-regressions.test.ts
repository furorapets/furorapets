import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder, linkPetToOrder } from '../src/lib/order-service';
import { generateQrAccessToken } from '../src/lib/qr-auth';
import { GET as getRecordHandler } from '../src/app/api/records/[orderId]/route';
import { GET as getVendorQrHandler } from '../src/app/api/vendor/qr-record/[id]/route';
import { POST as sendDeliveryOtpHandler } from '../src/app/api/delivery/send-otp/route';
import { PUT as putInspectionHandler, POST as postInspectionHandler } from '../src/app/api/inspection/route';
import { PUT as putMedicalHandler, POST as postMedicalHandler } from '../src/app/api/medical/route';
import { PUT as putOrderHandler, DELETE as deleteOrderHandler } from '../src/app/api/orders/[id]/route';
import { POST as postOrderHandler, GET as getOrdersHandler } from '../src/app/api/orders/route';
import { PUT as putPetHandler, DELETE as deletePetHandler } from '../src/app/api/pets/[id]/route';
import { validateGovId, isValidVerhoeff } from '../src/lib/gov-id-validation';
import { DELETE as deleteUserHandler } from '../src/app/api/users/[id]/route';
import { checkRateLimit, resetRateLimit } from '../src/lib/rate-limiter';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Live QA Wave 1-3 Regression Guards', () => {
  const ctx = new TestSuiteContext('live_qa_reg');
  let clinicId: string | null = null;
  let testPet: any;
  let testOrder: any;

  beforeAll(async () => {
    await ctx.init();

    const clinic = await prisma.clinic.create({
      data: {
        name: 'Regression Vet Hospital',
        address: '88 Clinic Rd, Chennai',
        doctorName: 'Dr. Preset Default',
        active: true,
      },
    });
    clinicId = clinic.id;

    testPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Golden',
    });

    testOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'QA Customer Privacy',
      customerContact: '9876500001',
      deliveryAddress: '42 Indiranagar, Bengaluru',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Companion Package',
    });
    ctx.trackOrder(testOrder.id);

    await prisma.order.update({
      where: { id: testOrder.id },
      data: {
        vendorId: ctx.vendor1.id,
        vendorAccepted: true,
        agentId: ctx.agent1.id,
        clinicId: clinic.id,
        vetClinicName: clinic.name,
        vetDoctorName: 'Dr. Actual Surgeon',
        medicalCertUrl: 'https://r2.example.com/med-cert.pdf',
      },
    });

    await linkPetToOrder(testOrder.id, testPet.id, ctx.admin.id);

    await prisma.order.update({
      where: { id: testOrder.id },
      data: { status: 'READY_FOR_DELIVERY' },
    });

    await prisma.medicalRecord.create({
      data: {
        orderId: testOrder.id,
        petId: testPet.id,
        result: 'APPROVED',
        proofDocs: JSON.stringify([
          'https://r2.example.com/med-cert.pdf',
          'https://r2.example.com/viral-screen.png',
        ]),
      },
    });
  });

  afterAll(async () => {
    resetRateLimit(`delivery_otp_verify:${testOrder?.id}`);
    await prisma.medicalRecord.deleteMany({ where: { orderId: testOrder?.id } }).catch(() => {});
    await ctx.cleanup();
    if (clinicId) {
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => {});
    }
  });

  it('masks two-segment street addresses on public signed-out ?t= QR record scans', async () => {
    const token = generateQrAccessToken(testOrder.orderId, 'RECORD');
    const req = ctx.authRequest(
      `http://localhost:3000/api/records/${testOrder.orderId}?t=${encodeURIComponent(token)}`,
      'GET'
    );
    const res = await getRecordHandler(req, { params: { orderId: testOrder.orderId } });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.customerContact).toBe('XXXXXX0001');
    expect(body.data.deliveryAddress).toBe('Verified City / Region • Bengaluru');
    expect(JSON.stringify(body.data)).not.toContain('42 Indiranagar');
  });

  it('prefers actual Stage 3 vetDoctorName over preset clinic doctor and deduplicates proofDocs in vendor QR record', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/vendor/qr-record/${testOrder.orderId}`,
      'GET',
      undefined,
      ctx.vendor1
    );
    const res = await getVendorQrHandler(req, { params: { id: testOrder.orderId } });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.customerInfo).toBeNull();
    expect(body.data.deliveryRecord).toBeNull();
    expect(body.data.clinicInfo.doctorName).toBe('Dr. Actual Surgeon');
    expect(body.data.medicalCheck.proofDocs).toEqual([
      'https://r2.example.com/med-cert.pdf',
      'https://r2.example.com/viral-screen.png',
    ]);
  });

  it('resets delivery_otp_verify rate limit bucket when delivery/send-otp dispatches a fresh OTP', async () => {
    for (let i = 0; i < 6; i++) {
      checkRateLimit(`delivery_otp_verify:${testOrder.id}`, 5, 10 * 60 * 1000);
    }
    expect(checkRateLimit(`delivery_otp_verify:${testOrder.id}`, 5, 10 * 60 * 1000).allowed).toBe(false);

    const req = ctx.authRequest(
      'http://localhost:3000/api/delivery/send-otp',
      'POST',
      { orderId: testOrder.id },
      ctx.agent1
    );
    const res = await sendDeliveryOtpHandler(req);
    expect(res.status).toBe(200);

    expect(checkRateLimit(`delivery_otp_verify:${testOrder.id}`, 5, 10 * 60 * 1000).allowed).toBe(true);
  });

  it('allows assigned agent Stage 2/3 PUT updates on active orders and blocks unassigned/completed orders', async () => {
    const stagePet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Female',
      colour: 'Cream',
    });

    const stageOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'QA Stage Put',
      customerContact: '9876500002',
      deliveryAddress: '10 Anna Nagar, Chennai',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Companion Package',
    });
    ctx.trackOrder(stageOrder.id);

    await prisma.order.update({
      where: { id: stageOrder.id },
      data: {
        status: 'PICKUP_ACCEPTED',
        vendorId: ctx.vendor1.id,
        vendorAccepted: true,
        agentId: ctx.agent1.id,
        petId: stagePet.id,
        clinicId,
      },
    });

    await prisma.inspectionRecord.create({
      data: {
        orderId: stageOrder.id,
        petId: stagePet.id,
        agentId: ctx.agent1.id,
        photos: JSON.stringify(['https://r2.example.com/pickup1.png']),
        notes: 'Initial pickup',
        physicalCondition: 'Healthy',
        result: 'ACCEPT',
      },
    });

    await prisma.medicalRecord.create({
      data: {
        orderId: stageOrder.id,
        petId: stagePet.id,
        result: 'APPROVED',
        proofDocs: JSON.stringify(['https://r2.example.com/med-cert-stage.pdf']),
      },
    });

    const inspOkReq = ctx.authRequest(
      'http://localhost:3000/api/inspection',
      'PUT',
      {
        orderId: stageOrder.id,
        result: 'ACCEPT',
        notes: 'Updated Stage 2 proof',
        checklist: [0, 2, 5, 9],
        microchipVerified: true,
        photos: ['https://r2.example.com/pickup2.png'],
      },
      ctx.agent1
    );
    const inspOkRes = await putInspectionHandler(inspOkReq);
    expect(inspOkRes.status).toBe(200);
    const inspOkBody = await inspOkRes.json();
    expect(JSON.parse(inspOkBody.data.checklist)).toEqual([0, 2, 5, 9]);
    expect(inspOkBody.data.microchipVerified).toBe(true);

    const inspOtherRes = await putInspectionHandler(
      ctx.authRequest(
        'http://localhost:3000/api/inspection',
        'PUT',
        { orderId: stageOrder.id, result: 'ACCEPT', notes: 'Hijack' },
        ctx.agent2
      )
    );
    expect(inspOtherRes.status).toBe(403);

    const medMissingRes = await putMedicalHandler(
      ctx.authRequest(
        'http://localhost:3000/api/medical',
        'PUT',
        {
          orderId: stageOrder.id,
          result: 'APPROVED',
          clinicId,
          vetDoctorName: 'Dr. Stage Updated',
          proofDocs: ['https://r2.example.com/med-cert-stage.pdf'],
        },
        ctx.agent1
      )
    );
    expect(medMissingRes.status).toBe(400);

    const medOkRes = await putMedicalHandler(
      ctx.authRequest(
        'http://localhost:3000/api/medical',
        'PUT',
        {
          orderId: stageOrder.id,
          result: 'APPROVED',
          clinicId,
          vetDoctorName: 'Dr. Stage Updated',
          parvoTestResult: 'NEGATIVE',
          distemperTestResult: 'NEGATIVE',
          coronaTestResult: 'NEGATIVE',
          medicalNotes: 'All negative verified',
          proofDocs: [
            'https://r2.example.com/med-cert-stage.pdf',
            'https://r2.example.com/antigen-stage.jpg',
            'https://r2.example.com/blood-panel.pdf',
            'https://r2.example.com/prescription.jpg',
          ],
          syncExtraMedicalDocs: true,
          documents: [
            {
              type: 'VET_MEDICAL_CERTIFICATE',
              visibility: 'CUSTOMER_VISIBLE',
              fileUrl: 'https://r2.example.com/med-cert-stage.pdf',
              fileName: 'med-cert-stage.pdf',
            },
            {
              type: 'VET_VIRAL_TEST_REPORT',
              visibility: 'CUSTOMER_VISIBLE',
              fileUrl: 'https://r2.example.com/antigen-stage.jpg',
              fileName: 'Pickup Photo - Regression Vet Hospital.jpg',
            },
            {
              type: 'VET_EXTRA_DOCUMENT',
              visibility: 'CUSTOMER_VISIBLE',
              fileUrl: 'https://r2.example.com/blood-panel.pdf',
              fileName: 'CBC Blood Report',
            },
            {
              type: 'VET_EXTRA_DOCUMENT',
              visibility: 'CUSTOMER_VISIBLE',
              fileUrl: 'https://r2.example.com/prescription.jpg',
              fileName: 'Vet Prescription',
            },
          ],
        },
        ctx.agent1
      )
    );
    expect(medOkRes.status).toBe(200);

    const extraMedDocs = await prisma.document.findMany({
      where: { orderId: stageOrder.id, type: 'VET_EXTRA_DOCUMENT' },
      orderBy: { fileName: 'asc' },
    });
    expect(extraMedDocs.map((d) => d.fileName)).toEqual(['CBC Blood Report', 'Vet Prescription']);

    const medOtherRes = await putMedicalHandler(
      ctx.authRequest(
        'http://localhost:3000/api/medical',
        'PUT',
        { orderId: stageOrder.id, result: 'APPROVED', vetDoctorName: 'Hijack' },
        ctx.agent2
      )
    );
    expect(medOtherRes.status).toBe(403);

    const medPostMissingRes = await postMedicalHandler(
      ctx.authRequest(
        'http://localhost:3000/api/medical',
        'POST',
        {
          orderId: stageOrder.id,
          result: 'APPROVED',
          vetClinicName: 'Regression Vet Hospital',
          vetDoctorName: 'Dr. Stage Updated',
          medicalCertUrl: 'https://r2.example.com/only-cert.pdf',
        },
        ctx.agent1
      )
    );
    expect(medPostMissingRes.status).toBe(400);

    const inspPersistCheck = await prisma.inspectionRecord.findFirst({
      where: { orderId: stageOrder.id },
      orderBy: { timestamp: 'desc' },
    });
    expect(JSON.parse(inspPersistCheck?.checklist || '[]')).toEqual([0, 2, 5, 9]);
    expect(inspPersistCheck?.microchipVerified).toBe(true);

    // Verify POST /api/inspection also stores checklist indices on initial pickup
    const freshPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Black',
    });
    const freshOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'QA Checklist Post',
      customerContact: '9876500003',
      deliveryAddress: '12 Adyar, Chennai',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Companion Package',
    });
    ctx.trackOrder(freshOrder.id);
    await prisma.order.update({
      where: { id: freshOrder.id },
      data: {
        status: 'PICKUP_INSPECTION',
        vendorId: ctx.vendor1.id,
        vendorAccepted: true,
        agentId: ctx.agent1.id,
        petId: freshPet.id,
      },
    });
    const postInspRes = await postInspectionHandler(
      ctx.authRequest(
        'http://localhost:3000/api/inspection',
        'POST',
        {
          orderId: freshOrder.id,
          result: 'ACCEPT',
          notes: 'Checked all 10',
          checklist: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          microchipVerified: true,
          photos: ['https://r2.example.com/fresh-pickup.jpg'],
        },
        ctx.agent1
      )
    );
    expect(postInspRes.status).toBe(201);
    const postInspBody = await postInspRes.json();
    expect(JSON.parse(postInspBody.data.checklist)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(postInspBody.data.microchipVerified).toBe(true);

    // Verify GET /api/orders returns checklist & microchipVerified with no-store header for DELIVERY_AGENT
    const getOrdersRes = await getOrdersHandler(
      ctx.authRequest('http://localhost:3000/api/orders', 'GET', undefined, ctx.agent1)
    );
    expect(getOrdersRes.status).toBe(200);
    expect(getOrdersRes.headers.get('cache-control')).toContain('no-store');
    const getOrdersBody = await getOrdersRes.json();
    const freshFromApi = getOrdersBody.data.find((o: any) => o.id === freshOrder.id);
    expect(JSON.parse(freshFromApi.inspections[0].checklist)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(freshFromApi.inspections[0].microchipVerified).toBe(true);

    await prisma.order.update({
      where: { id: stageOrder.id },
      data: { status: 'DELIVERY_COMPLETED' },
    });

    const inspLockedRes = await putInspectionHandler(
      ctx.authRequest(
        'http://localhost:3000/api/inspection',
        'PUT',
        { orderId: stageOrder.id, result: 'ACCEPT', notes: 'Late Stage 2 edit' },
        ctx.agent1
      )
    );
    expect(inspLockedRes.status).toBe(400);

    const medLockedRes = await putMedicalHandler(
      ctx.authRequest(
        'http://localhost:3000/api/medical',
        'PUT',
        { orderId: stageOrder.id, result: 'APPROVED', vetDoctorName: 'Late Edit' },
        ctx.agent1
      )
    );
    expect(medLockedRes.status).toBe(400);
  });

  it('hydrates clinicId on AGENT_ARRIVE_CLINIC and accepts HELD_IN_ESCROW / APPROVED_FOR_PAYOUT via ADMIN_OVERWRITE', async () => {
    const clinicPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Fawn',
    });

    const clinicWithMap = await prisma.clinic.create({
      data: {
        name: 'Hydration Clinic',
        address: '99 Vet Blvd, Chennai',
        mapUrl: 'https://maps.google.com/?q=HydrationClinic',
        doctorName: 'Dr. Clinic Hydrate',
        active: true,
      },
    });

    const clinicOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'QA Clinic Hydrate',
      customerContact: '9876500003',
      deliveryAddress: '11 Besant Nagar, Chennai',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Companion Package',
    });
    ctx.trackOrder(clinicOrder.id);

    try {
      await prisma.order.update({
        where: { id: clinicOrder.id },
        data: {
          status: 'PICKUP_ACCEPTED',
          vendorId: ctx.vendor1.id,
          vendorAccepted: true,
          agentId: ctx.agent1.id,
          petId: clinicPet.id,
        },
      });

      const arriveRes = await putOrderHandler(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${clinicOrder.id}`,
          'PUT',
          {
            action: 'AGENT_ARRIVE_CLINIC',
            clinicId: clinicWithMap.id,
          },
          ctx.agent1
        ),
        { params: { id: clinicOrder.id } }
      );
      expect(arriveRes.status).toBe(200);
      const arriveBody = await arriveRes.json();
      expect(arriveBody.data.status).toBe('MEDICAL_CHECK');
      expect(arriveBody.data.clinicId).toBe(clinicWithMap.id);
      expect(arriveBody.data.vetClinicName).toBe('Hydration Clinic');
      expect(arriveBody.data.clinicMapUrl).toBe('https://maps.google.com/?q=HydrationClinic');

      for (const payoutStatus of ['HELD_IN_ESCROW', 'APPROVED_FOR_PAYOUT'] as const) {
        const overwriteRes = await putOrderHandler(
          ctx.authRequest(
            `http://localhost:3000/api/orders/${clinicOrder.id}`,
            'PUT',
            { vendorPayoutStatus: payoutStatus },
            ctx.admin
          ),
          { params: { id: clinicOrder.id } }
        );
        expect(overwriteRes.status).toBe(200);
        const overwriteBody = await overwriteRes.json();
        expect(overwriteBody.data.vendorPayoutStatus).toBe(payoutStatus);
      }

      // Verify vendorPayoutProofUrl persists on SETTLED, is visible to Admin/Vendor, stripped from Sales/Agent/Customer, and cleared on revert
      const settledProofUrl = 'https://docs.furora.in/payouts/qa-utr-receipt.pdf';
      const settleRes = await putOrderHandler(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${clinicOrder.id}`,
          'PUT',
          {
            vendorPayoutStatus: 'SETTLED',
            vendorPayoutRef: 'UTR-QA-PROOF-123',
            vendorPayoutProofUrl: settledProofUrl,
          },
          ctx.admin
        ),
        { params: { id: clinicOrder.id } }
      );
      expect(settleRes.status).toBe(200);
      const settleBody = await settleRes.json();
      expect(settleBody.data.vendorPayoutProofUrl).toBe(settledProofUrl);

      const { sanitizeOrderForRole } = await import('../src/lib/order-sanitizer');
      expect(sanitizeOrderForRole(settleBody.data, 'ADMIN').vendorPayoutProofUrl).toBe(settledProofUrl);
      expect(sanitizeOrderForRole(settleBody.data, 'VENDOR').vendorPayoutProofUrl).toBe(settledProofUrl);
      expect(sanitizeOrderForRole(settleBody.data, 'SALES').vendorPayoutProofUrl).toBeUndefined();
      expect(sanitizeOrderForRole(settleBody.data, 'DELIVERY_AGENT').vendorPayoutProofUrl).toBeUndefined();
      expect(sanitizeOrderForRole(settleBody.data, 'CUSTOMER').vendorPayoutProofUrl).toBeUndefined();

      const revertRes = await putOrderHandler(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${clinicOrder.id}`,
          'PUT',
          { action: 'REVERT_ASSIGNMENT', revertTarget: 'ORDER_RECEIVED' },
          ctx.admin
        ),
        { params: { id: clinicOrder.id } }
      );
      expect(revertRes.status).toBe(200);
      const revertBody = await revertRes.json();
      expect(revertBody.data.vendorPayoutProofUrl).toBeNull();
    } finally {
      await prisma.order.update({ where: { id: clinicOrder.id }, data: { clinicId: null } }).catch(() => {});
      await prisma.clinic.delete({ where: { id: clinicWithMap.id } }).catch(() => {});
    }
  });

  it('returns 400 (not 500) on foreign-key DELETE conflicts for linked pets and active agents', async () => {
    const petDelRes = await deletePetHandler(
      ctx.authRequest(`http://localhost:3000/api/pets/${testPet.id}`, 'DELETE', undefined, ctx.admin),
      { params: { id: testPet.id } }
    );
    expect(petDelRes.status).toBe(400);

    const userDelRes = await deleteUserHandler(
      ctx.authRequest(`http://localhost:3000/api/users/${ctx.agent1.id}`, 'DELETE', undefined, ctx.admin),
      { params: Promise.resolve({ id: ctx.agent1.id }) }
    );
    expect(userDelRes.status).toBe(400);
  });

  it('supports Admin 2-step deletion for clean customers/staff (cleaning standalone docs & preserving audit logs) and orders (releasing linked pets)', async () => {
    // 1. Admin cannot delete own signed-in account
    const selfDelRes = await deleteUserHandler(
      ctx.authRequest(`http://localhost:3000/api/users/${ctx.admin.id}`, 'DELETE', undefined, ctx.admin),
      { params: Promise.resolve({ id: ctx.admin.id }) }
    );
    expect(selfDelRes.status).toBe(400);

    // 2. Clean Customer with standalone doc + audit log deletes cleanly
    const cleanCust = await prisma.user.create({
      data: {
        name: 'Disposable QA Customer',
        email: `disp_cust_${Date.now()}@furoratest.com`,
        role: 'CUSTOMER',
        onboardingStatus: 'APPROVED',
      },
    });
    ctx.trackUser(cleanCust.id);
    const custDoc = await prisma.document.create({
      data: {
        type: 'KYC_NOTE',
        visibility: 'ADMIN_ONLY',
        fileName: 'cust-note.pdf',
        fileUrl: 'https://docs.furora.com/cust-note.pdf',
        uploadedById: cleanCust.id,
      },
    });
    const custAudit = await prisma.auditLog.create({
      data: {
        action: 'TEST_CUSTOMER_EVENT',
        userId: cleanCust.id,
        metadata: '{}',
      },
    });
    const custDelRes = await deleteUserHandler(
      ctx.authRequest(`http://localhost:3000/api/users/${cleanCust.id}`, 'DELETE', undefined, ctx.admin),
      { params: Promise.resolve({ id: cleanCust.id }) }
    );
    expect(custDelRes.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: cleanCust.id } })).toBeNull();
    expect(await prisma.document.findUnique({ where: { id: custDoc.id } })).toBeNull();
    const preservedAudit = await prisma.auditLog.findUnique({ where: { id: custAudit.id } });
    expect(preservedAudit?.userId).toBeNull();
    await prisma.auditLog.delete({ where: { id: custAudit.id } }).catch(() => {});

    // 3. Clean Sales user deletes cleanly (403 for non-admin, 200 for admin)
    const cleanSales = await prisma.user.create({
      data: {
        name: 'Disposable Sales Rep',
        email: `disp_sales_${Date.now()}@furoratest.com`,
        role: 'SALES',
        onboardingStatus: 'APPROVED',
      },
    });
    ctx.trackUser(cleanSales.id);
    const salesNonAdminRes = await deleteUserHandler(
      ctx.authRequest(`http://localhost:3000/api/users/${cleanSales.id}`, 'DELETE', undefined, ctx.sales),
      { params: Promise.resolve({ id: cleanSales.id }) }
    );
    expect(salesNonAdminRes.status).toBe(403);
    const salesDelRes = await deleteUserHandler(
      ctx.authRequest(`http://localhost:3000/api/users/${cleanSales.id}`, 'DELETE', undefined, ctx.admin),
      { params: Promise.resolve({ id: cleanSales.id }) }
    );
    expect(salesDelRes.status).toBe(200);

    // 4. Order DELETE: non-admin rejected (403), admin deletes order + child docs/logs & releases pet to AVAILABLE
    const disposablePet = await ctx.createTestPet({
      createdById: ctx.admin.id,
      sex: 'MALE',
      colour: 'Golden',
    });

    const disposableOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'Disposable Order Buyer',
      customerContact: '9000000099',
      deliveryAddress: 'Test Address',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Standard Package',
    });
    ctx.trackOrder(disposableOrder.id);

    await linkPetToOrder(disposableOrder.id, disposablePet.id, ctx.admin.id);

    const nonAdminOrdDel = await deleteOrderHandler(
      ctx.authRequest(`http://localhost:3000/api/orders/${disposableOrder.id}`, 'DELETE', undefined, ctx.sales),
      { params: { id: disposableOrder.id } }
    );
    expect(nonAdminOrdDel.status).toBe(403);

    const ordDelRes = await deleteOrderHandler(
      ctx.authRequest(`http://localhost:3000/api/orders/${disposableOrder.id}`, 'DELETE', undefined, ctx.admin),
      { params: { id: disposableOrder.id } }
    );
    const ordDelJson = await ordDelRes.json();
    expect(ordDelRes.status).toBe(200);
    expect(ordDelJson.success).toBe(true);
    expect(await prisma.order.findUnique({ where: { id: disposableOrder.id } })).toBeNull();
    const releasedPet = await prisma.pet.findUnique({ where: { id: disposablePet.id } });
    expect(releasedPet?.status).toBe('AVAILABLE');
  });

  it('Admin-only breeder price quoting: supports quote on pet allocation and standalone edits while blocking non-admins', async () => {
    const vendorPet = await ctx.createTestPet({
      createdById: ctx.vendor1.id,
      vendorId: ctx.vendor1.id,
      inventoryOwner: 'VENDOR',
      sex: 'FEMALE',
      colour: 'Cream',
    });

    // Non-admin (SALES) cannot pass procurementCost: 0 on POST /api/orders
    const salesCreateQuoteRes = await postOrderHandler(
      ctx.authRequest(
        'http://localhost:3000/api/orders',
        'POST',
        {
          customerName: 'Quote Guard Buyer',
          customerContact: '9000012345',
          deliveryAddress: 'Chennai',
          categoryId: ctx.category.id,
          breedId: ctx.breed.id,
          procurementCost: 0,
        },
        ctx.sales
      )
    );
    expect(salesCreateQuoteRes.status).toBe(403);

    const ord = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'Pet Quote Buyer',
      customerContact: '9000012346',
      deliveryAddress: 'Chennai',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Standard Package',
    });
    ctx.trackOrder(ord.id);

    // Non-admin (VENDOR) cannot set procurementCost when linking or updating
    await prisma.order.update({ where: { id: ord.id }, data: { vendorId: ctx.vendor1.id, status: 'VENDOR_ACCEPTED' } });
    const vendorQuoteLinkRes = await putOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${ord.id}`,
        'PUT',
        { petId: vendorPet.id, procurementCost: 12000 },
        ctx.vendor1
      ),
      { params: { id: ord.id } }
    );
    expect(vendorQuoteLinkRes.status).toBe(403);

    // Reset order back to clean ORDER_RECEIVED so Admin allocates pet + quotes price in 1 step
    await prisma.order.update({
      where: { id: ord.id },
      data: { vendorId: null, vendorAccepted: null, status: 'ORDER_RECEIVED' },
    });

    const adminAllocQuoteRes = await putOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${ord.id}`,
        'PUT',
        { petId: vendorPet.id, procurementCost: 8500 },
        ctx.admin
      ),
      { params: { id: ord.id } }
    );
    const adminAllocQuoteJson = await adminAllocQuoteRes.json();
    expect(adminAllocQuoteRes.status).toBe(200);
    expect(adminAllocQuoteJson.data.status).toBe('PET_ASSIGNED');
    expect(adminAllocQuoteJson.data.vendorId).toBe(ctx.vendor1.id);
    expect(adminAllocQuoteJson.data.procurementCost).toBe(8500);
    expect(adminAllocQuoteJson.data.vendorPayoutStatus).toBe('PENDING_PICKUP');

    // Non-admin (SALES) cannot update quote standalone
    const salesEditQuoteRes = await putOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${ord.id}`,
        'PUT',
        { procurementCost: 5000 },
        ctx.sales
      ),
      { params: { id: ord.id } }
    );
    expect(salesEditQuoteRes.status).toBe(403);

    // Admin updates quote standalone & audit trail records both quotes
    const adminEditQuoteRes = await putOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${ord.id}`,
        'PUT',
        { procurementCost: 9200 },
        ctx.admin
      ),
      { params: { id: ord.id } }
    );
    const adminEditQuoteJson = await adminEditQuoteRes.json();
    expect(adminEditQuoteRes.status).toBe(200);
    expect(adminEditQuoteJson.data.procurementCost).toBe(9200);

    const quoteAudits = await prisma.auditLog.findMany({
      where: { orderId: ord.id, action: 'ORDER_PROCUREMENT_PRICE_QUOTED' },
      orderBy: { timestamp: 'asc' },
    });
    expect(quoteAudits).toHaveLength(2);
    expect(quoteAudits[0].toState).toBe('8500');
    expect(quoteAudits[1].fromState).toBe('8500');
    expect(quoteAudits[1].toState).toBe('9200');
  });

  it('Breeder pet editing: allows editing own AVAILABLE pet within assigned categories, blocks unassigned category & assigned-order pets', async () => {
    const editablePet = await ctx.createTestPet({
      createdById: ctx.vendor1.id,
      vendorId: ctx.vendor1.id,
      inventoryOwner: 'VENDOR',
      sex: 'MALE',
      colour: 'Brown',
    });

    const editOkRes = await putPetHandler(
      ctx.authRequest(
        `http://localhost:3000/api/pets/${editablePet.id}`,
        'PUT',
        {
          categoryId: ctx.category.id,
          breedId: ctx.breed.id,
          colour: 'Black & Tan',
          sex: 'Female',
          microchipNumber: '953010002134999',
        },
        ctx.vendor1
      ),
      { params: { id: editablePet.id } }
    );
    const editOkJson = await editOkRes.json();
    expect(editOkRes.status).toBe(200);
    expect(editOkJson.data.colour).toBe('Black & Tan');
    expect(editOkJson.data.microchipNumber).toBe('953010002134999');

    // Unassigned category must be blocked with 403
    const otherCat = await prisma.category.create({
      data: { name: `OtherCat_${Date.now()}` },
    });
    const otherBreed = await prisma.breed.create({
      data: { name: `OtherBreed_${Date.now()}`, categoryId: otherCat.id, active: true },
    });
    try {
      const blockedCatEditRes = await putPetHandler(
        ctx.authRequest(
          `http://localhost:3000/api/pets/${editablePet.id}`,
          'PUT',
          { categoryId: otherCat.id, breedId: otherBreed.id },
          ctx.vendor1
        ),
        { params: { id: editablePet.id } }
      );
      expect(blockedCatEditRes.status).toBe(403);
    } finally {
      await prisma.breed.delete({ where: { id: otherBreed.id } }).catch(() => {});
      await prisma.category.delete({ where: { id: otherCat.id } }).catch(() => {});
    }

    // Once pet is assigned to an order, vendor edits must be locked (403)
    const lockOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'Lock Edit Buyer',
      customerContact: '9000012349',
      deliveryAddress: 'Chennai',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Standard Package',
    });
    ctx.trackOrder(lockOrder.id);
    await linkPetToOrder(lockOrder.id, editablePet.id, ctx.admin.id);

    const lockedEditRes = await putPetHandler(
      ctx.authRequest(
        `http://localhost:3000/api/pets/${editablePet.id}`,
        'PUT',
        { colour: 'White' },
        ctx.vendor1
      ),
      { params: { id: editablePet.id } }
    );
    expect(lockedEditRes.status).toBe(403);
  });

  it('Aadhaar Verhoeff & Government ID validation: rejects 16-digit/leading-0/bad-checksum Aadhaar and masks valid Aadhaar', () => {
    // User screenshot value (16 digits) must be rejected
    expect(validateGovId('AADHAAR', '8975478907543680').valid).toBe(false);
    expect(validateGovId('AADHAAR', '8975478907543680').error).toContain('12 digits');

    // Leading 0 or 1 must be rejected even if 12 digits
    expect(validateGovId('AADHAAR', '123456789012').valid).toBe(false);
    expect(validateGovId('AADHAAR', '012345678901').valid).toBe(false);

    // Find valid Verhoeff check digit deterministically for synthetic prefix 23456789012
    const prefix = '23456789012';
    let validDigit = -1;
    for (let d = 0; d <= 9; d++) {
      if (isValidVerhoeff(`${prefix}${d}`)) {
        validDigit = d;
        break;
      }
    }
    expect(validDigit).toBeGreaterThanOrEqual(0);
    const syntheticAadhaar = `${prefix}${validDigit}`;
    const badAadhaar = `${prefix}${(validDigit + 1) % 10}`;

    expect(validateGovId('AADHAAR', badAadhaar).valid).toBe(false);
    expect(validateGovId('AADHAAR', badAadhaar).error).toContain('checksum');

    const okAadhaar = validateGovId('AADHAAR', syntheticAadhaar);
    expect(okAadhaar.valid).toBe(true);
    expect(okAadhaar.maskedForStorage).toBe(`Aadhaar: XXXX XXXX ${syntheticAadhaar.slice(-4)}`);

    // PAN / Voter ID / Passport format checks
    expect(validateGovId('PAN', 'ABCDE1234F').valid).toBe(true);
    expect(validateGovId('PAN', '12345').valid).toBe(false);
    expect(validateGovId('VOTER_ID', 'ABC1234567').valid).toBe(true);
    expect(validateGovId('PASSPORT', 'K1234567').valid).toBe(true);
  });

  it('excludes password hashes from /api/customers, validates totalAmount/advancePaid, strips totalAmount for VENDOR, and locks orders-dossier to ADMIN', async () => {
    const { GET: getCustomersHandler } = await import('../src/app/api/customers/route');
    const { GET: getDossierHandler } = await import('../src/app/api/admin/orders-dossier/route');
    const { POST: postOrderHandler } = await import('../src/app/api/orders/route');
    const { sanitizeOrderForRole } = await import('../src/lib/order-sanitizer');

    // 1. /api/customers must never leak password / tempPassword fields
    const custRes = await getCustomersHandler(
      ctx.authRequest('http://localhost:3000/api/customers', 'GET', undefined, ctx.admin)
    );
    expect(custRes.status).toBe(200);
    const custBody = await custRes.json();
    for (const c of custBody.data || []) {
      expect(c).not.toHaveProperty('password');
      expect(c).not.toHaveProperty('tempPassword');
    }

    // 2. /api/admin/orders-dossier strictly blocks non-Admins (403)
    const dossierForbidden = await getDossierHandler(
      ctx.authRequest('http://localhost:3000/api/admin/orders-dossier?scope=completed', 'GET', undefined, ctx.sales)
    );
    expect(dossierForbidden.status).toBe(403);

    const dossierOk = await getDossierHandler(
      ctx.authRequest(`http://localhost:3000/api/admin/orders-dossier?id=${testOrder.id}`, 'GET', undefined, ctx.admin)
    );
    expect(dossierOk.status).toBe(200);
    const dossierBody = await dossierOk.json();
    expect(dossierBody.data?.[0]?.id).toBe(testOrder.id);
    expect(dossierBody.data?.[0]).not.toHaveProperty('deliveryOtpHash');

    // 3. POST /api/orders rejects advancePaid > totalAmount with 400
    const overpayRes = await postOrderHandler(
      ctx.authRequest(
        'http://localhost:3000/api/orders',
        'POST',
        {
          categoryId: testOrder.categoryId,
          breedId: testOrder.breedId,
          customerName: 'Overpay Test',
          customerContact: '9999990001',
          deliveryAddress: 'Test Address',
          paymentMode: 'ADVANCE_COD',
          totalAmount: 10000,
          advancePaid: 15000,
        },
        ctx.sales
      )
    );
    expect(overpayRes.status).toBe(400);

    // 4. VENDOR sanitizer strictly strips customer totalAmount
    const sanitizedVendor = sanitizeOrderForRole({ ...testOrder, totalAmount: 45000, advancePaid: 15000 }, 'VENDOR');
    expect(sanitizedVendor.totalAmount).toBeUndefined();
    expect(sanitizedVendor.advancePaid).toBeUndefined();
  });

  it('allows breeder to accept or decline pre-linked breeder-pet orders sold by Sales (releasing pet on decline)', async () => {
    const { POST: postOrderHandler } = await import('../src/app/api/orders/route');
    const { POST: vendorRespondHandler } = await import('../src/app/api/orders/[id]/vendor-response/route');

    const petA = await prisma.pet.create({
      data: {
        petId: `FUR-PET-PRE-${Date.now()}-A`,
        categoryId: testOrder.categoryId,
        breedId: testOrder.breedId,
        dob: new Date('2026-09-01'),
        sex: 'Male',
        colour: 'Brown',
        inventoryOwner: 'VENDOR',
        vendorId: ctx.vendor1.id,
        status: 'AVAILABLE',
        createdById: ctx.vendor1.id,
      },
    });
    const petB = await prisma.pet.create({
      data: {
        petId: `FUR-PET-PRE-${Date.now()}-B`,
        categoryId: testOrder.categoryId,
        breedId: testOrder.breedId,
        dob: new Date('2026-09-02'),
        sex: 'Female',
        colour: 'Black',
        inventoryOwner: 'VENDOR',
        vendorId: ctx.vendor1.id,
        status: 'AVAILABLE',
        createdById: ctx.vendor1.id,
      },
    });

    const createdOrderIds: string[] = [];
    const createdCustomerIds: string[] = [];

    try {
      // Sales books breeder pet A
      const saleResA = await postOrderHandler(
        ctx.authRequest(
          'http://localhost:3000/api/orders',
          'POST',
          {
            categoryId: testOrder.categoryId,
            breedId: testOrder.breedId,
            petId: petA.id,
            customerName: 'PreLinked Buyer A',
            customerContact: '9999990101',
            deliveryAddress: 'Chennai',
          },
          ctx.sales
        )
      );
      expect(saleResA.status).toBe(201);
      const ordA = (await saleResA.json()).data;
      createdOrderIds.push(ordA.id);
      if (ordA.customerId) createdCustomerIds.push(ordA.customerId);
      expect(ordA.status).toBe('PET_ASSIGNED');
      expect(ordA.vendorId).toBe(ctx.vendor1.id);
      expect(ordA.vendorAccepted).toBe(false);

      // Admin cannot assign agent before breeder accepts
      const earlyAgentRes = await putOrderHandler(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${ordA.id}`,
          'PUT',
          { agentId: ctx.agent1.id },
          ctx.admin
        ),
        { params: { id: ordA.id } }
      );
      expect(earlyAgentRes.status).toBe(400);

      // Breeder accepts pre-linked pet A
      const acceptRes = await vendorRespondHandler(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${ordA.id}/vendor-response`,
          'POST',
          { action: 'ACCEPT' },
          ctx.vendor1
        ),
        { params: { id: ordA.id } }
      );
      expect(acceptRes.status).toBe(200);
      const acceptedData = (await acceptRes.json()).data;
      expect(acceptedData.status).toBe('PET_ASSIGNED');
      expect(acceptedData.vendorAccepted).toBe(true);
      expect(acceptedData.petId).toBe(petA.id);

      // Sales books breeder pet B, breeder declines -> pet B returns to AVAILABLE
      const saleResB = await postOrderHandler(
        ctx.authRequest(
          'http://localhost:3000/api/orders',
          'POST',
          {
            categoryId: testOrder.categoryId,
            breedId: testOrder.breedId,
            petId: petB.id,
            customerName: 'PreLinked Buyer B',
            customerContact: '9999990102',
            deliveryAddress: 'Chennai',
          },
          ctx.sales
        )
      );
      expect(saleResB.status).toBe(201);
      const ordB = (await saleResB.json()).data;
      createdOrderIds.push(ordB.id);
      if (ordB.customerId) createdCustomerIds.push(ordB.customerId);

      const declineRes = await vendorRespondHandler(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${ordB.id}/vendor-response`,
          'POST',
          { action: 'REJECT', rejectionReason: 'Pet already sold locally' },
          ctx.vendor1
        ),
        { params: { id: ordB.id } }
      );
      expect(declineRes.status).toBe(200);
      const declinedData = (await declineRes.json()).data;
      expect(declinedData.status).toBe('VENDOR_REJECTED');
      expect(declinedData.petId).toBeNull();

      const freshPetB = await prisma.pet.findUnique({ where: { id: petB.id } });
      expect(freshPetB?.status).toBe('AVAILABLE');
    } finally {
      if (createdOrderIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { orderId: { in: createdOrderIds } } }).catch(() => {});
        await prisma.document.deleteMany({ where: { orderId: { in: createdOrderIds } } }).catch(() => {});
        await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } }).catch(() => {});
      }
      await prisma.pet.deleteMany({ where: { id: { in: [petA.id, petB.id] } } }).catch(() => {});
      const uniqueCustIds = Array.from(new Set(createdCustomerIds));
      if (uniqueCustIds.length > 0) {
        const tempCusts = await prisma.user.findMany({
          where: {
            id: { in: uniqueCustIds },
            role: 'CUSTOMER',
            email: { endsWith: '@customer.furora.in' },
          },
          select: { id: true },
        });
        const delIds = tempCusts.map((u) => u.id);
        if (delIds.length > 0) {
          await prisma.auditLog.deleteMany({ where: { userId: { in: delIds } } }).catch(() => {});
          await prisma.user.deleteMany({ where: { id: { in: delIds } } }).catch(() => {});
        }
      }
    }
  });

  it('blocks breeder from accepting wrong-sex pets and lets breeder edit allocated pet & origin docs before pickup inspection', async () => {
    const {
      POST: vendorRespondPost,
      PATCH: vendorRespondPatch,
    } = await import('../src/app/api/orders/[id]/vendor-response/route');

    const malePet1 = await prisma.pet.create({
      data: {
        petId: `FUR-PET-SEX-${Date.now()}-M1`,
        categoryId: testOrder.categoryId,
        breedId: testOrder.breedId,
        dob: new Date('2026-09-01'),
        sex: 'Male',
        colour: 'Fawn',
        inventoryOwner: 'VENDOR',
        vendorId: ctx.vendor1.id,
        status: 'AVAILABLE',
        createdById: ctx.vendor1.id,
      },
    });
    const malePet2 = await prisma.pet.create({
      data: {
        petId: `FUR-PET-SEX-${Date.now()}-M2`,
        categoryId: testOrder.categoryId,
        breedId: testOrder.breedId,
        dob: new Date('2026-09-02'),
        sex: 'Male',
        colour: 'Golden',
        inventoryOwner: 'VENDOR',
        vendorId: ctx.vendor1.id,
        status: 'AVAILABLE',
        createdById: ctx.vendor1.id,
      },
    });
    const femalePet = await prisma.pet.create({
      data: {
        petId: `FUR-PET-SEX-${Date.now()}-F1`,
        categoryId: testOrder.categoryId,
        breedId: testOrder.breedId,
        dob: new Date('2026-09-03'),
        sex: 'Female',
        colour: 'White',
        inventoryOwner: 'VENDOR',
        vendorId: ctx.vendor1.id,
        status: 'AVAILABLE',
        createdById: ctx.vendor1.id,
      },
    });

    const maleOrder = await prisma.order.create({
      data: {
        orderId: `FUR-ORD-SEX-${Date.now()}`,
        customerId: testOrder.customerId,
        customerName: 'Sex Match Buyer',
        customerContact: '9999990202',
        deliveryAddress: 'Chennai',
        categoryId: testOrder.categoryId,
        breedId: testOrder.breedId,
        productOrPackage: 'Standard Package',
        preferredGender: 'MALE',
        vendorId: ctx.vendor1.id,
        vendorAccepted: false,
        status: 'VENDOR_ASSIGNED',
      },
    });

    try {
      // 1. Wrong sex (Female for MALE order) must be rejected with 400 SEX_MISMATCH
      const badAccept = await vendorRespondPost(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${maleOrder.id}/vendor-response`,
          'POST',
          { action: 'ACCEPT', petId: femalePet.id },
          ctx.vendor1
        ),
        { params: { id: maleOrder.id } }
      );
      expect(badAccept.status).toBe(400);
      expect((await badAccept.json()).code).toBe('SEX_MISMATCH');

      // 2. Correct sex (Male) succeeds
      const okAccept = await vendorRespondPost(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${maleOrder.id}/vendor-response`,
          'POST',
          {
            action: 'ACCEPT',
            petId: malePet1.id,
            vaccinationCardUrl: 'https://docs.furora.in/vax-v1.pdf',
          },
          ctx.vendor1
        ),
        { params: { id: maleOrder.id } }
      );
      expect(okAccept.status).toBe(200);

      // 3. Edit allocation swapping to Female must be rejected (400 SEX_MISMATCH)
      const badEdit = await vendorRespondPatch(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${maleOrder.id}/vendor-response`,
          'PATCH',
          { petId: femalePet.id },
          ctx.vendor1
        ),
        { params: { id: maleOrder.id } }
      );
      expect(badEdit.status).toBe(400);
      expect((await badEdit.json()).code).toBe('SEX_MISMATCH');

      // 4. Edit allocation swapping to another Male pet + replacing vax doc succeeds
      const okEdit = await vendorRespondPatch(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${maleOrder.id}/vendor-response`,
          'PATCH',
          {
            petId: malePet2.id,
            vaccinationCardUrl: 'https://docs.furora.in/vax-v2.pdf',
          },
          ctx.vendor1
        ),
        { params: { id: maleOrder.id } }
      );
      expect(okEdit.status).toBe(200);
      const editedData = (await okEdit.json()).data;
      expect(editedData.petId).toBe(malePet2.id);
      const vaxDoc = (editedData.documents || []).find((d: any) => d.type === 'KENNEL_VACCINATION_CARD');
      expect(vaxDoc?.fileUrl).toBe('https://docs.furora.in/vax-v2.pdf');

      const oldPet = await prisma.pet.findUnique({ where: { id: malePet1.id } });
      expect(oldPet?.status).toBe('AVAILABLE');

      // 5. Once PICKUP_INSPECTION starts, breeder edit is locked (400)
      await prisma.order.update({ where: { id: maleOrder.id }, data: { status: 'PICKUP_INSPECTION' } });
      const lockedEdit = await vendorRespondPatch(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${maleOrder.id}/vendor-response`,
          'PATCH',
          { vaccinationCardUrl: 'https://docs.furora.in/vax-v3.pdf' },
          ctx.vendor1
        ),
        { params: { id: maleOrder.id } }
      );
      expect(lockedEdit.status).toBe(400);
    } finally {
      await prisma.auditLog.deleteMany({ where: { orderId: maleOrder.id } }).catch(() => {});
      await prisma.document.deleteMany({ where: { orderId: maleOrder.id } }).catch(() => {});
      await prisma.order.delete({ where: { id: maleOrder.id } }).catch(() => {});
      await prisma.pet.deleteMany({ where: { id: { in: [malePet1.id, malePet2.id, femalePet.id] } } }).catch(() => {});
    }
  });

  it('never writes or returns random/synthetic @customer.furora.in emails when order email is left blank', async () => {
    const { POST: postOrderHandler } = await import('../src/app/api/orders/route');
    const { GET: getCustomersHandler } = await import('../src/app/api/customers/route');
    const { isSyntheticPlaceholderEmail } = await import('../src/lib/email-utils');

    const res = await postOrderHandler(
      ctx.authRequest(
        'http://localhost:3000/api/orders',
        'POST',
        {
          categoryId: testOrder.categoryId,
          breedId: testOrder.breedId,
          customerName: 'Blank Email Buyer',
          customerContact: '9876001122',
          deliveryAddress: 'No Email Test St',
          customerEmail: '',
        },
        ctx.sales
      )
    );
    expect(res.status).toBe(201);
    const created = (await res.json()).data;

    try {
      expect(created.customerEmail).toBeNull();
      const dbOrder = await prisma.order.findUnique({ where: { id: created.id } });
      expect(dbOrder?.customerEmail).toBeNull();

      const custRes = await getCustomersHandler(
        ctx.authRequest('http://localhost:3000/api/customers', 'GET', undefined, ctx.admin)
      );
      expect(custRes.status).toBe(200);
      const custList = (await custRes.json()).data || [];
      for (const c of custList) {
        expect(isSyntheticPlaceholderEmail(c.email)).toBe(false);
        for (const o of c.customerOrders || []) {
          expect(isSyntheticPlaceholderEmail(o.customerEmail)).toBe(false);
        }
      }
    } finally {
      await prisma.auditLog.deleteMany({ where: { orderId: created.id } }).catch(() => {});
      await prisma.order.delete({ where: { id: created.id } }).catch(() => {});
      const tempCust = await prisma.user.findUnique({ where: { id: created.customerId } });
      if (tempCust && tempCust.email.endsWith('@customer.furora.in')) {
        await prisma.auditLog.deleteMany({ where: { userId: tempCust.id } }).catch(() => {});
        await prisma.user.delete({ where: { id: tempCust.id } }).catch(() => {});
      }
    }
  });

  it('syncs Admin customer updates across linked orders and ignores synthetic Order.customerEmail during OTP dispatch', async () => {
    const { PUT: putUserHandler } = await import('../src/app/api/users/[id]/route');
    const { resolveOrderCustomerEmail } = await import('../src/lib/email-utils');
    const { sanitizeOrderForRole } = await import('../src/lib/order-sanitizer');

    expect(
      resolveOrderCustomerEmail({
        customerEmail: 'legacy.123456@customer.furora.in',
        customerContact: '9876543210',
        customer: { email: 'real.buyer@example.com' },
      })
    ).toBe('real.buyer@example.com');

    const tempCust = await prisma.user.create({
      data: {
        email: `sync-old-${Date.now()}@customer.furora.in`,
        name: 'Old Sync Name',
        role: 'CUSTOMER',
        phone: '9000000001',
        address: 'Old Street, Chennai',
      },
    });
    const syncOrder = await createOrder({
      customerId: tempCust.id,
      customerName: tempCust.name,
      customerContact: tempCust.phone || '9000000001',
      deliveryAddress: tempCust.address || 'Old Street, Chennai',
      categoryId: testOrder.categoryId,
      breedId: testOrder.breedId,
      productOrPackage: 'Companion Package',
    });
    await prisma.order.update({
      where: { id: syncOrder.id },
      data: {
        agentId: ctx.agent1.id,
        status: 'READY_FOR_DELIVERY',
        customerEmail: 'stale.999999@customer.furora.in',
      },
    });

    try {
      const updatedEmail = `real-synced-${Date.now()}@example.com`;
      const putRes = await putUserHandler(
        ctx.authRequest(
          `http://localhost:3000/api/users/${tempCust.id}`,
          'PUT',
          {
            name: 'New Sync Name',
            email: updatedEmail,
            phone: '+919000000002',
            address: 'New Street, Bengaluru',
          },
          ctx.admin
        ),
        { params: Promise.resolve({ id: tempCust.id }) }
      );
      expect(putRes.status).toBe(200);
      const putBody = await putRes.json();
      expect(putBody.syncedOrdersCount).toBe(1);

      const dbOrder = await prisma.order.findUnique({ where: { id: syncOrder.id } });
      expect(dbOrder?.customerName).toBe('New Sync Name');
      expect(dbOrder?.customerEmail).toBe(updatedEmail);
      expect(dbOrder?.customerContact).toBe('+919000000002');
      expect(dbOrder?.deliveryAddress).toBe('New Street, Bengaluru');

      const otpRes = await sendDeliveryOtpHandler(
        ctx.authRequest(
          'http://localhost:3000/api/delivery/send-otp',
          'POST',
          { orderId: syncOrder.id },
          ctx.agent1
        )
      );
      expect(otpRes.status).toBe(200);
      const otpBody = await otpRes.json();
      expect(otpBody.data.customerEmail).toBe(updatedEmail);

      // Verify VENDOR role never receives customer object or customerEmail
      const vendorSafe = sanitizeOrderForRole(
        { ...dbOrder, customer: { id: tempCust.id, email: updatedEmail } },
        'VENDOR'
      );
      expect(vendorSafe.customer).toBeUndefined();
      expect(vendorSafe.customerEmail).toBeUndefined();
    } finally {
      resetRateLimit(`delivery_otp:${syncOrder.id}`);
      resetRateLimit(`delivery_otp_verify:${syncOrder.id}`);
      await prisma.auditLog.deleteMany({ where: { orderId: syncOrder.id } }).catch(() => {});
      await prisma.order.delete({ where: { id: syncOrder.id } }).catch(() => {});
      await prisma.auditLog.deleteMany({ where: { userId: tempCust.id } }).catch(() => {});
      await prisma.user.delete({ where: { id: tempCust.id } }).catch(() => {});
    }
  });

  it('records balance payment collection & payment proof during delivery, exposes to Customer QR & Admin, and hides from VENDOR', async () => {
    const { submitDeliveryCompletion } = await import('../src/lib/delivery-service');
    const { hashPassword } = await import('../src/lib/password');
    const { sanitizeOrderForRole } = await import('../src/lib/order-sanitizer');

    const balPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Fawn',
    });
    const balOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'Balance COD Buyer',
      customerContact: '9876543219',
      deliveryAddress: '10 Anna Nagar, Chennai',
      categoryId: testOrder.categoryId,
      breedId: testOrder.breedId,
      productOrPackage: 'Companion Package',
      totalAmount: 90000,
      advancePaid: 45000,
      paymentMode: 'ADVANCE_COD',
    });
    const otpHash = await hashPassword('654321');
    await prisma.order.update({
      where: { id: balOrder.id },
      data: {
        vendorId: ctx.vendor1.id,
        vendorAccepted: true,
        agentId: ctx.agent1.id,
        petId: balPet.id,
        status: 'READY_FOR_DELIVERY',
        deliveryOtpHash: otpHash,
        deliveryOtpExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    try {
      await expect(
        submitDeliveryCompletion({
          orderId: balOrder.id,
          agentId: ctx.agent1.id,
          photo: 'https://r2.example.com/pod-bal.jpg',
          customerIdCaptured: 'Aadhaar: XXXX XXXX 4289',
          signedDeliveryReport: 'https://r2.example.com/signed-bal.pdf',
          customerAcknowledgement: 'Accepted cleanly',
          deliveryOtp: '654321',
          balanceCollectedAmount: 45000,
          balancePaymentMethod: 'UPI',
          balancePaymentProofUrl: '',
        })
      ).rejects.toThrow(/Balance Payment Proof/);

      await expect(
        submitDeliveryCompletion({
          orderId: balOrder.id,
          agentId: ctx.agent1.id,
          photo: 'https://r2.example.com/pod-bal.jpg',
          customerIdCaptured: 'Aadhaar: XXXX XXXX 4289',
          signedDeliveryReport: 'https://r2.example.com/signed-bal.pdf',
          customerAcknowledgement: 'Accepted cleanly',
          deliveryOtp: '654321',
          balanceCollectedAmount: 50000,
          balancePaymentMethod: 'UPI',
          balancePaymentProofUrl: 'https://r2.example.com/bal-proof.jpg',
        })
      ).rejects.toThrow(/exceed remaining balance/);

      await submitDeliveryCompletion({
        orderId: balOrder.id,
        agentId: ctx.agent1.id,
        photo: 'https://r2.example.com/pod-bal.jpg',
        customerIdCaptured: 'Aadhaar: XXXX XXXX 4289',
        signedDeliveryReport: 'https://r2.example.com/signed-bal.pdf',
        customerAcknowledgement: 'Accepted cleanly',
        deliveryOtp: '654321',
        balanceCollectedAmount: 45000,
        balancePaymentMethod: 'UPI',
        balancePaymentRef: 'UTR998877',
        balancePaymentProofUrl: 'https://r2.example.com/bal-proof.jpg',
        extraDocuments: [
          { name: 'Microchip Handover Consent', fileUrl: 'https://r2.example.com/consent.pdf' },
        ],
      });

      const updated = await prisma.order.findUnique({
        where: { id: balOrder.id },
        include: { documents: true },
      });
      expect(updated?.advancePaid).toBe(90000);
      expect(updated?.paymentStatus).toBe('PAID');

      // Guard 1: Settling payout cannot silently mutate an existing agreed Breeder Quote (procurementCost)
      await prisma.order.update({
        where: { id: balOrder.id },
        data: { procurementCost: 20000, vendorPayoutStatus: 'ELIGIBLE_FOR_PAYOUT' },
      });
      const badPayoutRes = await putOrderHandler(
        ctx.authRequest(
          `http://localhost:3000/api/orders/${balOrder.id}`,
          'PUT',
          {
            procurementCost: 22000,
            vendorPayoutStatus: 'SETTLED',
            vendorPayoutRef: 'UTR-BAD-QUOTE',
          },
          ctx.admin
        ),
        { params: { id: balOrder.id } }
      );
      expect(badPayoutRes.status).toBe(400);
      const afterBadPayout = await prisma.order.findUnique({ where: { id: balOrder.id } });
      expect(afterBadPayout?.procurementCost).toBe(20000);
      expect(afterBadPayout?.vendorPayoutStatus).toBe('ELIGIBLE_FOR_PAYOUT');

      // Guard 2: Delivery Agent cannot record any extra balance payment when dueBalance === 0
      const zeroDueOtpHash = await hashPassword('654321');
      await prisma.order.update({
        where: { id: balOrder.id },
        data: {
          status: 'READY_FOR_DELIVERY',
          deliveryOtpHash: zeroDueOtpHash,
          deliveryOtpExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });
      await expect(
        submitDeliveryCompletion({
          orderId: balOrder.id,
          agentId: ctx.agent1.id,
          photo: 'https://r2.example.com/pod-bal.jpg',
          customerIdCaptured: 'Aadhaar: XXXX XXXX 4289',
          signedDeliveryReport: 'https://r2.example.com/signed-bal.pdf',
          customerAcknowledgement: 'Accepted cleanly',
          deliveryOtp: '654321',
          balanceCollectedAmount: 2000,
          balancePaymentMethod: 'UPI',
          balancePaymentProofUrl: 'https://r2.example.com/extra-proof.jpg',
        })
      ).rejects.toThrow(/No remaining balance/);
      await prisma.order.update({
        where: { id: balOrder.id },
        data: { status: 'DELIVERY_COMPLETED', deliveryOtpHash: null, deliveryOtpExpiresAt: null },
      });

      const proofDoc = updated?.documents.find((d) => d.type === 'BALANCE_PAYMENT_PROOF');
      expect(proofDoc?.fileUrl).toBe('https://r2.example.com/bal-proof.jpg');
      expect(proofDoc?.visibility).toBe('CUSTOMER_VISIBLE');
      const extraDelDoc = updated?.documents.find((d) => d.type === 'DELIVERY_EXTRA_DOCUMENT');
      expect(extraDelDoc?.fileName).toBe('Microchip Handover Consent');

      // VENDOR must NOT see BALANCE_PAYMENT_PROOF or DELIVERY_EXTRA_DOCUMENT
      const vendorSafe = sanitizeOrderForRole(updated, 'VENDOR');
      expect((vendorSafe.documents || []).some((d: any) => d.type === 'BALANCE_PAYMENT_PROOF')).toBe(false);
      expect((vendorSafe.documents || []).some((d: any) => d.type === 'DELIVERY_EXTRA_DOCUMENT')).toBe(false);

      // Customer QR record MUST include BALANCE_PAYMENT_PROOF, DELIVERY_EXTRA_DOCUMENT, and zero balanceDue
      const qrToken = generateQrAccessToken(balOrder.orderId, 'RECORD');
      const qrRes = await getRecordHandler(
        ctx.authRequest(`http://localhost:3000/api/records/${balOrder.orderId}?t=${encodeURIComponent(qrToken)}`, 'GET'),
        { params: { orderId: balOrder.orderId } }
      );
      expect(qrRes.status).toBe(200);
      const qrData = (await qrRes.json()).data;
      expect(qrData.balanceDue).toBe(0);
      expect(qrData.advancePaid).toBe(90000);
      expect(qrData.verifiedDocuments.some((d: any) => d.type === 'BALANCE_PAYMENT_PROOF')).toBe(true);
      expect(qrData.verifiedDocuments.some((d: any) => d.type === 'DELIVERY_EXTRA_DOCUMENT' && d.fileName === 'Microchip Handover Consent')).toBe(true);
    } finally {
      resetRateLimit(`delivery_otp_verify:${balOrder.id}`);
      await prisma.certificate.deleteMany({ where: { orderId: balOrder.id } }).catch(() => {});
      await prisma.deliveryRecord.deleteMany({ where: { orderId: balOrder.id } }).catch(() => {});
      await prisma.document.deleteMany({ where: { orderId: balOrder.id } }).catch(() => {});
      await prisma.auditLog.deleteMany({ where: { orderId: balOrder.id } }).catch(() => {});
      await prisma.order.delete({ where: { id: balOrder.id } }).catch(() => {});
      await prisma.pet.delete({ where: { id: balPet.id } }).catch(() => {});
    }
  });
});
