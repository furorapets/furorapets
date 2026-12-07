import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder, linkPetToOrder } from '../src/lib/order-service';
import { POST as deliveryHandler } from '../src/app/api/delivery/route';
import { hashPassword } from '../src/lib/password';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 9: Delivery Workflow & Proof of Delivery Report', () => {
  const ctx = new TestSuiteContext('p9');
  let testPet: any;
  let testOrder: any;
  const testOtp = '654321';

  beforeAll(async () => {
    await ctx.init();

    testPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Chocolate',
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
        status: 'READY_FOR_DELIVERY',
        deliveryOtpHash: await hashPassword(testOtp),
        deliveryOtpExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('should reject delivery submission if mandatory fields or OTP are missing', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/delivery',
      'POST',
      { orderId: testOrder.id },
      ctx.agent1
    );
    const res = await deliveryHandler(req);
    expect(res.status).toBe(400);
  });

  it('should complete delivery with valid OTP, advance statuses to DELIVERY_COMPLETED and DELIVERED, and save DeliveryRecord', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/delivery',
      'POST',
      {
        orderId: testOrder.id,
        photo: 'https://storage.furora.com/delivery/handoff.jpg',
        customerIdCaptured: 'AADHAAR-8833-2211',
        signedDeliveryReport: 'https://storage.furora.com/delivery/signed-report.pdf',
        customerAcknowledgement: 'Customer verified pet health and accepted delivery.',
        photoWithCustomer: 'https://storage.furora.com/delivery/customer_pet.jpg',
        deliveryOtp: testOtp,
      },
      ctx.agent1
    );

    const res = await deliveryHandler(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.order.status).toBe('DELIVERY_COMPLETED');

    const refreshedOrder = await prisma.order.findUnique({
      where: { id: testOrder.id },
      include: { deliveryRecord: true },
    });
    expect(refreshedOrder?.status).toBe('DELIVERY_COMPLETED');
    expect(refreshedOrder?.deliveryRecord?.customerIdCaptured).toBe('AADHAAR-8833-2211');

    const refreshedPet = await prisma.pet.findUnique({
      where: { id: testPet.id },
    });
    expect(refreshedPet?.status).toBe('DELIVERED');
  });

  it('Terminal state: DELIVERY_COMPLETED cannot transition to earlier states without error', async () => {
    const { validateOrderTransition } = await import('../src/lib/state-machine');
    expect(() => validateOrderTransition('DELIVERY_COMPLETED', 'READY_FOR_DELIVERY')).toThrow(
      /Invalid Order status transition/
    );
  });
});
