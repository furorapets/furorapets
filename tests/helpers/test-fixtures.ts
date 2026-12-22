import prisma from '@/lib/prisma';
import { createSessionToken } from '@/lib/auth';
import { hashPassword } from '@/lib/password';
import { NextRequest } from 'next/server';

export interface SuiteActor {
  id: string;
  email: string;
  name: string;
  role: string;
}

export class TestSuiteContext {
  readonly prefix: string;
  admin!: SuiteActor;
  vendor1!: SuiteActor;
  vendor2!: SuiteActor;
  agent1!: SuiteActor;
  agent2!: SuiteActor;
  sales!: SuiteActor;
  customer1!: SuiteActor;
  customer2!: SuiteActor;

  category!: { id: string; name: string };
  breed!: { id: string; name: string; categoryId: string };
  inactiveBreed!: { id: string; name: string; categoryId: string } | null;

  private userIds: string[] = [];
  private petIds: string[] = [];
  private orderIds: string[] = [];
  private clinicIds: string[] = [];
  private breedIds: string[] = [];
  private categoryIds: string[] = [];

  constructor(prefix: string) {
    this.prefix = prefix.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
  }

  async init() {
    await prisma.$connect();

    const adminRow =
      (await prisma.user.findUnique({ where: { id: 'usr_admin' } })) ||
      (await prisma.user.findFirst({ where: { role: 'ADMIN' } }));
    if (!adminRow) {
      throw new Error('Seeded ADMIN account (usr_admin) is required in database');
    }
    this.admin = {
      id: adminRow.id,
      email: adminRow.email,
      name: adminRow.name,
      role: adminRow.role,
    };

    const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultPwHash = await hashPassword('FuroraTest@2026!');
    const futureExpiry = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000);

    const makeActor = async (
      key: string,
      role: string,
      name: string,
      extra: Record<string, any> = {}
    ): Promise<SuiteActor> => {
      const id = `tst_${this.prefix}_${key}_${stamp}`;
      const row = await prisma.user.create({
        data: {
          id,
          name,
          email: `${id}@test.local`,
          role,
          password: defaultPwHash,
          ...extra,
        },
      });
      this.userIds.push(row.id);
      return { id: row.id, email: row.email, name: row.name, role: row.role };
    };

    this.vendor1 = await makeActor('v1', 'VENDOR', `Test Breeder 1 (${this.prefix})`, {
      phone: `+9191${Math.floor(10000000 + Math.random() * 89999999)}`,
      address: 'Test Kennel Zone 1, Pune',
      onboardingStatus: 'APPROVED',
      kennelRegNumber: `KCI-TST1-${stamp}`,
      kennelRegExpiry: futureExpiry,
      kennelRegDoc: 'https://docs.furora.test/kci-v1.pdf',
      govIdDoc: 'https://docs.furora.test/gov-v1.pdf',
      tradeLicenseDoc: 'https://docs.furora.test/trade-v1.pdf',
      bankDetailsDoc: 'https://docs.furora.test/bank-v1.pdf',
      bankAccountName: 'Test Breeder 1',
      bankAccountNumber: '123456789012',
      bankIfsc: 'HDFC0001234',
      bankName: 'HDFC Bank',
    });

    this.vendor2 = await makeActor('v2', 'VENDOR', `Test Breeder 2 (${this.prefix})`, {
      phone: `+9192${Math.floor(10000000 + Math.random() * 89999999)}`,
      address: 'Test Kennel Zone 2, Bengaluru',
      onboardingStatus: 'APPROVED',
      kennelRegNumber: `KCI-TST2-${stamp}`,
      kennelRegExpiry: futureExpiry,
      kennelRegDoc: 'https://docs.furora.test/kci-v2.pdf',
      govIdDoc: 'https://docs.furora.test/gov-v2.pdf',
      tradeLicenseDoc: 'https://docs.furora.test/trade-v2.pdf',
      bankDetailsDoc: 'https://docs.furora.test/bank-v2.pdf',
    });

    this.agent1 = await makeActor('a1', 'DELIVERY_AGENT', `Test Agent 1 (${this.prefix})`, {
      phone: `+9193${Math.floor(10000000 + Math.random() * 89999999)}`,
      assignedHub: 'Test Hub 1',
    });

    this.agent2 = await makeActor('a2', 'DELIVERY_AGENT', `Test Agent 2 (${this.prefix})`, {
      phone: `+9194${Math.floor(10000000 + Math.random() * 89999999)}`,
      assignedHub: 'Test Hub 2',
    });

    this.sales = await makeActor('sales', 'SALES', `Test Sales (${this.prefix})`, {
      phone: `+9195${Math.floor(10000000 + Math.random() * 89999999)}`,
    });

    this.customer1 = await makeActor('c1', 'CUSTOMER', `Test Customer 1 (${this.prefix})`, {
      phone: `+9196${Math.floor(10000000 + Math.random() * 89999999)}`,
      address: 'Flat 101, Test Residency, Bengaluru',
    });

    this.customer2 = await makeActor('c2', 'CUSTOMER', `Test Customer 2 (${this.prefix})`, {
      phone: `+9197${Math.floor(10000000 + Math.random() * 89999999)}`,
      address: 'Flat 202, Test Residency, Mumbai',
    });

    let cat = await prisma.category.findFirst({ where: { name: 'Dogs', active: true } });
    if (!cat) {
      cat = await prisma.category.findFirst({ where: { active: true } });
    }
    if (!cat) {
      cat = await prisma.category.create({ data: { name: `Dogs_${stamp}`, active: true } });
      this.categoryIds.push(cat.id);
    }
    this.category = cat;

