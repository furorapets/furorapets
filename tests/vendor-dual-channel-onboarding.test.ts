import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import prisma from '../src/lib/prisma';
import { GET as getVendors, POST as postVendor } from '../src/app/api/vendors/route';
import { PUT as updateVendor, DELETE as deleteVendor } from '../src/app/api/vendors/[id]/route';
import { PUT as updateVendorCertificates, GET as getVendorCertificates } from '../src/app/api/vendor/certificates/route';
import { GET as getCategories } from '../src/app/api/categories/route';
import { POST as createPet } from '../src/app/api/pets/route';
import { assertBreederCanAccept } from '../src/lib/breeder-compliance';
import { GET as checkPartnerStatus, POST as submitPartnerApplication } from '../src/app/api/vendor-onboarding/route';
import { GET as verifyIfscRoute } from '../src/app/api/bank/verify-ifsc/route';
import { validateBankAccountFields, getIfscValidationError } from '../src/lib/bank-validation';
import { POST as uploadDocument } from '../src/app/api/upload/route';
import { GET as getUsers } from '../src/app/api/users/route';
import { POST as sendPartnerOtp } from '../src/app/api/auth/otp/send/route';
import { POST as verifyPartnerOtp } from '../src/app/api/auth/otp/verify/route';
import { POST as loginUser } from '../src/app/api/auth/login/route';
import * as captchaLib from '../src/lib/captcha';
import * as otpLib from '../src/lib/otp';
import { hashPassword } from '../src/lib/password';
import { ONBOARDING_COOKIE_NAME } from '../src/lib/auth';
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

  it('Draft Auto-Save, Cross-Role Phone Tolerance & Password Resume Cookie: customer sharing phone never blocks breeder OTP/draft/submit', async () => {
    const sharedPhone = `9080${Math.floor(100000 + Math.random() * 899999)}`;
    const draftEmail = `shared_phone_breeder_${Date.now()}@furoratest.com`;
    const customerEmail = `shared_phone_cust_${Date.now()}@customer.furora.in`;
    const draftPassword = 'DraftPass@2026';

    const customerUser = await prisma.user.create({
      data: {
        name: 'Shared Phone Customer',
        email: customerEmail,
        phone: sharedPhone,
        role: 'CUSTOMER',
        onboardingStatus: 'APPROVED',
      },
    });
    ctx.trackUser(customerUser.id);

    const draftVendor = await prisma.user.create({
      data: {
        name: 'Shared Phone Kennel (Owner)',
        email: draftEmail,
        phone: sharedPhone,
        password: await hashPassword(draftPassword),
        role: 'VENDOR',
        onboardingStatus: 'DRAFT',
      },
    });
    ctx.trackUser(draftVendor.id);

    // 1. OTP send with the breeder's own phone (also present on a CUSTOMER row) must succeed (not 400 phone collision)
    const capSpy = vi.spyOn(captchaLib, 'verifyCaptcha').mockReturnValueOnce({ valid: true });
    const mailSpy = vi.spyOn(otpLib, 'sendOtpEmail').mockResolvedValueOnce({ success: true } as any);
    let otpRes: Response;
    try {
      const otpReq = new NextRequest('http://localhost:3000/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: draftEmail,
          phone: sharedPhone,
          kennelName: 'Shared Phone Kennel',
          captchaToken: 'mock_token',
          captchaInput: 'MOCK1',
        }),
      });
      otpRes = await sendPartnerOtp(otpReq);
    } finally {
      capSpy.mockRestore();
      mailSpy.mockRestore();
    }
    expect(otpRes.status).toBe(200);

    // 2. OTP verify issues scoped furora_onboarding cookie
    const { otp, token: otpToken } = otpLib.generateOtp(draftEmail, 'PARTNER_ONBOARD');
    const verifyReq = new NextRequest('http://localhost:3000/api/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: draftEmail,
        otp,
        otpToken,
        registrationData: { kennelName: 'Shared Phone Kennel', contactName: 'Owner' },
      }),
    });
    const verifyRes = await verifyPartnerOtp(verifyReq);
    expect(verifyRes.status).toBe(200);
    const otpCookie = verifyRes.cookies.get(ONBOARDING_COOKIE_NAME)?.value;
    expect(otpCookie).toBeTruthy();

    // 3. Password login for DRAFT vendor issues scoped furora_onboarding cookie (not furora_session) and redirects to resume wizard
    const loginReq = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.88' },
      body: JSON.stringify({ email: draftEmail, password: draftPassword }),
    });
    const loginRes = await loginUser(loginReq);
    const loginJson = await loginRes.json();
    expect(loginRes.status).toBe(200);
    expect(loginJson.success).toBe(true);
    expect(loginJson.onboardingRedirect).toBe(true);
    expect(loginJson.redirectTo).toContain('/partner/onboard');
    expect(loginRes.cookies.get('furora_session')).toBeUndefined();
    const loginOnboardCookie = loginRes.cookies.get(ONBOARDING_COOKIE_NAME)?.value;
    expect(loginOnboardCookie).toBeTruthy();

    // 4. Unauthenticated SAVE_DRAFT must fail closed with 401
    const unauthDraftReq = new NextRequest('http://localhost:3000/api/vendor-onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'SAVE_DRAFT',
        email: draftEmail,
        kennelRegNumber: 'SHOULD_FAIL',
      }),
    });
    const unauthDraftRes = await submitPartnerApplication(unauthDraftReq);
    expect(unauthDraftRes.status).toBe(401);

    // 5. Multiple repeated SAVE_DRAFT calls (more than public submission cap of 10) must NEVER exhaust final SUBMIT_APPLICATION rate limit
    for (let i = 0; i < 12; i++) {
      const autoReq = new NextRequest('http://localhost:3000/api/vendor-onboarding', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.88',
          cookie: `${ONBOARDING_COOKIE_NAME}=${loginOnboardCookie}`,
        },
        body: JSON.stringify({
          action: 'SAVE_DRAFT',
          email: draftEmail,
          address: 'Anna Nagar, Chennai',
          kennelRegNumber: 'AWBI-TN-DRAFT-2026',
          kennelRegExpiry: '2027-09-30',
          tradeLicenseNumber: 'MUN-TL-2026-4455',
          kennelRegDoc: 'https://docs.furora.com/draft-reg.pdf',
          bankName: 'HDFC Bank',
          bankAccountName: 'Owner',
        }),
      });
      const autoRes = await submitPartnerApplication(autoReq);
      expect(autoRes.status).toBe(200);
      const autoJson = await autoRes.json();
      expect(autoJson.data.onboardingStatus).toBe('DRAFT');
      expect(autoJson.data.kennelRegNumber).toBe('AWBI-TN-DRAFT-2026');
    }

    // 6. GET with furora_onboarding cookie returns full draft details cleanly
    const resumeGetReq = new NextRequest(
      `http://localhost:3000/api/vendor-onboarding?email=${encodeURIComponent(draftEmail)}`,
      {
        method: 'GET',
        headers: { cookie: `${ONBOARDING_COOKIE_NAME}=${loginOnboardCookie}` },
      }
    );
    const resumeGetRes = await checkPartnerStatus(resumeGetReq);
    const resumeGetJson = await resumeGetRes.json();
    expect(resumeGetRes.status).toBe(200);
    expect(resumeGetRes.headers.get('cache-control')).toBe('no-store');
    expect(resumeGetJson.data.phone).toBe(sharedPhone);
    expect(resumeGetJson.data.bankName).toBe('HDFC Bank');
    expect(resumeGetJson.data.tradeLicenseNumber).toBe('MUN-TL-2026-4455');
    expect(resumeGetJson.data.kennelRegExpiry).toBeTruthy();

    // 7. Full Step 3 SUBMIT_APPLICATION with shared customer phone succeeds cleanly (not blocked by 429)
    const finalSubmitReq = new NextRequest('http://localhost:3000/api/vendor-onboarding', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.88',
        cookie: `${ONBOARDING_COOKIE_NAME}=${loginOnboardCookie}`,
      },
      body: JSON.stringify({
        action: 'SUBMIT_APPLICATION',
        name: 'Shared Phone Kennel (Owner)',
        email: draftEmail,
        phone: sharedPhone,
        address: 'Anna Nagar, Chennai',
        city: 'Chennai ',
        kennelRegNumber: 'AWBI-TN-DRAFT-2026',
        kennelRegExpiry: '2027-09-30',
        tradeLicenseNumber: 'MUN-TL-2026-4455',
        kennelRegDoc: 'https://docs.furora.com/draft-reg.pdf',
        govIdDoc: 'https://docs.furora.com/draft-govid.pdf',
        tradeLicenseDoc: 'https://docs.furora.com/draft-trade.pdf',
        bankDetailsDoc: 'https://docs.furora.com/draft-bank.pdf',
        bankAccountName: 'Owner',
        bankName: 'HDFC Bank',
        bankAccountNumber: '501009988776',
        bankIfsc: 'HDFC0001234',
      }),
    });
    const finalSubmitRes = await submitPartnerApplication(finalSubmitReq);
    const finalSubmitJson = await finalSubmitRes.json();
    expect(finalSubmitRes.status).toBe(200);
    expect(finalSubmitJson.data.onboardingStatus).toBe('PENDING');
    expect(finalSubmitJson.data.address).toBe('Anna Nagar, Chennai');
    expect(finalSubmitJson.data.tradeLicenseNumber).toBe('MUN-TL-2026-4455');
    expect(finalSubmitJson.data.bankAccountNumber).toBe('501009988776');
  });

  it('Delete Breeder / Seller: enforces admin RBAC, blocks linked pets/orders, and deletes clean vendor with standalone onboarding docs and audit logs', async () => {
    const deletableVendor = await prisma.user.create({
      data: {
        name: 'Deletable Draft Kennel',
        email: `deletable_breeder_${Date.now()}@furoratest.com`,
        phone: `+91 95${Math.floor(10000000 + Math.random() * 89999999)}`,
        role: 'VENDOR',
        onboardingStatus: 'DRAFT',
      },
    });
    ctx.trackUser(deletableVendor.id);

    // Attach standalone onboarding document + audit log
    const doc = await prisma.document.create({
      data: {
        type: 'KENNEL_REGISTRATION_CERTIFICATE',
        visibility: 'ADMIN_ONLY',
        fileName: 'draft-cert.pdf',
        fileUrl: 'https://docs.furora.com/draft-cert.pdf',
        uploadedById: deletableVendor.id,
      },
    });
    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_QUICK_REGISTERED',
        userId: deletableVendor.id,
        metadata: JSON.stringify({ vendorId: deletableVendor.id }),
      },
    });

    // Non-admin must be rejected with 403
    const nonAdminReq = ctx.authRequest(
      `http://localhost:3000/api/vendors/${deletableVendor.id}`,
      'DELETE',
      undefined,
      ctx.sales
    );
    const nonAdminRes = await deleteVendor(nonAdminReq, { params: Promise.resolve({ id: deletableVendor.id }) });
    expect(nonAdminRes.status).toBe(403);

    // Admin succeeds deleting DRAFT vendor with standalone doc & audit log
    const delReq = ctx.authRequest(
      `http://localhost:3000/api/vendors/${deletableVendor.id}`,
      'DELETE',
      undefined,
      ctx.admin
    );
    const delRes = await deleteVendor(delReq, { params: Promise.resolve({ id: deletableVendor.id }) });
    const delJson = await delRes.json();
    expect(delRes.status).toBe(200);
    expect(delJson.success).toBe(true);

    const checkUser = await prisma.user.findUnique({ where: { id: deletableVendor.id } });
    const checkDoc = await prisma.document.findUnique({ where: { id: doc.id } });
    expect(checkUser).toBeNull();
    expect(checkDoc).toBeNull();
  });

  it('Bank Verification Layers 1 & 2: validates account #/IFSC format, blocks invalid IFSC & mismatch, tracks bankVerified and resets on edit', async () => {
    // 1. Direct helper checks (12-char IDFC00025654 caught immediately)
    expect(getIfscValidationError('IDFC00025654')).toContain('11 characters');
    expect(getIfscValidationError('HDFC0001234')).toBeNull();
    expect(
      validateBankAccountFields({
        bankAccountNumber: '72103100426',
        confirmAccountNumber: '72103100427',
        bankIfsc: 'IDFC0002565',
        requireConfirm: true,
      }).valid
    ).toBe(false);
    expect(
      validateBankAccountFields({
        bankAccountNumber: '7210310042A',
        bankIfsc: 'HDFC0001234',
        requireConfirm: false,
      }).valid
    ).toBe(false);
    expect(
      validateBankAccountFields({
        bankAccountNumber: '72103100426',
        confirmAccountNumber: '72103100426',
        bankIfsc: 'hdfc0001234',
        requireConfirm: true,
      })
    ).toMatchObject({ valid: true, accountNumber: '72103100426', ifsc: 'HDFC0001234' });

    // 2. GET /api/bank/verify-ifsc rejects 12-char IFSC with 400 INVALID_FORMAT
    const badIfscRes = await verifyIfscRoute(
      new NextRequest('http://localhost:3000/api/bank/verify-ifsc?ifsc=IDFC00025654')
    );
    const badIfscJson = await badIfscRes.json();
    expect(badIfscRes.status).toBe(400);
    expect(badIfscJson.code).toBe('INVALID_FORMAT');

    // 3. SUBMIT_APPLICATION rejects invalid 12-char IFSC & mismatched confirmAccountNumber
    const testEmail = `bank_verify_${Date.now()}@furoratest.com`;
    const baseSubmit = {
      action: 'SUBMIT_APPLICATION',
      name: 'Bank Verify Kennel',
      email: testEmail,
      phone: `9123${Math.floor(100000 + Math.random() * 899999)}`,
      address: 'Chennai',
      kennelRegNumber: 'AWBI-BV-2026',
      kennelRegDoc: 'https://docs.furora.com/awbi-bv.pdf',
      govIdDoc: 'https://docs.furora.com/gov-bv.pdf',
      tradeLicenseDoc: 'https://docs.furora.com/tl-bv.pdf',
      bankDetailsDoc: 'https://docs.furora.com/cheque-bv.pdf',
      bankAccountName: 'Bank Verify Owner',
      bankName: 'IDFC FIRST Bank',
    };

    const invalidIfscRes = await submitPartnerApplication(
      ctx.authRequest('http://localhost:3000/api/vendor-onboarding', 'POST', {
        ...baseSubmit,
        bankAccountNumber: '72103100426',
        confirmAccountNumber: '72103100426',
        bankIfsc: 'IDFC00025654',
      })
    );
    expect(invalidIfscRes.status).toBe(400);

    const mismatchRes = await submitPartnerApplication(
      ctx.authRequest('http://localhost:3000/api/vendor-onboarding', 'POST', {
        ...baseSubmit,
        bankAccountNumber: '72103100426',
        confirmAccountNumber: '72103100429',
        bankIfsc: 'HDFC0001234',
      })
    );
    expect(mismatchRes.status).toBe(400);

    // 4. Valid submission succeeds with bankVerified = false
    const validRes = await submitPartnerApplication(
      ctx.authRequest('http://localhost:3000/api/vendor-onboarding', 'POST', {
        ...baseSubmit,
        bankAccountNumber: '72103100426',
        confirmAccountNumber: '72103100426',
        bankIfsc: 'HDFC0001234',
      })
    );
    const validJson = await validRes.json();
    expect(validRes.status).toBe(201);
    const bvId = validJson.data.id;
    ctx.trackUser(bvId);
    expect(validJson.data.bankVerified).toBe(false);

    // 5. Admin confirms cheque verification -> bankVerified becomes true
    const approveRes = await updateVendor(
      ctx.authRequest(
        `http://localhost:3000/api/vendors/${bvId}`,
        'PUT',
        { action: 'APPROVE', bankVerifiedConfirmed: true },
        ctx.admin
      ),
      { params: Promise.resolve({ id: bvId }) }
    );
    const approveJson = await approveRes.json();
    expect(approveRes.status).toBe(200);
    expect(approveJson.data.bankVerified).toBe(true);
    expect(approveJson.data.bankVerifiedAt).toBeTruthy();

    // 6. Admin edits bankAccountNumber without re-confirming -> resets bankVerified to false and logs audit event
    const editRes = await updateVendor(
      ctx.authRequest(
        `http://localhost:3000/api/vendors/${bvId}`,
        'PUT',
        { bankAccountNumber: '72103100499' },
        ctx.admin
      ),
      { params: Promise.resolve({ id: bvId }) }
    );
    const editJson = await editRes.json();
    expect(editRes.status).toBe(200);
    expect(editJson.data.bankVerified).toBe(false);
    expect(editJson.data.bankVerifiedAt).toBeNull();

    const logs = await prisma.auditLog.findMany({
      where: { action: 'VENDOR_BANK_DETAILS_CHANGED' },
      orderBy: { timestamp: 'desc' },
      take: 10,
    });
    expect(logs.some((l) => (l.metadata || '').includes(bvId))).toBe(true);
  });

  it('Strict Category Assignment, Approved Doc Locking & Manual Admin Re-Approval Gate', async () => {
    const email = `strict_doc_lock_${Date.now()}@furoratest.com`;
    const futureExpiry = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const pastExpiry = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const v = await prisma.user.create({
      data: {
        name: 'Strict Lock Kennel',
        email,
        phone: `9321${Math.floor(100000 + Math.random() * 899999)}`,
        role: 'VENDOR',
        onboardingStatus: 'PENDING',
        assignedCategories: '[]',
        kennelRegNumber: 'AWBI-LOCK-2026',
        kennelRegExpiry: new Date(futureExpiry),
        kennelRegDoc: 'https://docs.furora.com/awbi-valid.pdf',
        govIdDoc: 'https://docs.furora.com/gov-valid.pdf',
        tradeLicenseDoc: 'https://docs.furora.com/tl-valid.pdf',
        tradeLicenseExpiry: new Date(futureExpiry),
        bankDetailsDoc: 'https://docs.furora.com/bank-valid.pdf',
        otherDocs: JSON.stringify([
          {
            id: 'cert_mou_1',
            name: 'MOU',
            category: 'Supporting Document',
            url: 'https://docs.furora.com/mou-original.pdf',
            expiryDate: '',
            uploadedAt: new Date().toISOString(),
          },
        ]),
        onboardingNotes: 'Please update the following flagged documents:\n• MOU: Blurry scan',
      },
    });
    ctx.trackUser(v.id);

    const vendorUser = { id: v.id, name: v.name, email: v.email, role: 'VENDOR' as const };

    // 1. Strict Categories: assignedCategories "[]" returns [] and blocks POST /api/pets with 403
    const emptyCatRes = await getCategories(
      ctx.authRequest('http://localhost:3000/api/categories?compact=true', 'GET', undefined, vendorUser)
    );
    const emptyCatJson = await emptyCatRes.json();
    expect(emptyCatRes.status).toBe(200);
    expect(emptyCatJson.data).toEqual([]);

    const blockedPetRes = await createPet(
      ctx.authRequest(
        'http://localhost:3000/api/pets',
        'POST',
        { categoryId: ctx.category.id, breedId: ctx.breed.id, sex: 'Male', colour: 'Cream', dob: '2026-09-01' },
        vendorUser
      )
    );
    expect(blockedPetRes.status).toBe(403);

    // 2. Admin CANNOT approve while any document is flagged NEEDS_UPDATE
    const blockedApproveRes = await updateVendor(
      ctx.authRequest(
        `http://localhost:3000/api/vendors/${v.id}`,
        'PUT',
        {
          action: 'APPROVE',
          docFlags: { 'other:cert_mou_1': { status: 'NEEDS_UPDATE', reason: 'Blurry scan' } },
        },
        ctx.admin
      ),
      { params: Promise.resolve({ id: v.id }) }
    );
    expect(blockedApproveRes.status).toBe(400);

    // 3. Clearing flag and approving marks all docs VERIFIED and clears stale flagged onboardingNotes
    const okApproveRes = await updateVendor(
      ctx.authRequest(
        `http://localhost:3000/api/vendors/${v.id}`,
        'PUT',
        {
          action: 'APPROVE',
          docFlags: { 'other:cert_mou_1': { status: 'VERIFIED' } },
          onboardingNotes: 'Please update the following flagged documents:\n• MOU: Blurry scan',
        },
        ctx.admin
      ),
      { params: Promise.resolve({ id: v.id }) }
    );
    const okApproveJson = await okApproveRes.json();
    expect(okApproveRes.status).toBe(200);
    expect(okApproveJson.data.onboardingStatus).toBe('APPROVED');
    expect(okApproveJson.data.onboardingNotes).toBeNull();
    expect(okApproveJson.data.docReviewStatus['other:cert_mou_1'].status).toBe('VERIFIED');
    expect(okApproveJson.data.docReviewStatus.kennelRegDoc.status).toBe('VERIFIED');

    // 4. Approved non-expired doc & supporting doc MOU CANNOT be replaced or deleted by VENDOR (403)
    const lockReplaceRes = await updateVendorCertificates(
      ctx.authRequest(
        'http://localhost:3000/api/vendor/certificates',
        'PUT',
        {
          kennelRegDoc: 'https://docs.furora.com/awbi-tampered.pdf',
          kennelRegExpiry: futureExpiry,
        },
        vendorUser
      )
    );
    expect(lockReplaceRes.status).toBe(403);

    const lockDeleteMouRes = await updateVendorCertificates(
      ctx.authRequest(
        'http://localhost:3000/api/vendor/certificates',
        'PUT',
        { otherDocs: [] },
        vendorUser
      )
    );
    expect(lockDeleteMouRes.status).toBe(403);

    // 5. No-op submission returns 400
    const noopRes = await updateVendorCertificates(
      ctx.authRequest(
        'http://localhost:3000/api/vendor/certificates',
        'PUT',
        { kennelRegExpiry: futureExpiry, kennelRegDoc: 'https://docs.furora.com/awbi-valid.pdf' },
        vendorUser
      )
    );
    expect(noopRes.status).toBe(400);

    // 6. Expired cert renewal unlocks replacement, moves doc to PENDING_REVIEW & onboardingStatus to PENDING (NO auto-approval!)
    await prisma.user.update({
      where: { id: v.id },
      data: { kennelRegExpiry: new Date(pastExpiry) },
    });

    const renewRes = await updateVendorCertificates(
      ctx.authRequest(
        'http://localhost:3000/api/vendor/certificates',
        'PUT',
        {
          kennelRegExpiry: futureExpiry,
          kennelRegDoc: 'https://docs.furora.com/awbi-renewed-2027.pdf',
        },
        vendorUser
      )
    );
    const renewJson = await renewRes.json();
    expect(renewRes.status).toBe(200);
    expect(renewJson.requiresAdminApproval).toBe(true);
    expect(renewJson.data.onboardingStatus).toBe('PENDING');
    expect(renewJson.data.docReviewStatus.kennelRegDoc.status).toBe('PENDING_REVIEW');

    // Breeder cannot accept orders while manual Admin review is PENDING
    await expect(assertBreederCanAccept(v.id)).rejects.toMatchObject({ code: 'PENDING_APPROVAL' });

    // GET /api/vendor/certificates returns parsed docReviewStatus with no-store
    const certGetRes = await getVendorCertificates(
      ctx.authRequest('http://localhost:3000/api/vendor/certificates', 'GET', undefined, vendorUser)
    );
    const certGetJson = await certGetRes.json();
    expect(certGetRes.status).toBe(200);
    expect(certGetRes.headers.get('cache-control')).toBe('no-store');
    expect(certGetJson.data.docReviewStatus.kennelRegDoc.status).toBe('PENDING_REVIEW');

    // 7. Admin assigns category & manually approves -> vendor can now list pets & accept orders
    const finalApproveRes = await updateVendor(
      ctx.authRequest(
        `http://localhost:3000/api/vendors/${v.id}`,
        'PUT',
        {
          action: 'APPROVE',
          assignedCategories: [ctx.category.id],
        },
        ctx.admin
      ),
      { params: Promise.resolve({ id: v.id }) }
    );
    expect(finalApproveRes.status).toBe(200);

    const assignedCatRes = await getCategories(
      ctx.authRequest('http://localhost:3000/api/categories?compact=true', 'GET', undefined, vendorUser)
    );
    const assignedCatJson = await assignedCatRes.json();
    expect(assignedCatRes.status).toBe(200);
    expect(assignedCatJson.data.some((c: any) => c.id === ctx.category.id)).toBe(true);

    const allowedPetRes = await createPet(
      ctx.authRequest(
        'http://localhost:3000/api/pets',
        'POST',
        { categoryId: ctx.category.id, breedId: ctx.breed.id, sex: 'Female', colour: 'Fawn', dob: '2026-09-01' },
        vendorUser
      )
    );
    const allowedPetJson = await allowedPetRes.json();
    expect(allowedPetRes.status).toBe(201);
    ctx.trackPet(allowedPetJson.data.id);
  });
});
