import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { GET as ClinicsGET, POST as ClinicsPOST } from '../src/app/api/clinics/route';
import { PUT as ClinicPUT } from '../src/app/api/clinics/[id]/route';
import { POST as OrdersPOST } from '../src/app/api/orders/route';
import { PUT as OrderPUT } from '../src/app/api/orders/[id]/route';
import { PUT as PetPUT } from '../src/app/api/pets/[id]/route';
import { POST as InspectionPOST } from '../src/app/api/inspection/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 2 Workflow Enhancements Test Suite', () => {
  const ctx = new TestSuiteContext('p2w');
  let createdClinicId = '';
  let testPet: any;
  let createdOrderId = '';

  beforeAll(async () => {
    await ctx.init();
    testPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.admin.id,
      sex: 'MALE',
      colour: 'Golden Cream',
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  describe('Veterinary Clinics Presets Management', () => {
    it('allows Admin to create a new clinic preset with Google Maps & Doctor', async () => {
      const req = ctx.authRequest(
        'http://localhost:3000/api/clinics',
        'POST',
        {
          name: 'Cessna Lifeline Animal Hospital - Indiranagar',
          address: 'Plot 148, 100 Feet Rd, Indiranagar, Bengaluru, Karnataka 560038',
          googleMapsUrl: 'https://maps.app.goo.gl/cessnaIndiranagar2026',
          certificateNum: 'KVC-BLR-2024-8841',
          doctorName: 'Dr. Aditi Mukherjee, BVSc & AH',
          phone: '+919845012345',
          isActive: true,
        },
        ctx.admin
      );

      const res = await ClinicsPOST(req);
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.name).toContain('Cessna Lifeline');
      expect(data.data.googleMapsUrl).toBe('https://maps.app.goo.gl/cessnaIndiranagar2026');
      createdClinicId = data.data.id;
      ctx.trackClinic(createdClinicId);
    });

    it('lists registered clinics via GET /api/clinics for authenticated staff', async () => {
      const req = ctx.authRequest('http://localhost:3000/api/clinics', 'GET', undefined, ctx.admin);
      const res = await ClinicsGET(req);
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(Array.isArray(data.data)).toBe(true);
      expect(data.data.some((c: any) => c.id === createdClinicId)).toBe(true);
    });

    it('allows Admin to update clinic details via PUT /api/clinics/[id]', async () => {
      const req = ctx.authRequest(
        `http://localhost:3000/api/clinics/${createdClinicId}`,
        'PUT',
        { doctorName: 'Dr. R. K. Sharma (KVC-9912)' },
        ctx.admin
      );

      const res = await ClinicPUT(req, { params: { id: createdClinicId } });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.doctorName).toBe('Dr. R. K. Sharma (KVC-9912)');
    });
  });

  describe('Sales Booking with Preferences & Internal Notes', () => {
    it('creates an order with customer email, preferred gender, colour, and internal notes', async () => {
      const req = ctx.authRequest(
        'http://localhost:3000/api/orders',
        'POST',
        {
          categoryId: ctx.category.id,
          breedId: ctx.breed.id,
          customerName: 'Ananya Sharma',
          customerContact: '+919876543210',
          customerEmail: 'ananya.phase2@gmail.com',
          deliveryAddress: 'Flat 402, Sunshine Heights, Indiranagar, Bangalore 560038',
          preferredGender: 'Female',
          preferredColour: 'Golden Champagne',
          internalNotes: 'Customer requested active playful pup, urgent weekend delivery',
          paymentStatus: 'PAID',
          advancePaid: 20000,
        },
        ctx.admin
      );

      const res = await OrdersPOST(req);
      const data = await res.json();
      expect(res.status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.data.preferredGender).toBe('Female');
      expect(data.data.preferredColour).toBe('Golden Champagne');
      expect(data.data.internalNotes).toContain('weekend delivery');
      expect(data.data.customerEmail).toBe('ananya.phase2@gmail.com');
      expect(data.data.status).toBe('ORDER_RECEIVED');
      expect(data.data.vendorId).toBeNull();
      createdOrderId = data.data.id;
      ctx.trackOrder(createdOrderId);
    });
  });

  describe('Vendor Manual Acceptance & Clinic Assignment', () => {
    it('allows Admin to dispatch order to vendor with procurement cost and assign clinic preset', async () => {
      const req = ctx.authRequest(
        `http://localhost:3000/api/orders/${createdOrderId}`,
        'PUT',
        {
          vendorId: ctx.vendor1.id,
          procurementCost: 35000,
          clinicId: createdClinicId,
          vetClinicName: 'Cessna Lifeline Animal Hospital',
          vetDoctorName: 'Dr. R. K. Sharma (KVC-9912)',
        },
        ctx.admin
      );

      const res = await OrderPUT(req, { params: { id: createdOrderId } });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.status).toBe('VENDOR_ASSIGNED');
      expect(data.data.vendorId).toBe(ctx.vendor1.id);
      expect(data.data.procurementCost).toBe(35000);
      expect(data.data.clinicId).toBe(createdClinicId);
    });

    it('allows Vendor to manually accept order via action: VENDOR_ACCEPT', async () => {
      const req = ctx.authRequest(
        `http://localhost:3000/api/orders/${createdOrderId}`,
        'PUT',
        { action: 'VENDOR_ACCEPT' },
        ctx.vendor1
      );

      const res = await OrderPUT(req, { params: { id: createdOrderId } });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.status).toBe('VENDOR_ACCEPTED');
      expect(data.data.vendorAccepted).toBe(true);
    });
  });

  describe('Pet Immutability Guard', () => {
    it('locks pet from vendor edits once assigned to an order', async () => {
      await prisma.order.update({
        where: { id: createdOrderId },
        data: { petId: testPet.id, status: 'PET_ASSIGNED' },
      });
      await prisma.pet.update({
        where: { id: testPet.id },
        data: { status: 'ASSIGNED_TO_ORDER' },
      });

      const req = ctx.authRequest(
        `http://localhost:3000/api/pets/${testPet.id}`,
        'PUT',
        { sex: 'FEMALE', colour: 'Dark Chocolate' },
        ctx.vendor1
      );

      const res = await PetPUT(req, { params: { id: testPet.id } });
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain('locked');
    });
  });

  describe('Admin Revert Assignment Protocol', () => {
    it('safely unlinks vendor and resets order back to ORDER_RECEIVED pool', async () => {
      const req = ctx.authRequest(
        `http://localhost:3000/api/orders/${createdOrderId}`,
        'PUT',
        { action: 'REVERT_ASSIGNMENT' },
        ctx.admin
      );

      const res = await OrderPUT(req, { params: { id: createdOrderId } });
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.status).toBe('ORDER_RECEIVED');
      expect(data.data.vendorId).toBeNull();
      expect(data.data.petId).toBeNull();

      const releasedPet = await prisma.pet.findUnique({ where: { id: testPet.id } });
      expect(releasedPet?.status).toBe('AVAILABLE');
    });
  });

  describe('Delivery Agent Inspection Requirements', () => {
    it('fails if pet pickup photo is missing on inspection ACCEPT', async () => {
      const req = ctx.authRequest(
        'http://localhost:3000/api/inspection',
        'POST',
        {
          orderId: createdOrderId,
          result: 'ACCEPT',
          photos: [],
        },
        ctx.admin
      );

      const res = await InspectionPOST(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain('Pet pickup photo is mandatory');
    });
  });
});