    // Assign active test category to test breeders so strict category assignment enforcement allows vendor-created test pets
    await prisma.user.updateMany({
      where: { id: { in: [this.vendor1.id, this.vendor2.id] } },
      data: { assignedCategories: JSON.stringify([cat.id]) },
    });

    let br = await prisma.breed.findFirst({ where: { categoryId: cat.id, active: true } });
    if (!br) {
      br = await prisma.breed.create({
        data: { name: `Golden Retriever_${stamp}`, categoryId: cat.id, active: true },
      });
      this.breedIds.push(br.id);
    }
    this.breed = br;

    this.inactiveBreed = await prisma.breed.findFirst({ where: { categoryId: cat.id, active: false } });
    if (!this.inactiveBreed) {
      const ib = await prisma.breed.create({
        data: { name: `InactiveBreed_${stamp}`, categoryId: cat.id, active: false },
      });
      this.breedIds.push(ib.id);
      this.inactiveBreed = ib;
    }

    return this;
  }

  trackUser(id?: string | null) {
    if (id && id !== this.admin?.id && !this.userIds.includes(id)) this.userIds.push(id);
  }
  trackPet(id?: string | null) {
    if (id && !this.petIds.includes(id)) this.petIds.push(id);
  }
  trackOrder(id?: string | null) {
    if (id && !this.orderIds.includes(id)) this.orderIds.push(id);
  }
  trackClinic(id?: string | null) {
    if (id && !this.clinicIds.includes(id)) this.clinicIds.push(id);
  }
  trackBreed(id?: string | null) {
    if (id && !this.breedIds.includes(id)) this.breedIds.push(id);
  }
  trackCategory(id?: string | null) {
    if (id && !this.categoryIds.includes(id)) this.categoryIds.push(id);
  }

  tokenFor(actor: SuiteActor) {
    return createSessionToken({ id: actor.id, role: actor.role });
  }

  authRequest(url: string, method: string, body?: any, actor?: SuiteActor | null) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (actor) {
      headers.cookie = `furora_session=${this.tokenFor(actor)}`;
    }
    return new NextRequest(new URL(url, 'http://localhost:3000'), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async createTestPet(overrides: Record<string, any> = {}) {
    const pet = await prisma.pet.create({
      data: {
        petId: `FUR-TST-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        categoryId: this.category.id,
        breedId: this.breed.id,
        dob: new Date(Date.now() - 75 * 24 * 60 * 60 * 1000),
        sex: 'Male',
        colour: 'Golden',
        photos: JSON.stringify(['https://images.unsplash.com/photo-1543466835-00a7907e9de1']),
        status: 'AVAILABLE',
        inventoryOwner: 'VENDOR',
        vendorId: this.vendor1.id,
        createdById: this.vendor1.id,
        ...overrides,
      },
    });
    this.trackPet(pet.id);
    return pet;
  }

  async cleanup() {
    // Allow brief settle for non-blocking post-response tasks (e.g. certificate/email dispatch)
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Also clean any orders referencing tracked users or tracked pets
    if (this.userIds.length > 0 || this.petIds.length > 0 || this.orderIds.length > 0) {
      const relatedOrders = await prisma.order.findMany({
        where: {
          OR: [
            ...(this.orderIds.length > 0 ? [{ id: { in: this.orderIds } }] : []),
            ...(this.petIds.length > 0 ? [{ petId: { in: this.petIds } }] : []),
            ...(this.userIds.length > 0
              ? [
                  { customerId: { in: this.userIds } },
                  { vendorId: { in: this.userIds } },
                  { agentId: { in: this.userIds } },
                ]
              : []),
          ],
        },
        select: { id: true },
      });
      for (const o of relatedOrders) {
        this.trackOrder(o.id);
      }
    }

    if (this.orderIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { orderId: { in: this.orderIds } } });
      await prisma.document.deleteMany({ where: { orderId: { in: this.orderIds } } });
      await prisma.certificate.deleteMany({ where: { orderId: { in: this.orderIds } } });
      await prisma.deliveryRecord.deleteMany({ where: { orderId: { in: this.orderIds } } });
      await prisma.medicalRecord.deleteMany({ where: { orderId: { in: this.orderIds } } });
      await prisma.inspectionRecord.deleteMany({ where: { orderId: { in: this.orderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: this.orderIds } } });
    }

    if (this.petIds.length > 0) {
      await prisma.document.deleteMany({ where: { petId: { in: this.petIds } } });
      await prisma.medicalRecord.deleteMany({ where: { petId: { in: this.petIds } } });
      await prisma.inspectionRecord.deleteMany({ where: { petId: { in: this.petIds } } });
      await prisma.pet.deleteMany({ where: { id: { in: this.petIds } } });
    }

    if (this.clinicIds.length > 0) {
      await prisma.clinic.deleteMany({ where: { id: { in: this.clinicIds } } });
    }

    if (this.breedIds.length > 0) {
      await prisma.breed.deleteMany({ where: { id: { in: this.breedIds } } });
    }

    if (this.categoryIds.length > 0) {
      await prisma.breed.deleteMany({ where: { categoryId: { in: this.categoryIds } } });
      await prisma.category.deleteMany({ where: { id: { in: this.categoryIds } } });
    }

    if (this.userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { userId: { in: this.userIds } } });
      await prisma.document.deleteMany({ where: { uploadedById: { in: this.userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: this.userIds } } });
    }

    await prisma.$disconnect();
  }
}
