import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { createOrder, linkPetToOrder } from '@/lib/order-service';
import { submitPickupInspection } from '@/lib/inspection-service';
import { submitMedicalExamination } from '@/lib/medical-service';
import { submitDeliveryCompletion } from '@/lib/delivery-service';
import { PUT as updateOrderHandler } from '@/app/api/orders/[id]/route';
import { POST as vendorResponseHandler } from '@/app/api/orders/[id]/vendor-response/route';
import { hashPassword } from '@/lib/password';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('End-to-End 11-Step Order Status Flow', () => {
  const ctx = new TestSuiteContext('e2e');
  let pet1: any;

  beforeAll(async () => {
    await ctx.init();
    pet1 = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Golden / White',
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('1. should create an Ad Campaign order (ORDER_RECEIVED) and assign breeder (VENDOR_ASSIGNED)', async () => {
    const order = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'Rohit Verma',
      customerContact: '+91 9988776655',
      deliveryAddress: 'Flat 402, Marvel Heights, Indiranagar, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Show Quality Pedigree Puppy Package',
      orderSource: 'AD_CAMPAIGN',
      adCampaign: 'Instagram PuppyFest #2',
      advancePaid: 15000,
      paymentMode: 'ADVANCE_COD',
      paymentStatus: 'PAID',
    });
    ctx.trackOrder(order.id);

    expect(order.orderId).toBeDefined();
    expect(order.status).toBe('ORDER_RECEIVED');
    expect(order.orderSource).toBe('AD_CAMPAIGN');
    expect(order.adCampaign).toBe('Instagram PuppyFest #2');
    expect(order.advancePaid).toBe(15000);
    expect(order.paymentMode).toBe('ADVANCE_COD');

    const assignRes = await updateOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${order.id}`,
        'PUT',
        { vendorId: ctx.vendor1.id, procurementCost: 22000 },
        ctx.admin
      ),
      { params: { id: order.id } }
    );
    expect(assignRes.status).toBe(200);
    expect((await assignRes.json()).data.status).toBe('VENDOR_ASSIGNED');
  });

  it('2. should allow breeder 2-step acceptance (VENDOR_ACCEPTED -> PET_ASSIGNED) with kennel docs', async () => {
    const order = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'Priya Sundaram',
      customerContact: '+91 9123456789',
      deliveryAddress: 'HSR Layout Sector 2, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Companion Animal Standard Package',
      orderSource: 'AD_CAMPAIGN',
      adCampaign: 'Google Ads Bangalore',
    });
    ctx.trackOrder(order.id);

    await prisma.order.update({
      where: { id: order.id },
      data: { vendorId: ctx.vendor1.id, status: 'VENDOR_ASSIGNED', procurementCost: 20000 },
    });

    // Step 3: VENDOR_ACCEPTED
    const acceptRes = await vendorResponseHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${order.id}/vendor-response`,
        'POST',
        { action: 'ACCEPT' },
        ctx.vendor1
      ),
      { params: { id: order.id } }
    );
    expect(acceptRes.status).toBe(200);
    expect((await acceptRes.json()).data.status).toBe('VENDOR_ACCEPTED');

    // Step 4: PET_ASSIGNED
    const linked = await linkPetToOrder(order.id, pet1.id, ctx.vendor1.id);
    expect(linked.status).toBe('PET_ASSIGNED');
    expect(linked.petId).toBe(pet1.id);

    await prisma.document.create({
      data: {
        petId: pet1.id,
        orderId: order.id,
        type: 'KENNEL_VACCINATION_CARD',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: 'Breeder Puppy Vaccination Card.pdf',
        fileUrl: 'https://images.unsplash.com/photo-1576765608535-5f04d1e3f289',
        uploadedById: ctx.vendor1.id,
      },
    });
    await prisma.document.create({
      data: {
        petId: pet1.id,
        orderId: order.id,
        type: 'KENNEL_DEWORMING_RECORD',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: 'Breeder Deworming Schedule.pdf',
        fileUrl: 'https://images.unsplash.com/photo-1584515979956-d9f6e5d09982',
        uploadedById: ctx.vendor1.id,
      },
    });

    const docs = await prisma.document.findMany({ where: { orderId: order.id } });
    expect(docs.length).toBeGreaterThanOrEqual(2);
  });

  it('3. should execute the full 11-step custody chain: Pickup -> Clinic -> Clearance -> Ready -> Handover', async () => {
    const dedicatedPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Female',
      colour: 'Pure White',
    });

    const order = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'Sunil Nair',
      customerContact: '+91 9888877777',
      deliveryAddress: 'Koramangala 4th Block, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Full Health Guarantee Package',
    });
    ctx.trackOrder(order.id);

    // Step 2-4: VENDOR_ASSIGNED -> VENDOR_ACCEPTED -> PET_ASSIGNED
    await prisma.order.update({
      where: { id: order.id },
      data: { vendorId: ctx.vendor1.id, vendorAccepted: true, procurementCost: 24000, status: 'VENDOR_ACCEPTED' },
    });
    await linkPetToOrder(order.id, dedicatedPet.id, ctx.vendor1.id);

    // Step 5: PICKUP_ASSIGNED
    const resPickupAssign = await updateOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${order.id}`,
        'PUT',
        { agentId: ctx.agent1.id },
        ctx.admin
      ),
      { params: { id: order.id } }
    );
    expect(resPickupAssign.status).toBe(200);
    expect((await resPickupAssign.json()).data.status).toBe('PICKUP_ASSIGNED');

    // Step 6: PICKUP_INSPECTION
    const resArriveKennel = await updateOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${order.id}`,
        'PUT',
        { action: 'AGENT_ARRIVE_KENNEL' },
        ctx.agent1
      ),
      { params: { id: order.id } }
    );
    expect(resArriveKennel.status).toBe(200);
    expect((await resArriveKennel.json()).data.status).toBe('PICKUP_INSPECTION');

    // Step 7: PICKUP_ACCEPTED (payout still HELD/PENDING_PICKUP until MEDICAL_APPROVED)
    const inspection = await submitPickupInspection({
      orderId: order.id,
      agentId: ctx.agent1.id,
      photos: ['https://images.unsplash.com/photo-1543466835-00a7907e9de1'],
      notes: 'Kennel pickup inspected. Microchip verified, puppy is energetic.',
      physicalCondition: '10/10 health points verified at breeding facility',
      result: 'ACCEPT',
    });
    expect(inspection.result).toBe('ACCEPT');

    const orderPostPickup = await prisma.order.findUnique({ where: { id: order.id } });
    expect(orderPostPickup?.status).toBe('PICKUP_ACCEPTED');
    expect(orderPostPickup?.vendorPayoutStatus).not.toBe('ELIGIBLE_FOR_PAYOUT');

    // Step 8: MEDICAL_CHECK
    const resArriveClinic = await updateOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${order.id}`,
        'PUT',
        { action: 'AGENT_ARRIVE_CLINIC' },
        ctx.agent1
      ),
      { params: { id: order.id } }
    );
    expect(resArriveClinic.status).toBe(200);
    expect((await resArriveClinic.json()).data.status).toBe('MEDICAL_CHECK');

    // Step 9: MEDICAL_APPROVED (unlocks vendor payout)
    const medResult = await submitMedicalExamination({
      orderId: order.id,
      petId: dedicatedPet.id,
      actorId: ctx.agent1.id,
      result: 'APPROVED',
      vetClinicName: 'Partner Specialty Clinic',
      vetDoctorName: 'Dr. Duty Officer',
      proofDocs: ['https://images.unsplash.com/photo-1576765608535-5f04d1e3f289'],
      documents: [
        {
          type: 'VET_MEDICAL_CERTIFICATE',
          visibility: 'CUSTOMER_VISIBLE',
          fileName: 'Veterinary Medical Clearance.pdf',
          fileUrl: 'https://images.unsplash.com/photo-1576765608535-5f04d1e3f289',
        },
        {
          type: 'VET_VIRAL_TEST_REPORT',
          visibility: 'CUSTOMER_VISIBLE',
          fileName: 'Rapid Viral Antigen Screening.pdf',
          fileUrl: 'https://images.unsplash.com/photo-1576765608535-5f04d1e3f289',
        },
      ],
    });
    expect(medResult.order.status).toBe('MEDICAL_APPROVED');
    expect(medResult.order.vendorPayoutStatus).toBe('ELIGIBLE_FOR_PAYOUT');

    // Step 10: READY_FOR_DELIVERY
    const resDepart = await updateOrderHandler(
      ctx.authRequest(
        `http://localhost:3000/api/orders/${order.id}`,
        'PUT',
        { action: 'AGENT_DEPART_DELIVERY' },
        ctx.agent1
      ),
      { params: { id: order.id } }
    );
    expect(resDepart.status).toBe(200);
    expect((await resDepart.json()).data.status).toBe('READY_FOR_DELIVERY');

    // Step 11: DELIVERY_COMPLETED
    const testOtp = '654321';
    await prisma.order.update({
      where: { id: order.id },
      data: {
        deliveryOtpHash: await hashPassword(testOtp),
        deliveryOtpExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    const pod = await submitDeliveryCompletion({
      orderId: order.id,
      agentId: ctx.agent1.id,
      photo: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1',
      photoWithCustomer: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1',
      customerIdCaptured: 'GOV-AADHAAR-99881122',
      signedDeliveryReport: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1',
      customerAcknowledgement: 'Recipient confirms delivery of healthy companion puppy with complete provenance documentation.',
      deliveryOtp: testOtp,
    });
    expect(pod.order.status).toBe('DELIVERY_COMPLETED');

    const orderDocs = await prisma.document.findMany({
      where: { orderId: order.id, visibility: 'CUSTOMER_VISIBLE' },
    });
    expect(orderDocs.length).toBeGreaterThanOrEqual(4);
  });
});
