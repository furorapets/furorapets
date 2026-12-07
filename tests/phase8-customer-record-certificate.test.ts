import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder, linkPetToOrder } from '../src/lib/order-service';
import { generatePetCertificate } from '../src/lib/certificate-service';
import { POST as generateCertHandler } from '../src/app/api/certificates/generate/route';
import { GET as getRecordHandler } from '../src/app/api/records/[orderId]/route';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Phase 8: Customer Record & QR Certificate Generator', () => {
  const ctx = new TestSuiteContext('p8');
  let testPet: any;
  let testOrder: any;
  let certVerificationUrl = '';

  beforeAll(async () => {
    await ctx.init();

    testPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Female',
      colour: 'White & Tan',
    });

    testOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: ctx.customer1.name,
      customerContact: '+91 9876543216',
      deliveryAddress: 'Indiranagar, Bangalore',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Premium Package',
    });
    ctx.trackOrder(testOrder.id);

    await prisma.order.update({
      where: { id: testOrder.id },
      data: { vendorId: ctx.vendor1.id, vendorAccepted: true },
    });
    await linkPetToOrder(testOrder.id, testPet.id, ctx.admin.id);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('should reject certificate generation if medical clearance has not passed', async () => {
    const req = ctx.authRequest(
      'http://localhost:3000/api/certificates/generate',
      'POST',
      { orderId: testOrder.id },
      ctx.admin
    );
    const res = await generateCertHandler(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('Pet must have passed medical examination');
  });

  it('should generate digital certificate with HMAC-signed QR verificationUrl once medical clearance passes', async () => {
    await prisma.order.update({
      where: { id: testOrder.id },
      data: { status: 'READY_FOR_DELIVERY' },
    });

    const cert = await generatePetCertificate(testOrder.id, 'http://localhost:3000');
    expect(cert).toBeTruthy();
    expect(cert.certificateId).toMatch(/^FUR-CERT-\d{6}$/);
    expect(cert.qrCodeUrl).toContain('data:image/png;base64,');
    expect(cert.verificationUrl).toContain(`http://localhost:3000/records/${testOrder.orderId}?t=`);
    certVerificationUrl = cert.verificationUrl;
  });

  it('rejects unauthenticated access without signed QR token (401) and serves verified customer-safe record with ?t= token', async () => {
    await prisma.document.create({
      data: {
        orderId: testOrder.id,
        petId: testPet.id,
        type: 'CERTIFICATE',
        visibility: 'CUSTOMER_VISIBLE',
        fileName: 'customer-health-card.pdf',
        fileUrl: 'https://storage.furora.com/customer-health-card.pdf',
        uploadedById: ctx.admin.id,
      },
    });

    await prisma.document.create({
      data: {
        orderId: testOrder.id,
        petId: testPet.id,
        type: 'MEDICAL_REPORT',
        visibility: 'ADMIN_ONLY',
        fileName: 'internal-lab-pathology.pdf',
        fileUrl: 'https://storage.furora.com/internal-lab.pdf',
        uploadedById: ctx.admin.id,
      },
    });

    // Unauthenticated without token must be rejected
    const unauthReq = ctx.authRequest(`http://localhost:3000/api/records/${testOrder.orderId}`, 'GET');
    const unauthRes = await getRecordHandler(unauthReq, { params: { orderId: testOrder.orderId } });
    expect(unauthRes.status).toBe(401);

    // Valid signed token from certificate verificationUrl must succeed and omit ADMIN_ONLY docs + vendor secrets
    const token = new URL(certVerificationUrl).searchParams.get('t') || '';
    const tokenReq = ctx.authRequest(
      `http://localhost:3000/api/records/${testOrder.orderId}?t=${encodeURIComponent(token)}`,
      'GET'
    );
    const res = await getRecordHandler(tokenReq, { params: { orderId: testOrder.orderId } });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.orderId).toBe(testOrder.orderId);
    expect(body.data.certificate.certificateId).toMatch(/^FUR-CERT-\d{6}$/);

    const docFiles = body.data.verifiedDocuments.map((d: any) => d.fileName);
    expect(docFiles).toContain('customer-health-card.pdf');
    expect(docFiles).not.toContain('internal-lab-pathology.pdf');
  });
});
