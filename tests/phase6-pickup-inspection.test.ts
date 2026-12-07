import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder, linkPetToOrder } from '../src/lib/order-service';
import { POST as inspectionHandler } from '../src/app/api/inspection/route';
import { PUT as updateOrderHandler } from '../src/app/api/orders/[id]/route';
import { GET as getAgentOrderHandler } from '../src/app/api/agent/current-order/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 6: Pickup & Inspection — Scoped Access & Accept/Fail Branching', () => {
  const ctx = new TestSuiteContext('p6');
  let testPet1: any;
  let testOrder1: any;
  let testPet2: any;
  let testOrder2: any;

  beforeAll(async () => {
    await ctx.init();

    testPet1 = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Golden',
    });

    testOrder1 = await createOrder({
      customerId: ctx.customer1.id,
      customerName: ctx.customer1.name,
      customerContact: '+91 9876543216',
      deliveryAddress: 'Indiranagar, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Standard Package',
    });
    ctx.trackOrder(testOrder1.id);

    await prisma.order.update({
      where: { id: testOrder1.id },
      data: { vendorId: ctx.vendor1.id, vendorAccepted: true },
    });
    await linkPetToOrder(testOrder1.id, testPet1.id, ctx.admin.id);
    await prisma.order.update({
      where: { id: testOrder1.id },
      data: { agentId: ctx.agent1.id, status: 'PICKUP_ASSIGNED' },
    });

    testPet2 = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Female',
      colour: 'White',
    });

    testOrder2 = await createOrder({
      customerId: ctx.customer1.id,
      customerName: ctx.customer1.name,
      customerContact: '+91 9876543216',
      deliveryAddress: 'Indiranagar, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Standard Package',
    });
    ctx.trackOrder(testOrder2.id);

    await prisma.order.update({
      where: { id: testOrder2.id },
      data: { vendorId: ctx.vendor1.id, vendorAccepted: true },
    });
    await linkPetToOrder(testOrder2.id, testPet2.id, ctx.admin.id);
    await prisma.order.update({
      where: { id: testOrder2.id },
      data: { agentId: ctx.agent1.id, status: 'PICKUP_ASSIGNED' },
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('Agent scoped access: Agent 2 cannot inspect order assigned to Agent 1', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/inspection',
      'POST',
      {
        orderId: testOrder1.id,
        result: 'ACCEPT',
        physicalCondition: 'Healthy',
        notes: 'Good condition',
        photos: ['https://example.com/p1.jpg'],
      },
      ctx.agent2
    );
    const res = await inspectionHandler(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('strictly unauthorized');
  });

  it('Agent 1 current order API strictly returns assigned order', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/agent/current-order',
      'GET',
      undefined,
      ctx.agent1
    );
    const res = await getAgentOrderHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.agentId).toBe(ctx.agent1.id);
  });

  it('Successful inspection (ACCEPT) transitions Order to PICKUP_ACCEPTED and Pet to IN_TRANSIT, then clinic check-in to MEDICAL_CHECK', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/inspection',
      'POST',
      {
        orderId: testOrder1.id,
        result: 'ACCEPT',
        physicalCondition: 'Active, clear eyes, good hydration',
        notes: 'Inspection passed at breeder facility',
        photos: ['https://example.com/photo1.jpg'],
      },
      ctx.agent1
    );

    const res = await inspectionHandler(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.result).toBe('ACCEPT');

    const refreshedOrder = await prisma.order.findUnique({ where: { id: testOrder1.id } });
    expect(refreshedOrder?.status).toBe('PICKUP_ACCEPTED');

    const refreshedPet = await prisma.pet.findUnique({ where: { id: testPet1.id } });
    expect(refreshedPet?.status).toBe('IN_TRANSIT');

    // Check in at Veterinary Clinic -> MEDICAL_CHECK + MEDICAL_PENDING
    const reqArriveClinic = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder1.id}`,
      'PUT',
      { action: 'AGENT_ARRIVE_CLINIC' },
      ctx.agent1
    );
    const resClinic = await updateOrderHandler(reqArriveClinic, { params: { id: testOrder1.id } });
    expect(resClinic.status).toBe(200);
    const clinicOrder = (await resClinic.json()).data;
    expect(clinicOrder.status).toBe('MEDICAL_CHECK');

    const refreshedPetClinic = await prisma.pet.findUnique({ where: { id: testPet1.id } });
    expect(refreshedPetClinic?.status).toBe('MEDICAL_PENDING');
  });

  it('Failed inspection (FAIL) requires failureReason and transitions Order to INSPECTION_FAILED and Pet to RETURNED', async () => {
    const reqNoReason = ctx.authRequest(
      'http://localhost:3000/api/inspection',
      'POST',
      {
        orderId: testOrder2.id,
        result: 'FAIL',
        physicalCondition: 'Lethargic',
        notes: 'Puppy not feeling well',
      },
      ctx.agent1
    );
    const resNoReason = await inspectionHandler(reqNoReason);
    expect(resNoReason.status).toBe(400);

    const reqFail = ctx.authRequest(
      'http://localhost:3000/api/inspection',
      'POST',
      {
        orderId: testOrder2.id,
        result: 'FAIL',
        physicalCondition: 'Signs of skin rash and lethargy',
        notes: 'Pet rejected at physical inspection',
        failureReason: 'Physical rash observed on belly; breeder notified',
        photos: ['https://example.com/rash.jpg'],
      },
      ctx.agent1
    );
    const resFail = await inspectionHandler(reqFail);
    expect(resFail.status).toBe(201);

    const refreshedOrder = await prisma.order.findUnique({ where: { id: testOrder2.id } });
    expect(refreshedOrder?.status).toBe('INSPECTION_FAILED');

    const refreshedPet = await prisma.pet.findUnique({ where: { id: testPet2.id } });
    expect(refreshedPet?.status).toBe('RETURNED');
  });
});
