import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder } from '../src/lib/order-service';
import { PUT as updateOrderHandler } from '../src/app/api/orders/[id]/route';
import { POST as vendorResponseHandler } from '../src/app/api/orders/[id]/vendor-response/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 5: Vendor Flow — Assignment, Accept/Reject, & Pet Allocation', () => {
  const ctx = new TestSuiteContext('p5');
  let vendor1Pet: any;
  let vendor2Pet: any;
  let testOrder: any;

  beforeAll(async () => {
    await ctx.init();

    vendor1Pet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Fawn',
    });

    vendor2Pet = await ctx.createTestPet({
      vendorId: ctx.vendor2.id,
      createdById: ctx.vendor2.id,
      sex: 'Female',
      colour: 'Cream',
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
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('Admin assigns order to Vendor 1 -> VENDOR_ASSIGNED', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder.id}`,
      'PUT',
      { vendorId: ctx.vendor1.id, procurementCost: 25000 },
      ctx.admin
    );
    const res = await updateOrderHandler(req, { params: { id: testOrder.id } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.vendorId).toBe(ctx.vendor1.id);
    expect(body.data.status).toBe('VENDOR_ASSIGNED');
  });

  it('Vendor 2 cannot respond to an order assigned to Vendor 1 (Vendor isolation)', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder.id}/vendor-response`,
      'POST',
      { action: 'ACCEPT', petId: vendor2Pet.id },
      ctx.vendor2
    );
    const res = await vendorResponseHandler(req, { params: { id: testOrder.id } });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('not assigned to your breeder facility');
  });

  it('Vendor 1 can REJECT order -> VENDOR_REJECTED', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder.id}/vendor-response`,
      'POST',
      { action: 'REJECT', rejectionReason: 'Temporarily out of puppies' },
      ctx.vendor1
    );
    const res = await vendorResponseHandler(req, { params: { id: testOrder.id } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe('VENDOR_REJECTED');
  });

  it('Admin reassigns to Vendor 2; Vendor 2 accepts (VENDOR_ACCEPTED) then allocates own pet (PET_ASSIGNED)', async () => {
    const reqAssign = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder.id}`,
      'PUT',
      { vendorId: ctx.vendor2.id, procurementCost: 26000 },
      ctx.admin
    );
    const resAssign = await updateOrderHandler(reqAssign, { params: { id: testOrder.id } });
    expect(resAssign.status).toBe(200);
    expect((await resAssign.json()).data.status).toBe('VENDOR_ASSIGNED');

    // Step A: Breeder confirms acceptance -> VENDOR_ACCEPTED
    const reqStepA = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder.id}/vendor-response`,
      'POST',
      { action: 'ACCEPT' },
      ctx.vendor2
    );
    const resStepA = await vendorResponseHandler(reqStepA, { params: { id: testOrder.id } });
    expect(resStepA.status).toBe(200);
    expect((await resStepA.json()).data.status).toBe('VENDOR_ACCEPTED');

    // Step B Guard: Vendor 2 cannot assign Vendor 1 pet
    const reqIllegalPet = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder.id}/vendor-response`,
      'POST',
      { action: 'ACCEPT', petId: vendor1Pet.id },
      ctx.vendor2
    );
    const resIllegalPet = await vendorResponseHandler(reqIllegalPet, { params: { id: testOrder.id } });
    expect(resIllegalPet.status).toBe(403);

    // Step B Success: Vendor 2 allocates their own pet -> PET_ASSIGNED
    const reqAccept = ctx.authRequest(
      `http://localhost:3000/api/orders/${testOrder.id}/vendor-response`,
      'POST',
      { action: 'ACCEPT', petId: vendor2Pet.id },
      ctx.vendor2
    );
    const resAccept = await vendorResponseHandler(reqAccept, { params: { id: testOrder.id } });
    expect(resAccept.status).toBe(200);
    const dataAccept = (await resAccept.json()).data;
    expect(dataAccept.status).toBe('PET_ASSIGNED');
    expect(dataAccept.petId).toBe(vendor2Pet.id);

    const refreshedPet = await prisma.pet.findUnique({ where: { id: vendor2Pet.id } });
    expect(refreshedPet?.status).toBe('ASSIGNED_TO_ORDER');
  });
});
