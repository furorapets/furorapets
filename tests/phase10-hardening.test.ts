import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder, linkPetToOrder } from '../src/lib/order-service';
import { submitPickupInspection } from '../src/lib/inspection-service';
import { submitMedicalExamination, resolveMedicalFailure } from '../src/lib/medical-service';
import { canAccessDocument } from '../src/lib/document-visibility';
import { validateOrderTransition, validatePetTransition } from '../src/lib/state-machine';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 10: Hardening — Security Boundaries, Audit Trail, & Failure Loops', () => {
  const ctx = new TestSuiteContext('p10');

  beforeAll(async () => {
    await ctx.init();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  describe('1. Full PRD §3 Role-Boundary Security Pass', () => {
    it('Sales Team is blocked from accessing private vendor docs and internal medical docs', () => {
      const salesUser = { id: ctx.sales.id, email: ctx.sales.email, name: 'Sales', role: 'SALES' as const };

      expect(canAccessDocument(salesUser, { id: '1', visibility: 'ADMIN_ONLY', uploadedById: ctx.admin.id })).toBe(false);
      expect(canAccessDocument(salesUser, { id: '2', visibility: 'INTERNAL_FURORA', uploadedById: ctx.admin.id })).toBe(false);
      expect(canAccessDocument(salesUser, { id: '3', visibility: 'VENDOR_VISIBLE', uploadedById: ctx.vendor1.id })).toBe(false);
      expect(canAccessDocument(salesUser, { id: '4', visibility: 'DELIVERY_AGENT_VISIBLE', uploadedById: ctx.agent1.id })).toBe(false);
      expect(canAccessDocument(salesUser, { id: '5', visibility: 'CUSTOMER_VISIBLE', uploadedById: ctx.admin.id })).toBe(true);
    });

    it('Vendor is blocked from accessing other vendors data and Furora internal/admin docs', () => {
      const vendor1 = { id: ctx.vendor1.id, email: ctx.vendor1.email, name: 'Vendor 1', role: 'VENDOR' as const };

      expect(canAccessDocument(vendor1, { id: '1', visibility: 'VENDOR_VISIBLE', uploadedById: ctx.admin.id }, { orderVendorId: ctx.vendor1.id })).toBe(true);
      expect(canAccessDocument(vendor1, { id: '2', visibility: 'INTERNAL_FURORA', uploadedById: ctx.admin.id }, { orderVendorId: ctx.vendor1.id })).toBe(false);
      expect(canAccessDocument(vendor1, { id: '3', visibility: 'ADMIN_ONLY', uploadedById: ctx.admin.id }, { orderVendorId: ctx.vendor1.id })).toBe(false);
      expect(canAccessDocument(vendor1, { id: '4', visibility: 'VENDOR_VISIBLE', uploadedById: ctx.vendor2.id }, { orderVendorId: ctx.vendor2.id })).toBe(false);
    });

    it('Customer is strictly restricted to CUSTOMER_VISIBLE documents on their own order', () => {
      const customer = { id: ctx.customer1.id, email: ctx.customer1.email, name: 'Customer 1', role: 'CUSTOMER' as const };

      expect(canAccessDocument(customer, { id: '1', visibility: 'CUSTOMER_VISIBLE', uploadedById: ctx.admin.id }, { orderCustomerId: ctx.customer1.id })).toBe(true);
      expect(canAccessDocument(customer, { id: '2', visibility: 'VENDOR_VISIBLE', uploadedById: ctx.admin.id }, { orderCustomerId: ctx.customer1.id })).toBe(false);
      expect(canAccessDocument(customer, { id: '3', visibility: 'CUSTOMER_VISIBLE', uploadedById: ctx.admin.id }, { orderCustomerId: ctx.customer2.id })).toBe(false);
    });
  });

  describe('2. State Machine Illegal Jumps & Transition Validation', () => {
    it('Prohibits illegal Order status transitions', () => {
      expect(() => validateOrderTransition('ORDER_RECEIVED', 'DELIVERY_COMPLETED')).toThrow(/Invalid Order status transition/);
      expect(() => validateOrderTransition('ORDER_RECEIVED', 'READY_FOR_DELIVERY')).toThrow(/Invalid Order status transition/);
      expect(() => validateOrderTransition('DELIVERY_COMPLETED', 'ORDER_RECEIVED')).toThrow(/Invalid Order status transition/);
    });

    it('Prohibits illegal Pet status transitions', () => {
      expect(() => validatePetTransition('AVAILABLE', 'DELIVERED')).toThrow(/Invalid Pet status transition/);
      expect(() => validatePetTransition('DELIVERED', 'AVAILABLE')).toThrow(/Invalid Pet status transition/);
    });
  });

  describe('3. Edge Cases: Inspection Failure Loop & Medical Failure Cancel Loop', () => {
    it('Inspection Failure Loop: Pet returns to vendor on pickup failure', async () => {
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

      const pet1 = await ctx.createTestPet({
        vendorId: ctx.vendor1.id,
        createdById: ctx.vendor1.id,
        sex: 'Male',
        colour: 'Brown',
      });

      await prisma.order.update({
        where: { id: order.id },
        data: { vendorId: ctx.vendor1.id, vendorAccepted: true },
      });
      await linkPetToOrder(order.id, pet1.id, ctx.admin.id);
      await prisma.order.update({
        where: { id: order.id },
        data: { agentId: ctx.agent1.id, status: 'PICKUP_ASSIGNED' },
      });

      await submitPickupInspection({
        orderId: order.id,
        agentId: ctx.agent1.id,
        photos: ['https://example.com/fail.jpg'],
        notes: 'Underweight and lethargic',
        physicalCondition: 'Poor',
        result: 'FAIL',
        failureReason: 'Lethargy and skin condition',
      });

      const orderAfterFail = await prisma.order.findUnique({ where: { id: order.id } });
      expect(orderAfterFail?.status).toBe('INSPECTION_FAILED');

      const pet1AfterFail = await prisma.pet.findUnique({ where: { id: pet1.id } });
      expect(pet1AfterFail?.status).toBe('RETURNED');
    });

    it('Medical Failure Loop: Pet returns to vendor, Admin triggers Cancel & Refund', async () => {
      const pet = await ctx.createTestPet({
        vendorId: ctx.vendor1.id,
        createdById: ctx.vendor1.id,
        sex: 'Female',
        colour: 'White',
      });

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

      await prisma.order.update({
        where: { id: order.id },
        data: { vendorId: ctx.vendor1.id, vendorAccepted: true },
      });
      await linkPetToOrder(order.id, pet.id, ctx.admin.id);
      await prisma.order.update({
        where: { id: order.id },
        data: { agentId: ctx.agent1.id, status: 'MEDICAL_CHECK' },
      });

      await submitMedicalExamination({
        orderId: order.id,
        petId: pet.id,
        actorId: ctx.agent1.id,
        result: 'FAILED',
        reason: 'Cardiac murmur detected',
        proofDocs: ['https://storage.furora.com/ecg_report.pdf'],
      });

      const orderMedFail = await prisma.order.findUnique({ where: { id: order.id } });
      expect(orderMedFail?.status).toBe('MEDICAL_FAILED');

      const petMedFail = await prisma.pet.findUnique({ where: { id: pet.id } });
      expect(petMedFail?.status).toBe('RETURNED');

      const cancelledOrder = await resolveMedicalFailure({
        orderId: order.id,
        adminId: ctx.admin.id,
        decision: 'CANCEL_REFUND',
        notes: 'Customer notified and full refund issued.',
      });

      expect(cancelledOrder.status).toBe('CANCELLED_REFUNDED');
      expect(cancelledOrder.paymentStatus).toBe('REFUNDED');
    });
  });

  describe('4. Audit Trail Verification', () => {
    it('Audit trail records exist for state transitions and actions', async () => {
      const logs = await prisma.auditLog.findMany({
        take: 20,
        orderBy: { timestamp: 'desc' },
      });

      expect(logs.length).toBeGreaterThan(0);
      const actions = logs.map((l) => l.action);
      expect(actions.some((a) => a.includes('ORDER') || a.includes('PET') || a.includes('INSPECTION') || a.includes('MEDICAL'))).toBe(true);
    });
  });
});
