import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder } from '../src/lib/order-service';
import { GET as listPetsHandler } from '../src/app/api/pets/route';
import { GET as getPetHandler } from '../src/app/api/pets/[id]/route';
import { GET as getOrdersHandler } from '../src/app/api/orders/route';
import { POST as postMedicalHandler } from '../src/app/api/medical/route';
import { GET as getAuditHandler } from '../src/app/api/audit/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 3: Internal Views — Sales Scoping, Privacy & Admin Views', () => {
  const ctx = new TestSuiteContext('p3');
  let availablePet: any;
  let nonAvailablePet: any;
  let assignedOrder: any;

  beforeAll(async () => {
    await ctx.init();

    availablePet = await ctx.createTestPet({
      inventoryOwner: 'FURORA',
      vendorId: null,
      createdById: ctx.admin.id,
      fatherName: 'Champion Duke',
      fatherPhoto: 'https://example.com/father.jpg',
      fatherDocs: JSON.stringify(['https://example.com/private-contract.pdf']),
      motherName: 'Lady Bella',
      motherPhoto: 'https://example.com/mother.jpg',
      motherDocs: JSON.stringify(['https://example.com/private-health-dossier.pdf']),
      status: 'AVAILABLE',
    });

    nonAvailablePet = await ctx.createTestPet({
      inventoryOwner: 'FURORA',
      vendorId: null,
      createdById: ctx.admin.id,
      status: 'IN_TRANSIT',
    });

    assignedOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: ctx.customer1.name,
      customerContact: '+91 9876500001',
      deliveryAddress: 'Indiranagar, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Standard Package',
    });
    ctx.trackOrder(assignedOrder.id);

    await prisma.order.update({
      where: { id: assignedOrder.id },
      data: {
        vendorId: ctx.vendor1.id,
        agentId: ctx.agent1.id,
        procurementCost: 22000,
        vendorPayoutStatus: 'PENDING_PICKUP',
        status: 'VENDOR_ASSIGNED',
      },
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('Sales Team view should only return AVAILABLE pets with signed QR verificationUrl and stripped vendor fields', async () => {
    const req = ctx.authRequest('http://localhost:3000/api/pets', 'GET', undefined, ctx.sales);
    const res = await listPetsHandler(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);

    for (const pet of body.data) {
      expect(pet.status).toBe('AVAILABLE');
      expect(pet.vendor).toBeNull();
      expect(pet.vendorId).toBeUndefined();
      expect(pet.createdById).toBeUndefined();
      expect(pet.internalCost).toBeUndefined();
      expect(pet.medicalRecords).toBeUndefined();
      expect(pet.verificationUrl).toContain('?t=');
    }
  });

  it('Sales Team viewing pet profile receives parent media while private vendor docs remain redacted', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/pets/${availablePet.petId}`,
      'GET',
      undefined,
      ctx.sales
    );
    const res = await getPetHandler(req, { params: { id: availablePet.petId } });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.fatherName).toBe('Champion Duke');
    expect(body.data.fatherPhoto).toBe('https://example.com/father.jpg');
    expect(body.data.motherName).toBe('Lady Bella');
    expect(body.data.motherPhoto).toBe('https://example.com/mother.jpg');
    expect(body.data.fatherDocs).toEqual([]);
    expect(body.data.motherDocs).toEqual([]);
    expect(body.data.vendor).toBeUndefined();
    expect(body.data.vendorId).toBeUndefined();
  });

  it('Sales Team is blocked from accessing non-available pet details without a valid QR token', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/pets/${nonAvailablePet.petId}`,
      'GET',
      undefined,
      ctx.sales
    );
    const res = await getPetHandler(req, { params: { id: nonAvailablePet.petId } });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('Sales team can only access available inventory');
  });

  it('Sales Team can view sanitized customer order tracking with breeder contact but NO wholesale pricing or bank secrets', async () => {
    const req = ctx.authRequest('http://localhost:3000/api/orders', 'GET', undefined, ctx.sales);
    const res = await getOrdersHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    const matched = body.data.find((o: any) => o.id === assignedOrder.id);
    expect(matched).toBeDefined();
    expect(matched.vendor?.name).toBe(ctx.vendor1.name);
    expect(matched.agent?.name).toBe(ctx.agent1.name);
    expect(matched.procurementCost).toBeUndefined();
    expect(matched.vendorPayoutStatus).toBeUndefined();
    expect(matched.vendor?.bankAccountNumber).toBeUndefined();
    expect(matched.vendor?.bankIfsc).toBeUndefined();
  });

  it('Sales Team is blocked from submitting or viewing medical exams', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/medical',
      'POST',
      { orderId: assignedOrder.id, result: 'APPROVED' },
      ctx.sales
    );
    const res = await postMedicalHandler(req);
    expect(res.status).toBe(403);
  });

  it('Delivery Agent is blocked from browsing inventory', async () => {
    const req = ctx.authRequest('http://localhost:3000/api/pets', 'GET', undefined, ctx.agent1);
    const res = await listPetsHandler(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('Delivery agents cannot browse inventory');
  });

  it('Sales Team is blocked from viewing global system audit logs', async () => {
    const req = ctx.authRequest('http://localhost:3000/api/audit', 'GET', undefined, ctx.sales);
    const res = await getAuditHandler(req);
    expect(res.status).toBe(403);
  });

  it('Admin can view full audit logs', async () => {
    const req = ctx.authRequest('http://localhost:3000/api/audit', 'GET', undefined, ctx.admin);
    const res = await getAuditHandler(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });
});
