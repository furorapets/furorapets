import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import prisma from '../src/lib/prisma';
import { GET as getVendors, POST as postVendor } from '../src/app/api/vendors/route';
import { PUT as updateVendor } from '../src/app/api/vendors/[id]/route';
import { GET as checkPartnerStatus, POST as submitPartnerApplication } from '../src/app/api/vendor-onboarding/route';
import { POST as uploadDocument } from '../src/app/api/upload/route';
import { GET as getUsers } from '../src/app/api/users/route';
import { deleteFromR2 } from '../src/lib/r2';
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

  it('Public Onboarding Uploads: allows unauthenticated uploads to all onboarding doc folders and rejects staff-only folders', async () => {
    const allowedFolders = ['kennel-certs', 'breeder-kyc', 'trade-licenses', 'other-docs', 'bank-proofs', 'vet-certs'];
    const createdLocalFiles: string[] = [];
    const createdR2Keys: string[] = [];

    try {
      for (const folder of allowedFolders) {
        const form = new FormData();
        form.append('folder', folder);
        form.append('file', new File([Buffer.from('%PDF-1.4\n%test')], `${folder}-doc.pdf`, { type: 'application/pdf' }));

        const req = new NextRequest('http://localhost:3000/api/upload', {
          method: 'POST',
          headers: { 'x-forwarded-for': '203.0.113.77' },
          body: form,
        });
        const res = await uploadDocument(req);
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.success).toBe(true);
        expect(json.url).toContain(`/${folder}/`);
        if (json.storage === 'LOCAL_DISK' && json.url) {
          createdLocalFiles.push(path.join(process.cwd(), 'public', json.url.replace(/^\//, '')));
        } else if (json.storage === 'CLOUDFLARE_R2' && json.url) {
          const parsedKey = String(json.url).replace(/^https?:\/\/[^/]+\//, '');
          if (parsedKey) createdR2Keys.push(parsedKey);
        }
      }

      for (const restrictedFolder of ['pets', 'orders/medical']) {
        const form = new FormData();
        form.append('folder', restrictedFolder);
        form.append('file', new File([Buffer.from('%PDF-1.4\n%test')], 'pet.pdf', { type: 'application/pdf' }));
        const req = new NextRequest('http://localhost:3000/api/upload', {
          method: 'POST',
          headers: { 'x-forwarded-for': '203.0.113.77' },
          body: form,
        });
        const res = await uploadDocument(req);
        expect(res.status).toBe(401);
      }
    } finally {
      for (const filePath of createdLocalFiles) {
        await fs.unlink(filePath).catch(() => {});
      }
      for (const key of createdR2Keys) {
        await deleteFromR2(key).catch(() => {});
      }
    }
  });

  it('Admin Verification Gate: blocks APPROVE on DRAFT/incomplete breeder without mandatory docs, then succeeds once 4 mandatory docs exist (Vet MoU optional)', async () => {
    const draftEmail = `draft_gate_${Date.now()}@furora.com`;
    const draftUser = await prisma.user.create({
      data: {
        name: 'Draft Incomplete Kennel',
        email: draftEmail,
        phone: `+91 97${Math.floor(10000000 + Math.random() * 89999999)}`,
        role: 'VENDOR',
        onboardingStatus: 'DRAFT',
      },
    });
    ctx.trackUser(draftUser.id);

    const blockedReq = ctx.authRequest(
      `http://localhost:3000/api/vendors/${draftUser.id}`,
      'PUT',
      { action: 'APPROVE' },
      ctx.admin
    );
    const blockedRes = await updateVendor(blockedReq, { params: Promise.resolve({ id: draftUser.id }) });
    const blockedJson = await blockedRes.json();
    expect(blockedRes.status).toBe(400);
    expect(blockedJson.success).toBe(false);
    expect(blockedJson.error).toContain('Cannot approve breeder');

    const submitReq = ctx.authRequest('http://localhost:3000/api/vendor-onboarding', 'POST', {
      name: 'Draft Incomplete Kennel',
      email: draftEmail,
      phone: draftUser.phone,
      address: 'Kochi, Kerala',
      kennelRegNumber: 'AWBI-KL-2026-101',
      kennelRegDoc: 'https://docs.furora.com/awbi-cert.pdf',
      govIdDoc: 'https://docs.furora.com/aadhaar.pdf',
      tradeLicenseDoc: 'https://docs.furora.com/trade.pdf',
      bankDetailsDoc: 'https://docs.furora.com/cheque.pdf',
      kciExpiryDate: '2027-06-30',
      tradeLicenseExpiry: '2027-08-15',
      ethicalDeclaration: true,
    });
    const submitRes = await submitPartnerApplication(submitReq);
    const submitJson = await submitRes.json();
    expect(submitRes.status).toBe(200);
    expect(submitJson.data.onboardingStatus).toBe('PENDING');

    const approveReq = ctx.authRequest(
      `http://localhost:3000/api/vendors/${draftUser.id}`,
      'PUT',
      { action: 'APPROVE' },
      ctx.admin
    );
    const approveRes = await updateVendor(approveReq, { params: Promise.resolve({ id: draftUser.id }) });
    const approveJson = await approveRes.json();
    expect(approveRes.status).toBe(200);
    expect(approveJson.data.onboardingStatus).toBe('APPROVED');
    expect(approveJson.data.compliance).toBeDefined();

    // Verify GET /api/vendor-onboarding (Admin/Owner) and GET /api/vendors?id= return all expiry & bank details cleanly
    const ownerResumeReq = ctx.authRequest(
      `http://localhost:3000/api/vendor-onboarding?email=${encodeURIComponent(draftEmail)}`,
      'GET',
      undefined,
      ctx.admin
    );
    const ownerResumeRes = await checkPartnerStatus(ownerResumeReq);
    const ownerResumeJson = await ownerResumeRes.json();
    expect(ownerResumeRes.status).toBe(200);
    expect(ownerResumeJson.data.kciExpiryDate).toBeTruthy();
    expect(ownerResumeJson.data.tradeLicenseExpiry).toBeTruthy();

    const adminVendorByIdReq = ctx.authRequest(
      `http://localhost:3000/api/vendors?id=${encodeURIComponent(draftUser.id)}`,
      'GET',
      undefined,
      ctx.admin
    );
    const adminVendorByIdRes = await getVendors(adminVendorByIdReq);
    const adminVendorByIdJson = await adminVendorByIdRes.json();
    expect(adminVendorByIdRes.status).toBe(200);
    expect(adminVendorByIdRes.headers.get('cache-control')).toBe('no-store');
    expect(adminVendorByIdJson.data).toHaveLength(1);
    expect(adminVendorByIdJson.data[0].kciExpiryDate).toBeTruthy();
    expect(adminVendorByIdJson.data[0].tradeLicenseExpiry).toBeTruthy();
  });

  it('Users Endpoint Compliance: GET /api/users?role=VENDOR returns evaluated compliance status', async () => {
    const expiredVendor = await prisma.user.create({
      data: {
        name: 'Expired Cert Test Kennel',
        email: `expired_user_ep_${Date.now()}@furora.com`,
        phone: `+91 96${Math.floor(10000000 + Math.random() * 89999999)}`,
        role: 'VENDOR',
        onboardingStatus: 'APPROVED',
        kennelRegExpiry: new Date('2020-01-01'),
      },
    });
    ctx.trackUser(expiredVendor.id);

    const req = ctx.authRequest('http://localhost:3000/api/users?role=VENDOR', 'GET', undefined, ctx.admin);
    const res = await getUsers(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    const matched = (json.data || []).find((u: any) => u.id === expiredVendor.id);
    expect(matched).toBeDefined();
    expect(matched.compliance).toBeDefined();
    expect(matched.compliance.hasExpiredCert).toBe(true);
  });
});
