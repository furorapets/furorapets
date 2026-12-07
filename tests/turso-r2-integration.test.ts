import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '@/lib/prisma';
import { getR2PublicUrl } from '@/lib/r2';
import { POST as storagePresignedHandler } from '@/app/api/storage/presigned-url/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Database & Cloudflare R2 Storage Integration', () => {
  const ctx = new TestSuiteContext('r2');

  beforeAll(async () => {
    await ctx.init();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('1. Prisma database connection works seamlessly', async () => {
    const userCount = await prisma.user.count();
    expect(typeof userCount).toBe('number');
    expect(userCount).toBeGreaterThan(0);

    const categoryCount = await prisma.category.count();
    expect(categoryCount).toBeGreaterThanOrEqual(6);

    const orderCount = await prisma.order.count();
    expect(typeof orderCount).toBe('number');
  });

  it('2. Cloudflare R2 URL generator formats public asset links cleanly', () => {
    const testKey = 'pets/FUR-PET-0001/pickup-12345.jpg';
    const publicUrl = getR2PublicUrl(testKey);
    expect(publicUrl).toContain(testKey);
  });

  it('3. /api/storage/presigned-url returns secure upload parameters for authenticated staff', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/storage/presigned-url',
      'POST',
      {
        fileName: 'medical-cert-clearance.pdf',
        fileType: 'application/pdf',
        folder: 'medical-records',
      },
      ctx.admin
    );

    const res = await storagePresignedHandler(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.key).toContain('medical-records/');
    expect(json.data.uploadUrl).toBeDefined();
    expect(json.data.fileUrl).toBeDefined();
  });

  it('4. /api/storage/presigned-url rejects unauthenticated uploads (401)', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/storage/presigned-url',
      'POST',
      {
        fileName: 'malicious.html',
        fileType: 'text/html',
        folder: 'uploads',
      }
    );

    const res = await storagePresignedHandler(req);
    expect(res.status).toBe(401);
  });
});
