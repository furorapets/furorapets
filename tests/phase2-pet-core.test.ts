import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { generatePetId } from '../src/lib/id-generator';
import { calculateAge } from '../src/lib/age-calculator';
import { validatePetTransition } from '../src/lib/state-machine';
import { POST as createPetHandler } from '../src/app/api/pets/route';
import { POST as transferPetHandler } from '../src/app/api/pets/[id]/transfer/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 2: Pet Core — ID Gen, Profile, Dynamic Age, & State Machine', () => {
  const ctx = new TestSuiteContext('p2');

  beforeAll(async () => {
    await ctx.init();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('should generate sequential Pet IDs with FUR-PET-###### format', async () => {
    const id1 = await generatePetId();
    const id2 = await generatePetId();
    expect(id1).toMatch(/^FUR-PET-\d{6}$/);
    expect(id2).toMatch(/^FUR-PET-\d{6}$/);
    expect(id1).not.toBe(id2);
  });

  it('should correctly calculate age from DOB', () => {
    const threeMonthsAgo = new Date();
    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
    const age = calculateAge(threeMonthsAgo);
    expect(age.months).toBe(3);
    expect(age.formatted).toContain('3 mos');
  });

  it('should reject pet creation for inactive breed', async () => {
    const inactiveBreed = ctx.inactiveBreed!;
    expect(inactiveBreed).toBeTruthy();

    const req = ctx.authRequest(
      'http://localhost:3000/api/pets',
      'POST',
      {
        categoryId: inactiveBreed.categoryId,
        breedId: inactiveBreed.id,
        dob: '2026-05-01',
        sex: 'Male',
        colour: 'Fawn',
      },
      ctx.admin
    );

    const res = await createPetHandler(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('inactive/deactivated breed');
  });

  it('should create pet with auto-generated ID and enforce Vendor ownership scoping', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/pets',
      'POST',
      {
        categoryId: ctx.category.id,
        breedId: ctx.breed.id,
        dob: '2026-06-01',
        sex: 'Female',
        colour: 'White',
        fatherName: 'Champion Max',
        motherName: 'Bella',
        kciRegistered: true,
      },
      ctx.vendor1
    );

    const res = await createPetHandler(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    ctx.trackPet(body.data.id);
    expect(body.data.petId).toMatch(/^FUR-PET-\d{6}$/);
    expect(body.data.inventoryOwner).toBe('VENDOR');
    expect(body.data.vendorId).toBe(ctx.vendor1.id);
    expect(body.data.kciRegistered).toBe(true);
  });

  it('should validate status transitions according to the state machine', () => {
    expect(validatePetTransition('AVAILABLE', 'RESERVED')).toBe(true);
    expect(validatePetTransition('AVAILABLE', 'ASSIGNED_TO_ORDER')).toBe(true);
    expect(validatePetTransition('ASSIGNED_TO_ORDER', 'PICKUP_PENDING')).toBe(true);
    expect(validatePetTransition('ASSIGNED_TO_ORDER', 'RETURNED')).toBe(true);

    expect(() => validatePetTransition('AVAILABLE', 'DELIVERED')).toThrow(
      /Invalid Pet status transition/
    );
  });

  it('should allow Admin to transfer ownership between Furora and Vendor and log audit trail', async () => {
    const createReq = ctx.authRequest(
      'http://localhost:3000/api/pets',
      'POST',
      {
        categoryId: ctx.category.id,
        breedId: ctx.breed.id,
        dob: '2026-06-01',
        sex: 'Male',
        colour: 'Black',
        inventoryOwner: 'FURORA',
      },
      ctx.admin
    );
    const createRes = await createPetHandler(createReq);
    const newPet = (await createRes.json()).data;
    ctx.trackPet(newPet.id);

    const transferReq = ctx.authRequest(
      `http://localhost:3000/api/pets/${newPet.id}/transfer`,
      'POST',
      {
        targetOwner: 'VENDOR',
        targetVendorId: ctx.vendor2.id,
        reason: 'Consignment to partner kennel',
      },
      ctx.admin
    );
    const transferRes = await transferPetHandler(transferReq, { params: { id: newPet.id } });
    expect(transferRes.status).toBe(200);

    const updatedPet = (await transferRes.json()).data;
    expect(updatedPet.inventoryOwner).toBe('VENDOR');
    expect(updatedPet.vendorId).toBe(ctx.vendor2.id);

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'INVENTORY_OWNERSHIP_MOVE' },
      orderBy: { timestamp: 'desc' },
    });
    expect(audit).toBeTruthy();
    expect(audit?.metadata).toContain(newPet.petId);
  });
});
