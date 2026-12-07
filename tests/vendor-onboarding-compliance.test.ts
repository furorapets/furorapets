import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { POST } from '../src/app/api/users/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Vendor Onboarding Compliance & Mandatory Documents', () => {
  const ctx = new TestSuiteContext('onb_comp');

  beforeAll(async () => {
    await ctx.init();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('should reject vendor creation if mandatory compliance documents are missing', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/users',
      'POST',
      {
        name: 'Incomplete Kennel',
        email: `incomplete_${Date.now()}@kennel.com`,
        role: 'VENDOR',
        kennelRegNumber: 'KCI-9999',
        govIdDoc: 'https://docs.test/id.pdf',
        tradeLicenseDoc: 'https://docs.test/trade.pdf',
        vetAffiliationDoc: 'https://docs.test/vet.pdf',
        bankDetailsDoc: 'https://docs.test/bank.pdf',
      },
      ctx.admin
    );

    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
    expect(data.error).toContain('Kennel registration certificate document is mandatory');
  });

  it('should successfully onboard vendor with all 5 mandatory compliance docs and lock visibility to ADMIN_ONLY', async () => {
    const testEmail = `verified_kennel_${Date.now()}@furora.com`;
    const suffix = Date.now().toString();
    const docUrls = [
      `https://furora-docs.storage/vendors/kci-apex-cert-${suffix}.pdf`,
      `https://furora-docs.storage/vendors/owner-aadhaar-pan-${suffix}.pdf`,
      `https://furora-docs.storage/vendors/bbmp-trade-license-${suffix}.pdf`,
      `https://furora-docs.storage/vendors/vet-care-mou-${suffix}.pdf`,
      `https://furora-docs.storage/vendors/hdfc-canceled-cheque-${suffix}.pdf`,
    ];

    const req = ctx.authRequest(
      'http://localhost:3000/api/users',
      'POST',
      {
        name: 'Apex Canine Breeding & Kennels',
        email: testEmail,
        role: 'VENDOR',
        phone: '+91 9888877777',
        address: 'Sector 4, Whitefield, Bangalore',
        kennelRegNumber: 'KCI-BLR-2024-8871',
        kennelRegDoc: docUrls[0],
        govIdDoc: docUrls[1],
        tradeLicenseDoc: docUrls[2],
        vetAffiliationDoc: docUrls[3],
        bankDetailsDoc: docUrls[4],
        onboardingStatus: 'APPROVED',
        sendCredentialsEmail: false,
      },
      ctx.admin
    );

    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.success).toBe(true);
    expect(data.data.name).toBe('Apex Canine Breeding & Kennels');
    expect(data.data.kennelRegNumber).toBe('KCI-BLR-2024-8871');
    expect(data.data.onboardingStatus).toBe('APPROVED');
    ctx.trackUser(data.data.id);

    const createdDocs = await prisma.document.findMany({
      where: { fileUrl: { in: docUrls } },
    });

    expect(createdDocs.length).toBe(5);
    for (const doc of createdDocs) {
      expect(doc.visibility).toBe('ADMIN_ONLY');
    }

    await prisma.document.deleteMany({
      where: { fileUrl: { in: docUrls } },
    });
  });
});
