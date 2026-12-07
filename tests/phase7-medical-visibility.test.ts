import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder, linkPetToOrder } from '../src/lib/order-service';
import { submitMedicalExamination } from '../src/lib/medical-service';
import { GET as listDocumentsHandler } from '../src/app/api/documents/route';
import { PUT as updateOrderHandler } from '../src/app/api/orders/[id]/route';
import { POST as resolveMedicalHandler } from '../src/app/api/medical/resolve/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 7: Medical Examination & Document Visibility Engine', () => {
  const ctx = new TestSuiteContext('p7');
  let testPet: any;
  let testPetReplacement: any;
  let testOrder: any;

  beforeAll(async () => {
    await ctx.init();

    testPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Golden',
    });

    testPetReplacement = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'White',
    });

    testOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: ctx.customer1.name,
      customerContact: '+91 9876543216',
      deliveryAddress: 'Indiranagar, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Standard Package',
    });
    ctx.trackOrder(testOrder.id);

    await prisma.order.update({
      where: { id: testOrder.id },
      data: { vendorId: ctx.vendor1.id, vendorAccepted: true },
    });
    await linkPetToOrder(testOrder.id, testPet.id, ctx.admin.id);
    await prisma.order.update({
      where: { id: testOrder.id },
      data: {
        agentId: ctx.agent1.id,
        status: 'MEDICAL_CHECK',
      },
    });

    const visibilities = [
      'ADMIN_ONLY',
      'INTERNAL_FURORA',
      'VENDOR_VISIBLE',
      'CUSTOMER_VISIBLE',
      'DELIVERY_AGENT_VISIBLE',
    ];

    for (const vis of visibilities) {
      await prisma.document.create({
        data: {
          orderId: testOrder.id,
          petId: testPet.id,
          type: 'MEDICAL_REPORT',
          visibility: vis,
          fileName: `report-${vis.toLowerCase()}.pdf`,
          fileUrl: `https://storage.furora.com/docs/${vis.toLowerCase()}.pdf`,
          uploadedById: ctx.admin.id,
        },
      });
    }
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('Central Document Visibility Engine: Admin sees all 5 visibility levels', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/documents?orderId=${testOrder.id}`,
      'GET',
      undefined,
      ctx.admin
    );
    const res = await listDocumentsHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.length).toBe(5);
  });

  it('Central Document Visibility Engine: Customer strictly ONLY sees CUSTOMER_VISIBLE documents', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/documents?orderId=${testOrder.id}`,
      'GET',
      undefined,
      ctx.customer1
    );
    const res = await listDocumentsHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.data.length).toBe(1);
    expect(body.data[0].visibility).toBe('CUSTOMER_VISIBLE');
  });

  it('Central Document Visibility Engine: Vendor sees VENDOR_VISIBLE and CUSTOMER_VISIBLE, but not INTERNAL or ADMIN_ONLY', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/documents?orderId=${testOrder.id}`,
      'GET',
      undefined,
      ctx.vendor1
    );
    const res = await listDocumentsHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    const visList = body.data.map((d: any) => d.visibility);
    expect(visList).toContain('VENDOR_VISIBLE');
    expect(visList).toContain('CUSTOMER_VISIBLE');
    expect(visList).not.toContain('ADMIN_ONLY');
    expect(visList).not.toContain('INTERNAL_FURORA');
  });

  it('Medical Examination APPROVED transitions Order to MEDICAL_APPROVED, unlocks payout, and departs to READY_FOR_DELIVERY', async () => {
    const res = await submitMedicalExamination({
      orderId: testOrder.id,
      petId: testPet.id,
      actorId: ctx.agent1.id,
      result: 'APPROVED',
      vetClinicName: 'Partner Specialty Clinic',
      vetDoctorName: 'Dr. Veterinarian',
      parvoTestResult: 'NEGATIVE',
      distemperTestResult: 'NEGATIVE',
      coronaTestResult: 'NEGATIVE',
    });

    expect(res.order.status).toBe('MEDICAL_APPROVED');
    expect(res.order.pet?.status).toBe('MEDICAL_APPROVED');
    expect(res.order.vendorPayoutStatus).toBe('ELIGIBLE_FOR_PAYOUT');

    const departReq = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder.id}`,
      'PUT',
      { action: 'AGENT_DEPART_DELIVERY' },
      ctx.agent1
    );
    const departRes = await updateOrderHandler(departReq, { params: { id: testOrder.id } });
    expect(departRes.status).toBe(200);
    expect((await departRes.json()).data.status).toBe('READY_FOR_DELIVERY');
  });

  it('Medical Examination FAILED transitions Order to MEDICAL_FAILED, Pet to RETURNED, and voids payout', async () => {
    await prisma.order.update({
      where: { id: testOrder.id },
      data: { status: 'MEDICAL_CHECK', vendorPayoutStatus: 'PENDING_PICKUP' },
    });

    const res = await submitMedicalExamination({
      orderId: testOrder.id,
      petId: testPet.id,
      actorId: ctx.agent1.id,
      result: 'FAILED',
      reason: 'Parvovirus test positive during quarantine',
      proofDocs: ['https://storage.furora.com/proof/parvo_test.pdf'],
    });

    expect(res.order.status).toBe('MEDICAL_FAILED');
    expect(res.order.pet?.status).toBe('RETURNED');
    expect(res.order.vendorPayoutStatus).toBe('REFUNDED');
  });

  it('Admin Medical Failure Resolution: Reassign to replacement pet is allowed in MEDICAL_FAILED state', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/medical/resolve',
      'POST',
      {
        orderId: testOrder.id,
        decision: 'REASSIGN',
        newPetId: testPetReplacement.id,
      },
      ctx.admin
    );

    const res = await resolveMedicalHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.petId).toBe(testPetReplacement.id);
    expect(body.data.status).toBe('PET_ASSIGNED');
  });
});
