import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { NextRequest } from 'next/server';
import { POST as OTPVerifyPOST } from '../src/app/api/auth/otp/verify/route';
import { POST as LoginPOST } from '../src/app/api/auth/login/route';
import { GET as ClinicsGET, POST as ClinicsPOST } from '../src/app/api/clinics/route';
import { PUT as ClinicPUT, DELETE as ClinicDELETE } from '../src/app/api/clinics/[id]/route';
import { POST as OrdersPOST } from '../src/app/api/orders/route';
import { PUT as OrderPUT } from '../src/app/api/orders/[id]/route';
import { PUT as PetPUT } from '../src/app/api/pets/[id]/route';
import { POST as InspectionPOST } from '../src/app/api/inspection/route';
import { hashPassword } from '../src/lib/password';
import { createSessionToken } from '../src/lib/auth';

describe('Phase 2 Workflow Enhancements Test Suite', () => {
  let adminUser: any;
  let testVendor: any;
  let adminToken: string;
  let vendorToken: string;
  let createdClinicId: string;
  let testCategory: any;
  let testBreed: any;
  let testPet: any;
  let createdOrderId: string;

  beforeAll(async () => {
    // 1. Fetch or create admin
    adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
    if (!adminUser) {
      adminUser = await prisma.user.create({
        data: {
          name: 'Super Admin',
          email: 'test_admin_phase2@furora.in',
          role: 'ADMIN',
          password: await hashPassword('admin123'),
        },
      });
    }
    adminToken = createSessionToken({ id: adminUser.id, role: 'ADMIN' });

    // 2. Fetch or create vendor
    testVendor = await prisma.user.findFirst({ where: { role: 'VENDOR' } });
    if (!testVendor) {
      testVendor = await prisma.user.create({
        data: {
          name: 'Test Royal Kennels',
          email: 'test_vendor_phase2@furora.in',
          phone: '+919876549999',
          role: 'VENDOR',
          onboardingStatus: 'APPROVED',
          password: await hashPassword('vendor123'),
        },
      });
    }
    vendorToken = createSessionToken({ id: testVendor.id, role: 'VENDOR' });

    // 3. Category & Breed
    testCategory = await prisma.category.findFirst({ where: { active: true }, include: { breeds: true } });
    if (!testCategory) {
      testCategory = await prisma.category.create({
        data: {
          name: 'Phase 2 Canines',
          active: true,
          breeds: {
            create: [{ name: 'Golden Retriever Phase 2', active: true }],
          },
        },
        include: { breeds: true },
      });
    }
    testBreed = testCategory.breeds[0];

    // 4. Test Pet
    testPet = await prisma.pet.create({
      data: {
        petId: `FUR-TEST-${Date.now().toString().slice(-6)}`,
        category: { connect: { id: testCategory.id } },
        breed: { connect: { id: testBreed.id } },
        vendor: { connect: { id: testVendor.id } },
        createdBy: { connect: { id: adminUser.id } },
        sex: 'MALE',
        colour: 'Golden Cream',
        dob: new Date('2024-01-01'),
        status: 'AVAILABLE',
      },
    });
  });

  afterAll(async () => {
    if (createdOrderId) {
      await prisma.order.deleteMany({ where: { id: createdOrderId } });
    }
    if (testPet?.id) {
      await prisma.pet.deleteMany({ where: { id: testPet.id } });
    }
    if (createdClinicId) {
      await prisma.clinic.deleteMany({ where: { id: createdClinicId } });
    }
  });

  // ==========================================
  // 1. Clinics Presets CRUD API
  // ==========================================
  describe('Veterinary Clinics Presets Management', () => {
    it('allows Admin to create a new clinic preset with Google Maps & Doctor', async () => {
      const req = new NextRequest('http://localhost:3000/api/clinics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-furora-user-id': adminUser.id,
          cookie: `furora_session=${adminToken}; furora_user_id=${adminUser.id}`,
        },
        body: JSON.stringify({
          name: 'Cessna Lifeline Animal Hospital - Indiranagar',
          address: 'Plot 148, 100 Feet Rd, Indiranagar, Bengaluru, Karnataka 560038',
          googleMapsUrl: 'https://maps.app.goo.gl/cessnaIndiranagar2026',
          certificateNum: 'KVC-BLR-2024-8841',
          doctorName: 'Dr. Aditi Mukherjee, BVSc & AH',
          phone: '+919845012345',
          isActive: true,
        }),
      });

      const res = await ClinicsPOST(req);
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.name).toContain('Cessna Lifeline');
      expect(data.data.googleMapsUrl).toBe('https://maps.app.goo.gl/cessnaIndiranagar2026');
      createdClinicId = data.data.id;
    });

    it('lists registered clinics via GET /api/clinics', async () => {
      const req = new NextRequest('http://localhost:3000/api/clinics', {
        headers: {
          'x-furora-user-id': adminUser.id,
          cookie: `furora_session=${adminToken}; furora_user_id=${adminUser.id}`,
        },
      });
      const res = await ClinicsGET(req);
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(Array.isArray(data.data)).toBe(true);
      expect(data.data.some((c: any) => c.id === createdClinicId)).toBe(true);
    });

    it('allows Admin to update clinic details via PUT /api/clinics/[id]', async () => {
      const req = new NextRequest(`http://localhost:3000/api/clinics/${createdClinicId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-furora-user-id': adminUser.id,
          cookie: `furora_session=${adminToken}; furora_user_id=${adminUser.id}`,
        },
        body: JSON.stringify({
          doctorName: 'Dr. R. K. Sharma (KVC-9912)',
        }),
      });

      const res = await ClinicPUT(req, { params: { id: createdClinicId } });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.doctorName).toBe('Dr. R. K. Sharma (KVC-9912)');
    });
  });

  // ==========================================
  // 2. Sales Booking Preferences & Notes
  // ==========================================
  describe('Sales Booking with Preferences & Internal Notes', () => {
    it('creates an order with customer email, preferred gender, colour, and internal notes', async () => {
      const req = new NextRequest('http://localhost:3000/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-furora-user-id': adminUser.id,
          cookie: `furora_session=${adminToken}; furora_user_id=${adminUser.id}`,
        },
        body: JSON.stringify({
          categoryId: testCategory.id,
          breedId: testBreed.id,
          customerName: 'Ananya Sharma',
          customerContact: '+919876543210',
          customerEmail: 'ananya.phase2@gmail.com',
          deliveryAddress: 'Flat 402, Sunshine Heights, Indiranagar, Bangalore 560038',
          preferredGender: 'Female',
          preferredColour: 'Golden Champagne',
          internalNotes: 'Customer requested active playful pup, urgent weekend delivery',
          paymentStatus: 'PAID',
          advancePaid: 20000,
        }),
      });

      const res = await OrdersPOST(req);
      const data = await res.json();
      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.data.preferredGender).toBe('Female');
      expect(data.data.preferredColour).toBe('Golden Champagne');
      expect(data.data.internalNotes).toContain('weekend delivery');
      expect(data.data.customerEmail).toBe('ananya.phase2@gmail.com');
      // Ensure it is NOT auto-assigned
      expect(data.data.status).toBe('ORDER_RECEIVED');
      expect(data.data.vendorId).toBeNull();
      createdOrderId = data.data.id;
    });
  });

  // ==========================================
  // 3. Vendor Manual Order Acceptance & Clinic Presets
  // ==========================================
  describe('Vendor Manual Acceptance & Clinic Assignment', () => {
    it('allows Admin to dispatch order to vendor with procurement cost and assign clinic preset', async () => {
      const req = new NextRequest(`http://localhost:3000/api/orders/${createdOrderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-furora-user-id': adminUser.id,
          cookie: `furora_session=${adminToken}; furora_user_id=${adminUser.id}`,
        },
        body: JSON.stringify({
          vendorId: testVendor.id,
          procurementCost: 35000,
          clinicId: createdClinicId,
          vetClinicName: 'Cessna Lifeline Animal Hospital',
          vetDoctorName: 'Dr. R. K. Sharma (KVC-9912)',
        }),
      });

      const res = await OrderPUT(req, { params: { id: createdOrderId } });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.status).toBe('VENDOR_ASSIGNED');
      expect(data.data.vendorId).toBe(testVendor.id);
      expect(data.data.procurementCost).toBe(35000);
      expect(data.data.clinicId).toBe(createdClinicId);
    });

    it('allows Vendor to manually accept order via action: VENDOR_ACCEPT', async () => {
      const req = new NextRequest(`http://localhost:3000/api/orders/${createdOrderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-furora-user-id': testVendor.id,
          cookie: `furora_session=${vendorToken}; furora_user_id=${testVendor.id}`,
        },
        body: JSON.stringify({
          action: 'VENDOR_ACCEPT',
        }),
      });

      const res = await OrderPUT(req, { params: { id: createdOrderId } });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.status).toBe('VENDOR_ACCEPTED');
      expect(data.data.vendorAccepted).toBe(true);
    });
  });

  // ==========================================
  // 4. Pet Immutability Guard
  // ==========================================
  describe('Pet Immutability Guard', () => {
    it('locks pet from vendor edits once assigned to an order', async () => {
      // First link pet to order
      await prisma.order.update({
        where: { id: createdOrderId },
        data: { petId: testPet.id },
      });
      await prisma.pet.update({
        where: { id: testPet.id },
        data: { status: 'PET_ASSIGNED' },
      });

      // Vendor attempts to edit pet sex or dob
      const req = new NextRequest(`http://localhost:3000/api/pets/${testPet.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-furora-user-id': testVendor.id,
          cookie: `furora_session=${vendorToken}; furora_user_id=${testVendor.id}`,
        },
        body: JSON.stringify({
          sex: 'FEMALE',
          colour: 'Dark Chocolate',
        }),
      });

      const res = await PetPUT(req, { params: { id: testPet.id } });
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain('locked');
    });
  });

  // ==========================================
  // 5. Admin Revert Assignment
  // ==========================================
  describe('Admin Revert Assignment Protocol', () => {
    it('safely unlinks vendor and resets order back to ORDER_RECEIVED pool', async () => {
      const req = new NextRequest(`http://localhost:3000/api/orders/${createdOrderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-furora-user-id': adminUser.id,
          cookie: `furora_session=${adminToken}; furora_user_id=${adminUser.id}`,
        },
        body: JSON.stringify({
          action: 'REVERT_ASSIGNMENT',
        }),
      });

      const res = await OrderPUT(req, { params: { id: createdOrderId } });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.status).toBe('ORDER_RECEIVED');
      expect(data.data.vendorId).toBeNull();
      expect(data.data.petId).toBeNull();

      // Check that pet was released back to AVAILABLE
      const releasedPet = await prisma.pet.findUnique({ where: { id: testPet.id } });
      expect(releasedPet?.status).toBe('AVAILABLE');
    });
  });

  // ==========================================
  // 6. Delivery Agent Inspection Guard
  // ==========================================
  describe('Delivery Agent Inspection Requirements', () => {
    it('fails if pet pickup photo is missing on inspection ACCEPT', async () => {
      const req = new NextRequest('http://localhost:3000/api/inspection', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-furora-user-id': adminUser.id,
          cookie: `furora_session=${adminToken}; furora_user_id=${adminUser.id}`,
        },
        body: JSON.stringify({
          orderId: createdOrderId,
          result: 'ACCEPT',
          photos: [], // Missing photo
        }),
      });

      const res = await InspectionPOST(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain('Pet pickup photo is mandatory');
    });
  });
});
