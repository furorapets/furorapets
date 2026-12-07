import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { generateOrderId } from '../src/lib/id-generator';
import { createOrder, linkPetToOrder } from '../src/lib/order-service';
import { POST as createOrderHandler, GET as listOrdersHandler } from '../src/app/api/orders/route';
import { PUT as updateOrderHandler } from '../src/app/api/orders/[id]/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 4: Customer Ordering & Order-Pet Permanent Linking', () => {
  const ctx = new TestSuiteContext('p4');
  let testPet1: any;
  let testPet2: any;

  beforeAll(async () => {
    await ctx.init();
    testPet1 = await ctx.createTestPet({
      inventoryOwner: 'FURORA',
      vendorId: null,
      createdById: ctx.admin.id,
      sex: 'Male',
      colour: 'Golden',
    });
    testPet2 = await ctx.createTestPet({
      inventoryOwner: 'FURORA',
      vendorId: null,
      createdById: ctx.admin.id,
      sex: 'Female',
      colour: 'White',
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('should auto-generate sequential Order IDs with FUR-ORD-###### format', async () => {
    const id1 = await generateOrderId();
    const id2 = await generateOrderId();
    expect(id1).toMatch(/^FUR-ORD-\d{6}$/);
    expect(id2).toMatch(/^FUR-ORD-\d{6}$/);
    expect(id1).not.toBe(id2);
  });

  it('should create customer self-order with PENDING paymentStatus and ORDER_RECEIVED status', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/orders',
      'POST',
      {
        categoryId: ctx.category.id,
        breedId: ctx.breed.id,
        productOrPackage: 'Premium Puppy Package',
        customerName: ctx.customer1.name,
        customerContact: '+91 9876543216',
        deliveryAddress: 'Indiranagar, Bangalore',
        // Attempting to spoof PAID status from customer session must be overridden server-side
        paymentStatus: 'PAID',
      },
      ctx.customer1
    );

    const res = await createOrderHandler(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    ctx.trackOrder(body.data.id);
    expect(body.data.orderId).toMatch(/^FUR-ORD-\d{6}$/);
    expect(body.data.status).toBe('ORDER_RECEIVED');
    expect(body.data.paymentStatus).toBe('PENDING');
    expect(body.data.petId).toBeNull();
  });

  it('should permanently link pet to order and reject reassignment during normal flow', async () => {
    const order = await createOrder({
      customerId: ctx.customer1.id,
      customerName: ctx.customer1.name,
      customerContact: '+91 9876543216',
      deliveryAddress: 'Indiranagar, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Standard Package',
    });
    ctx.trackOrder(order.id);

    const updated = await linkPetToOrder(order.id, testPet1.id, ctx.admin.id);
    expect(updated.petId).toBe(testPet1.id);
    expect(updated.status).toBe('PET_ASSIGNED');

    const refreshedPet1 = await prisma.pet.findUnique({ where: { id: testPet1.id } });
    expect(refreshedPet1?.status).toBe('ASSIGNED_TO_ORDER');

    const relinkReq = ctx.authRequest(
      `http://localhost:3000/api/orders/${order.id}`,
      'PUT',
      { petId: testPet2.id },
      ctx.admin
    );
    const relinkRes = await updateOrderHandler(relinkReq, { params: { id: order.id } });
    expect(relinkRes.status).toBe(400);
    const errorBody = await relinkRes.json();
    expect(errorBody.error).toContain('Permanent Link Violation');

    const orderAfter = await prisma.order.findUnique({ where: { id: order.id } });
    expect(orderAfter?.petId).toBe(testPet1.id);
  });

  it('Customer scoping: Customer only sees own orders', async () => {
    const reqCust2 = ctx.authRequest(
      'http://localhost:3000/api/orders',
      'GET',
      undefined,
      ctx.customer2
    );
    const resCust2 = await listOrdersHandler(reqCust2);
    const dataCust2 = await resCust2.json();

    for (const o of dataCust2.data) {
      expect(o.customerId).toBe(ctx.customer2.id);
    }
  });
});
