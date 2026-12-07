import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { POST as createCategoryHandler } from '../src/app/api/categories/route';
import { POST as createBreedHandler, GET as listBreedsHandler } from '../src/app/api/breeds/route';
import { PUT as updateBreedHandler } from '../src/app/api/breeds/[id]/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 1: Foundations — DB, RBAC & Category/Breed Management', () => {
  const ctx = new TestSuiteContext('p1');
  let restoredInactiveBreedId: string | null = null;

  beforeAll(async () => {
    await ctx.init();
  });

  afterAll(async () => {
    if (restoredInactiveBreedId) {
      await prisma.breed
        .update({ where: { id: restoredInactiveBreedId }, data: { active: false } })
        .catch(() => {});
    }
    await ctx.cleanup();
  });

  it('should have seeded 6 standard top-level categories', async () => {
    const categories = await prisma.category.findMany();
    expect(categories.length).toBeGreaterThanOrEqual(6);
    const names = categories.map((c) => c.name);
    expect(names).toContain('Dogs');
    expect(names).toContain('Cats');
    expect(names).toContain('Fish');
    expect(names).toContain('Birds');
    expect(names).toContain('Small Animals');
    expect(names).toContain('Reptiles');
  });

  it('should reject category creation from non-admin users (RBAC check)', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/categories',
      'POST',
      { name: 'Exotic Birds' },
      ctx.sales
    );
    const res = await createCategoryHandler(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('is not authorized');
  });

  it('should allow category creation by ADMIN', async () => {
    const testCatName = `TestCat-${Date.now()}`;
    const req = ctx.authRequest(
      'http://localhost:3000/api/categories',
      'POST',
      { name: testCatName },
      ctx.admin
    );
    const res = await createCategoryHandler(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.name).toBe(testCatName);
    ctx.trackCategory(body.data.id);
  });

  it('should reject breed creation from non-admin users (RBAC check)', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/breeds',
      'POST',
      { categoryId: ctx.category.id, name: 'Rottweiler' },
      ctx.vendor1
    );
    const res = await createBreedHandler(req);
    expect(res.status).toBe(403);
  });

  it('should allow breed creation by ADMIN and enforce unique name per category', async () => {
    const breedName = `Breed-${Date.now()}`;
    const req = ctx.authRequest(
      'http://localhost:3000/api/breeds',
      'POST',
      { categoryId: ctx.category.id, name: breedName, active: true },
      ctx.admin
    );
    const res = await createBreedHandler(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    ctx.trackBreed(body.data.id);

    const reqDup = ctx.authRequest(
      'http://localhost:3000/api/breeds',
      'POST',
      { categoryId: ctx.category.id, name: breedName, active: true },
      ctx.admin
    );
    const resDup = await createBreedHandler(reqDup);
    expect(resDup.status).toBe(409);
  });

  it('should toggle breed active status and filter inactive breeds for non-admins', async () => {
    const inactiveBreed = ctx.inactiveBreed!;
    expect(inactiveBreed).toBeTruthy();

    const reqNonAdmin = ctx.authRequest(
      `http://localhost:3000/api/breeds?categoryId=${inactiveBreed.categoryId}&activeOnly=true`,
      'GET',
      undefined,
      ctx.customer1
    );
    const resNonAdmin = await listBreedsHandler(reqNonAdmin);
    const dataNonAdmin = await resNonAdmin.json();
    const ids = dataNonAdmin.data.map((b: any) => b.id);
    expect(ids).not.toContain(inactiveBreed.id);

    const reqToggle = ctx.authRequest(
      `http://localhost:3000/api/breeds/${inactiveBreed.id}`,
      'PUT',
      { active: true },
      ctx.admin
    );
    const resToggle = await updateBreedHandler(reqToggle, { params: { id: inactiveBreed.id } });
    expect(resToggle.status).toBe(200);
    restoredInactiveBreedId = inactiveBreed.id;

    const reqNonAdminAfter = ctx.authRequest(
      `http://localhost:3000/api/breeds?categoryId=${inactiveBreed.categoryId}&activeOnly=true`,
      'GET',
      undefined,
      ctx.customer1
    );
    const resNonAdminAfter = await listBreedsHandler(reqNonAdminAfter);
    const dataAfter = await resNonAdminAfter.json();
    const idsAfter = dataAfter.data.map((b: any) => b.id);
    expect(idsAfter).toContain(inactiveBreed.id);

    await prisma.breed.update({
      where: { id: inactiveBreed.id },
      data: { active: false },
    });
    restoredInactiveBreedId = null;
  });
});
