import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/lib/prisma';
import { createOrder, linkPetToOrder } from '../src/lib/order-service';
import { generateQrAccessToken } from '../src/lib/qr-auth';
import { GET as getRecordHandler } from '../src/app/api/records/[orderId]/route';
import { GET as getVendorQrHandler } from '../src/app/api/vendor/qr-record/[id]/route';
import { POST as sendDeliveryOtpHandler } from '../src/app/api/delivery/send-otp/route';
import { checkRateLimit, resetRateLimit } from '../src/lib/rate-limiter';
import { TestSuiteContext } from './helpers/test-fixtures';

describe('Live QA Wave 1-3 Regression Guards', () => {
  const ctx = new TestSuiteContext('live_qa_reg');
  let clinicId: string | null = null;
  let testPet: any;
  let testOrder: any;

  beforeAll(async () => {
    await ctx.init();

    const clinic = await prisma.clinic.create({
      data: {
        name: 'Regression Vet Hospital',
        address: '88 Clinic Rd, Chennai',
        doctorName: 'Dr. Preset Default',
        active: true,
      },
    });
    clinicId = clinic.id;

    testPet = await ctx.createTestPet({
      vendorId: ctx.vendor1.id,
      createdById: ctx.vendor1.id,
      sex: 'Male',
      colour: 'Golden',
    });

    testOrder = await createOrder({
      customerId: ctx.customer1.id,
      customerName: 'QA Customer Privacy',
      customerContact: '9876500001',
      deliveryAddress: '42 Indiranagar, Bengaluru',
      categoryId: ctx.category.id,
      breedId: ctx.breed.id,
      productOrPackage: 'Companion Package',
    });
    ctx.trackOrder(testOrder.id);

    await prisma.order.update({
      where: { id: testOrder.id },
      data: {
        vendorId: ctx.vendor1.id,
        vendorAccepted: true,
        agentId: ctx.agent1.id,
        clinicId: clinic.id,
        vetClinicName: clinic.name,
        vetDoctorName: 'Dr. Actual Surgeon',
        medicalCertUrl: 'https://r2.example.com/med-cert.pdf',
      },
    });

    await linkPetToOrder(testOrder.id, testPet.id, ctx.admin.id);

    await prisma.order.update({
      where: { id: testOrder.id },
      data: { status: 'READY_FOR_DELIVERY' },
    });

    await prisma.medicalRecord.create({
      data: {
        orderId: testOrder.id,
        petId: testPet.id,
        result: 'APPROVED',
        proofDocs: JSON.stringify([
          'https://r2.example.com/med-cert.pdf',
          'https://r2.example.com/viral-screen.png',
        ]),
      },
    });
  });

  afterAll(async () => {
    resetRateLimit(`delivery_otp_verify:${testOrder?.id}`);
    await prisma.medicalRecord.deleteMany({ where: { orderId: testOrder?.id } }).catch(() => {});
    await ctx.cleanup();
    if (clinicId) {
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => {});
    }
  });

  it('masks two-segment street addresses on public signed-out ?t= QR record scans', async () => {
    const token = generateQrAccessToken(testOrder.orderId, 'RECORD');
    const req = ctx.authRequest(
      `http://localhost:3000/api/records/${testOrder.orderId}?t=${encodeURIComponent(token)}`,
      'GET'
    );
    const res = await getRecordHandler(req, { params: { orderId: testOrder.orderId } });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.customerContact).toBe('XXXXXX0001');
    expect(body.data.deliveryAddress).toBe('Verified City / Region • Bengaluru');
    expect(JSON.stringify(body.data)).not.toContain('42 Indiranagar');
  });

  it('prefers actual Stage 3 vetDoctorName over preset clinic doctor and deduplicates proofDocs in vendor QR record', async () => {
    const req = ctx.authRequest(
      `http://localhost:3000/api/vendor/qr-record/${testOrder.orderId}`,
      'GET',
      undefined,
      ctx.vendor1
    );
    const res = await getVendorQrHandler(req, { params: { id: testOrder.orderId } });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.customerInfo).toBeNull();
    expect(body.data.deliveryRecord).toBeNull();
    expect(body.data.clinicInfo.doctorName).toBe('Dr. Actual Surgeon');
    expect(body.data.medicalCheck.proofDocs).toEqual([
      'https://r2.example.com/med-cert.pdf',
      'https://r2.example.com/viral-screen.png',
    ]);
  });

  it('resets delivery_otp_verify rate limit bucket when delivery/send-otp dispatches a fresh OTP', async () => {
    for (let i = 0; i < 6; i++) {
      checkRateLimit(`delivery_otp_verify:${testOrder.id}`, 5, 10 * 60 * 1000);
    }
    expect(checkRateLimit(`delivery_otp_verify:${testOrder.id}`, 5, 10 * 60 * 1000).allowed).toBe(false);

    const req = ctx.authRequest(
      'http://localhost:3000/api/delivery/send-otp',
      'POST',
      { orderId: testOrder.id },
      ctx.agent1
    );
    const res = await sendDeliveryOtpHandler(req);
    expect(res.status).toBe(200);

    expect(checkRateLimit(`delivery_otp_verify:${testOrder.id}`, 5, 10 * 60 * 1000).allowed).toBe(true);
  });
});
