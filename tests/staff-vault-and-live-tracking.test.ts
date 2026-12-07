import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { POST as createUser, GET as getUsers } from '@/app/api/users/route';
import { PUT as updateUser } from '@/app/api/users/[id]/route';
import { GET as getCustomerRecord } from '@/app/api/records/[orderId]/route';
import { submitMedicalExamination } from '@/lib/medical-service';
import { generateQrAccessToken } from '@/lib/qr-auth';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Staff Credential Vault & Live Tracking', () => {
  const ctx = new TestSuiteContext('vault');
  let createdAgentId = '';

  beforeAll(async () => {
    await ctx.init();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('1. Admin creates a delivery agent with encrypted scrypt password and zero plaintext tempPassword leak', async () => {
    const testEmail = `agent_test_${Date.now()}@furora.com`;
    const testUsername = `test_agent_${Date.now().toString(36)}`;
    const testPassword = 'AdminSecretPassword@123';

    const req = ctx.authRequest(
      'http://localhost:3000/api/users',
      'POST',
      {
        name: 'Karan Delivery Specialist',
        email: testEmail,
        username: testUsername,
        password: testPassword,
        role: 'DELIVERY_AGENT',
        phone: '+91 9988776655',
        assignedHub: 'Gurgaon Field Hub',
        sendCredentialsEmail: false,
      },
      ctx.admin
    );

    const res = await createUser(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.success).toBe(true);
    expect(json.data.username).toBe(testUsername);
    expect(json.data.hasPassword).toBe(true);
    expect(json.data.isPasswordEncrypted).toBe(true);
    expect(json.data.password).toBeUndefined();
    expect(json.data.tempPassword).toBeUndefined();

    createdAgentId = json.data.id;
    ctx.trackUser(createdAgentId);
  });

  it('2. Non-admin users are blocked from listing /api/users (403) and Admin response strips passwords', async () => {
    const reqNonAdmin = ctx.authRequest('http://localhost:3000/api/users?type=staff', 'GET', undefined, ctx.sales);
    const resNonAdmin = await getUsers(reqNonAdmin);
    expect(resNonAdmin.status).toBe(403);

    const reqAdmin = ctx.authRequest('http://localhost:3000/api/users?type=staff', 'GET', undefined, ctx.admin);
    const resAdmin = await getUsers(reqAdmin);
    const json = await resAdmin.json();

    expect(resAdmin.status).toBe(200);
    expect(json.success).toBe(true);
    for (const user of json.data) {
      expect(user.password).toBeUndefined();
      expect(user.tempPassword).toBeUndefined();
    }
  });

  it('3. Only ADMIN can reset staff passwords; Non-admin receives 403 Forbidden', async () => {
    expect(createdAgentId).toBeTruthy();

    const unauthorizedReq = ctx.authRequest(
      `http://localhost:3000/api/users/${createdAgentId}`,
      'PUT',
      { password: 'HackedPassword123', sendCredentialsEmail: false },
      ctx.sales
    );
    const unauthorizedRes = await updateUser(unauthorizedReq, { params: Promise.resolve({ id: createdAgentId }) });
    expect(unauthorizedRes.status).toBe(403);

    const newAdminSetPassword = 'NewAdminPassword@2026';
    const adminReq = ctx.authRequest(
      `http://localhost:3000/api/users/${createdAgentId}`,
      'PUT',
      { password: newAdminSetPassword, sendCredentialsEmail: false },
      ctx.admin
    );
    const adminRes = await updateUser(adminReq, { params: Promise.resolve({ id: createdAgentId }) });
    const adminJson = await adminRes.json();
    expect(adminRes.status).toBe(200);
    expect(adminJson.success).toBe(true);
    expect(adminJson.data.hasPassword).toBe(true);
    expect(adminJson.data.isPasswordEncrypted).toBe(true);
    expect(adminJson.data.tempPassword).toBeUndefined();
  });

  it('4. Signed Live Journey API (/api/records/[orderId]?t=...) returns sanitized liveTracking payload', async () => {
    const testPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.admin.id,
      status: 'MEDICAL_PENDING',
    });

    const orderIdStr = `FUR-ORD-LT-${Date.now().toString().slice(-4)}`;
    const testOrder = await prisma.order.create({
      data: {
        orderId: orderIdStr,
        customerId: ctx.customer1.id,
        customerName: 'Live Track Buyer',
        customerContact: '+91 9900112233',
        deliveryAddress: 'Flat 402, DLF Phase 5, Gurgaon',
        categoryId: ctx.category.id,
        breedId: ctx.breed.id,
        productOrPackage: 'Standard Pet Delivery Package',
        paymentStatus: 'PAID',
        vendorId: ctx.vendor1.id,
        agentId: ctx.agent1.id,
        petId: testPet.id,
        status: 'MEDICAL_CHECK',
      },
    });
    ctx.trackOrder(testOrder.id);

    const token = generateQrAccessToken(testOrder.orderId, 'RECORD');
    const req = ctx.authRequest(
      `http://localhost:3000/api/records/${testOrder.orderId}?t=${encodeURIComponent(token)}`,
      'GET'
    );
    const res = await getCustomerRecord(req, { params: { orderId: testOrder.orderId } });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.liveTracking).toBeDefined();
    expect(json.data.liveTracking.statusHeadline).toBeDefined();
    expect(json.data.liveTracking.etaText).toBeDefined();
    expect(json.data.liveTracking.deliveryPartner.name).toBe(ctx.agent1.name);
    expect(json.data.liveTracking.deliveryPartner.rating).toContain('★');
    expect(json.data.liveTracking.checkpoints.kennel).toBeDefined();
    expect(json.data.liveTracking.checkpoints.medical).toBeDefined();
    expect(json.data.liveTracking.checkpoints.delivery).toBeDefined();
  });

  it('5. Vendor Escrow Payout unlocks to ELIGIBLE_FOR_PAYOUT strictly when Medical Clearance (MEDICAL_APPROVED) passes', async () => {
    const testPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.admin.id,
      status: 'MEDICAL_PENDING',
    });

    const orderIdStr = `FUR-ORD-MED-${Date.now().toString().slice(-4)}`;
    const testOrder = await prisma.order.create({
      data: {
        orderId: orderIdStr,
        customerId: ctx.customer1.id,
        customerName: 'Payout Check Buyer',
        customerContact: '+91 9900112233',
        deliveryAddress: 'Flat 402, DLF Phase 5, Gurgaon',
        categoryId: ctx.category.id,
        breedId: ctx.breed.id,
        productOrPackage: 'Standard Pet Delivery Package',
        paymentStatus: 'PAID',
        vendorId: ctx.vendor1.id,
        agentId: ctx.agent1.id,
        petId: testPet.id,
        vendorPayoutStatus: 'PENDING_PICKUP',
        status: 'MEDICAL_CHECK',
      },
    });
    ctx.trackOrder(testOrder.id);

    const res = await submitMedicalExamination({
      orderId: testOrder.id,
      petId: testPet.id,
      actorId: ctx.admin.id,
      result: 'APPROVED',
      vetClinicName: 'Crown Vet Specialty Diagnostics',
      vetDoctorName: 'Dr. Aditi Mukherjee, BVSc',
    });

    expect(res.order.status).toBe('MEDICAL_APPROVED');
    expect(res.order.vendorPayoutStatus).toBe('ELIGIBLE_FOR_PAYOUT');
    expect(res.order.vetClinicName).toBe('Crown Vet Specialty Diagnostics');
  });
});
