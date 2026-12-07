import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { POST as postVendor } from '../src/app/api/vendors/route';
import { PUT as updateVendor } from '../src/app/api/vendors/[id]/route';
import { GET as checkPartnerStatus, POST as submitPartnerApplication } from '../src/app/api/vendor-onboarding/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Dual-Channel Vendor Onboarding & Verification Feedback Loop', () => {
  const ctx = new TestSuiteContext('dual_onb');
  const testPartnerEmail = `partner_${Date.now()}@furoratest.com`;
  let partnerId = '';

  beforeAll(async () => {
    await ctx.init();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('Channel 2 (Public Partner Landing Page): breeder submits onboarding application with compliance documents', async () => {
    const payload = {
      name: 'Blue Ridge K9 Academy & Kennel',
      email: testPartnerEmail,
      phone: `+91 99${Math.floor(10000000 + Math.random() * 89999999)}`,
      address: 'Plot 42, Devanahalli Highway, Bangalore',
      kennelRegNumber: 'KCI-BREED-2026-9901',
      kennelRegDoc: 'https://docs.furora.com/kci-cert-blueridge.pdf',
      govIdDoc: 'https://docs.furora.com/aadhaar-proprietor.pdf',
      tradeLicenseDoc: 'https://docs.furora.com/bbmp-trade-license.pdf',
      vetAffiliationDoc: 'https://docs.furora.com/vet-clinic-mou.pdf',
      bankDetailsDoc: 'https://docs.furora.com/canceled-cheque.pdf',
      ethicalDeclaration: true,
    };

    const req = ctx.authRequest('http://localhost:3000/api/vendor-onboarding', 'POST', payload);
    const res = await submitPartnerApplication(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.success).toBe(true);
    expect(json.data.onboardingStatus).toBe('PENDING');
    expect(json.data.kennelRegNumber).toBe('KCI-BREED-2026-9901');
    partnerId = json.data.id;
    ctx.trackUser(partnerId);
  });

  it('Partner Status Tracking: unauthenticated GET redacts PII/bank fields; Admin GET returns full profile', async () => {
    const unauthReq = ctx.authRequest(
      `http://localhost:3000/api/vendor-onboarding?email=${encodeURIComponent(testPartnerEmail)}`,
      'GET'
    );
    const res = await checkPartnerStatus(unauthReq);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.onboardingStatus).toBe('PENDING');
    expect(json.data.kennelRegNumber).toBe('KCI-BREED-2026-9901');
    expect(json.data.email).toBeUndefined();
    expect(json.data.phone).toBeUndefined();
    expect(json.data.govIdDoc).toBeUndefined();
    expect(json.data.bankAccountNumber).toBeUndefined();

    const adminReq = ctx.authRequest(
      `http://localhost:3000/api/vendor-onboarding?email=${encodeURIComponent(testPartnerEmail)}`,
      'GET',
      undefined,
      ctx.admin
    );
    const adminRes = await checkPartnerStatus(adminReq);
    const adminJson = await adminRes.json();
    expect(adminRes.status).toBe(200);
    expect(adminJson.data.email).toBe(testPartnerEmail);
  });

  it('Admin Review & Feedback: Admin inspects documents and requests re-submission with feedback notes', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/vendors/${partnerId}`,
      'PUT',
      {
        action: 'REQUEST_CHANGES',
        onboardingNotes: 'Govt ID Aadhaar scan is partially blurred and Vet MoU expired on October 2026. Please upload clear, updated copies.',
      },
      ctx.admin
    );

    const res = await updateVendor(req, { params: Promise.resolve({ id: partnerId }) });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.onboardingStatus).toBe('CHANGES_REQUESTED');
    expect(json.data.onboardingNotes).toContain('blurred');
  });

  it('Partner Re-submission: Partner updates flagged documents via public onboarding endpoint, resetting status to PENDING', async () => {
    const adminGetReq = ctx.authRequest(
      `http://localhost:3000/api/vendor-onboarding?email=${encodeURIComponent(testPartnerEmail)}`,
      'GET',
      undefined,
      ctx.admin
    );
    const existingProfile = (await (await checkPartnerStatus(adminGetReq)).json()).data;

    const updatePayload = {
      name: 'Blue Ridge K9 Academy & Kennel',
      email: testPartnerEmail,
      phone: existingProfile.phone,
      address: 'Plot 42, Devanahalli Highway, Bangalore',
      kennelRegNumber: 'KCI-BREED-2026-9901',
      kennelRegDoc: 'https://docs.furora.com/kci-cert-blueridge.pdf',
      govIdDoc: 'https://docs.furora.com/aadhaar-proprietor-HD-CLEAR.pdf',
      tradeLicenseDoc: 'https://docs.furora.com/bbmp-trade-license.pdf',
      vetAffiliationDoc: 'https://docs.furora.com/vet-clinic-mou-RENEWED-2027.pdf',
      bankDetailsDoc: 'https://docs.furora.com/canceled-cheque.pdf',
      ethicalDeclaration: true,
      isResubmission: true,
    };

    const req = ctx.authRequest('http://localhost:3000/api/vendor-onboarding', 'POST', updatePayload);
    const res = await submitPartnerApplication(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.isResubmission).toBe(true);
    expect(json.data.onboardingStatus).toBe('PENDING');
  });

  it('Admin Approval: Admin verifies renewed documents and approves the kennel partner', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/vendors/${partnerId}`,
      'PUT',
      {
        action: 'APPROVE',
        onboardingNotes: 'All 5 documents verified and compliant with Furora ethical breeding standard.',
      },
      ctx.admin
    );

    const res = await updateVendor(req, { params: Promise.resolve({ id: partnerId }) });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.onboardingStatus).toBe('APPROVED');
  });

  it('Channel 1 (Admin Dashboard Direct Onboarding): Admin can onboard a vendor directly with complete compliance documents', async () => {
    const directEmail = `direct_vendor_${Date.now()}@furora.com`;
    const payload = {
      name: 'Grand Champion Siberian Kennels',
      email: directEmail,
      phone: `+91 91${Math.floor(10000000 + Math.random() * 89999999)}`,
      address: 'Sector 5, Alkapuri, Vadodara',
      kennelRegNumber: 'KCI-KEN-2026-4412',
      kennelRegDoc: 'https://docs.furora.com/kci-direct-cert.pdf',
      govIdDoc: 'https://docs.furora.com/pan-direct.pdf',
      tradeLicenseDoc: 'https://docs.furora.com/vmc-trade-license.pdf',
      vetAffiliationDoc: 'https://docs.furora.com/vadodara-vet-mou.pdf',
      bankDetailsDoc: 'https://docs.furora.com/direct-cheque.pdf',
      onboardingStatus: 'APPROVED',
    };

    const req = ctx.authRequest('http://localhost:3000/api/vendors', 'POST', payload, ctx.admin);
    const res = await postVendor(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.success).toBe(true);
    expect(json.data.onboardingStatus).toBe('APPROVED');
    expect(json.data.role).toBe('VENDOR');
    ctx.trackUser(json.data.id);
  });
});
