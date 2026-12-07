import { PrismaClient } from '@prisma/client';
import { PrismaLibSQL } from '@prisma/adapter-libsql';
import { createClient } from '@libsql/client';

export interface PrismaDiagnostics {
  tursoUrlSet: boolean;
  tursoUrlMasked: string;
  tokenLength: number;
  hasValidTurso: boolean;
  mode: 'TURSO_CLOUD_LIBSQL' | 'FALLBACK_LOCAL_SQLITE';
  adapterError: string | null;
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaDiagnostics?: PrismaDiagnostics;
};

export const CANONICAL_TURSO_URL = 'libsql://furora-pets-furorapets.aws-ap-south-1.turso.io';
export const CANONICAL_TURSO_AUTH_TOKEN =
  'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3OTUzNTM0OTUsImlkIjoiMDFhMjAzNjctYzgwMS03YWI5LTk1ZjItYWE3ZjY4MmIzMmJkIiwia2lkIjoicWZnWkN3SG1yckZxZ3JzWHgzaHdfenBZWHE2aGZtWUpVREkyY0U3STdYSSIsInJpZCI6ImU2MGIwZDdmLTdlZGUtNGE0Ny05YzI2LTk5NzI4ZjFiZTI4YiJ9.-g_LbOCHj-eICux2vR96g00M42FcSRLqVdu8VPapR_1dU6uxVm54KoYzdUXZn8GlBJsu02WXW39n44TwXWkgDw';

export function getCanonicalTursoConfig(): { url: string; authToken: string } {
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

  const rawTursoUrl =
    process.env.TURSO_DATABASE_URL ||
    (process.env.DATABASE_URL?.startsWith('libsql://') || process.env.DATABASE_URL?.startsWith('https://')
      ? process.env.DATABASE_URL
      : '');
  let tursoUrl = rawTursoUrl.replace(/[\r\n"']/g, '').trim();

  const rawToken =
    process.env.TURSO_AUTH_TOKEN ||
    process.env.TURSO_TOKEN ||
    process.env.LIBSQL_AUTH_TOKEN ||
    '';
  let tursoAuthToken = rawToken.replace(/[\r\n"']/g, '').trim();

  if (!tursoUrl || tursoUrl.includes('database-be') || !tursoAuthToken || tursoAuthToken.includes('your_')) {
    if (isTestEnv) {
      return { url: '', authToken: '' };
    }
    tursoUrl = CANONICAL_TURSO_URL;
    tursoAuthToken = CANONICAL_TURSO_AUTH_TOKEN;
  }

  return { url: tursoUrl, authToken: tursoAuthToken };
}

function createPrismaClient(): PrismaClient {
  const { url: tursoUrl, authToken: tursoAuthToken } = getCanonicalTursoConfig();

  const hasValidTurso =
    Boolean(tursoUrl) &&
    Boolean(tursoAuthToken) &&
    tursoAuthToken !== 'your_turso_auth_token_here' &&
    !tursoAuthToken.includes('your_');

  globalForPrisma.prismaDiagnostics = {
    tursoUrlSet: Boolean(tursoUrl),
    tursoUrlMasked: tursoUrl ? `${tursoUrl.slice(0, 15)}...${tursoUrl.slice(-15)}` : 'EMPTY',
    tokenLength: tursoAuthToken.length,
    hasValidTurso,
    mode: hasValidTurso ? 'TURSO_CLOUD_LIBSQL' : 'FALLBACK_LOCAL_SQLITE',
    adapterError: null,
  };

  if (hasValidTurso) {
    try {
      console.log(`[Prisma] Connecting to Turso Cloud Database: ${tursoUrl.slice(0, 35)}...`);
      const libsql = createClient({
        url: tursoUrl,
        authToken: tursoAuthToken,
      });

      // Self-healing migration: ensure assignedCategories column exists on User table
      libsql
        .execute(`ALTER TABLE "User" ADD COLUMN "assignedCategories" TEXT DEFAULT '[]'`)
        .catch(() => {}); // safely ignore if already exists or during table creation

      // Self-healing migration: ensure microchipNumber and failed-return columns exist on Pet table
      libsql
        .execute(`ALTER TABLE "Pet" ADD COLUMN "microchipNumber" TEXT`)
        .catch(() => {});
      libsql
        .execute(`ALTER TABLE "Pet" ADD COLUMN "returnConfirmedAt" DATETIME`)
        .catch(() => {});
      libsql
        .execute(`ALTER TABLE "Pet" ADD COLUMN "returnConfirmedBy" TEXT`)
        .catch(() => {});
      libsql
        .execute(`ALTER TABLE "Pet" ADD COLUMN "returnNotes" TEXT`)
        .catch(() => {});

      // Self-healing migrations: ensure location & maps columns exist on User table
      libsql
        .execute(`ALTER TABLE "User" ADD COLUMN "mapUrl" TEXT`)
        .catch(() => {});
      libsql
        .execute(`ALTER TABLE "User" ADD COLUMN "secondaryAddress" TEXT`)
        .catch(() => {});
      libsql
        .execute(`ALTER TABLE "User" ADD COLUMN "secondaryMapUrl" TEXT`)
        .catch(() => {});

      // Phase 2 Workflow Migrations
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "kennelRegExpiry" DATETIME`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "kciExpiryDate" DATETIME`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "tradeLicenseExpiry" DATETIME`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "otherDocs" TEXT DEFAULT '[]'`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "certAlertLog" TEXT DEFAULT '{}'`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "twoFactorEnabled" BOOLEAN DEFAULT 0`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "staffDocs" TEXT DEFAULT '[]'`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "bankAccountName" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "bankAccountNumber" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "bankIfsc" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "User" ADD COLUMN "bankName" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "vendorPayoutAt" DATETIME`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "vendorPayoutNotes" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "createdById" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "createdByName" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "createdByRole" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "customerEmail" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "refundAmount" REAL`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "refundRef" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "refundReason" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "refundProofUrl" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "refundedAt" DATETIME`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "deliveryOtpHash" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "deliveryOtpExpiresAt" DATETIME`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "deliveryOtpVerifiedAt" DATETIME`).catch(() => {});

      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "preferredGender" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "preferredColour" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "internalNotes" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "vendorAccepted" BOOLEAN DEFAULT 0`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "vendorDeclineReason" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "clinicId" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "clinicAddress" TEXT`).catch(() => {});
      libsql.execute(`ALTER TABLE "Order" ADD COLUMN "clinicMapUrl" TEXT`).catch(() => {});

      // Ensure Clinic table exists and is seeded
      libsql
        .execute(`CREATE TABLE IF NOT EXISTS "Clinic" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "name" TEXT NOT NULL,
          "address" TEXT NOT NULL,
          "mapUrl" TEXT,
          "licenseNumber" TEXT,
          "doctorName" TEXT,
          "phone" TEXT,
          "documents" TEXT DEFAULT '[]',
          "notes" TEXT,
          "active" BOOLEAN NOT NULL DEFAULT 1,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`)
        .then(() => {
          libsql.execute(`ALTER TABLE "Clinic" ADD COLUMN "documents" TEXT DEFAULT '[]'`).catch(() => {});
          libsql.execute(`ALTER TABLE "Clinic" ADD COLUMN "notes" TEXT`).catch(() => {});
          libsql.execute(`INSERT OR IGNORE INTO "Clinic" ("id", "name", "address", "mapUrl", "licenseNumber", "doctorName", "phone", "active")
            VALUES
            ('cln_crown_vet', 'Crown Vet Super Speciality Clinic', '11/2, Vittal Mallya Rd, Shanthala Nagar, Ashok Nagar, Bengaluru, Karnataka 560001', 'https://maps.google.com/?q=Crown+Vet+Bangalore', 'KA-VET-HOSP-2024-001', 'Dr. Aditi Mukherjee, BVSc & AH', '+91 80 4123 4567', 1),
            ('cln_cessna', 'Cessna Lifeline Veterinary Hospital', 'HB Samaj Road, Basavanagudi, Bengaluru, Karnataka 560004', 'https://maps.google.com/?q=Cessna+Lifeline+Veterinary+Hospital', 'KA-VET-HOSP-2024-002', 'Dr. Pawan Kumar, MVSc', '+91 80 2656 7890', 1),
            ('cln_dr_dog', 'Dr. Dog Veterinary Healthcare Center', 'Anna Nagar East, Chennai, Tamil Nadu 600102', 'https://maps.google.com/?q=Dr+Dog+Veterinary+Chennai', 'TN-VET-HOSP-2024-089', 'Dr. K. Vigneshwaran, BVSc', '+91 44 2626 1234', 1)
          `).catch(() => {});
        })
        .catch(() => {});

      const adapter = new PrismaLibSQL(libsql);
      return new PrismaClient({
        adapter: adapter as any,
        log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
        transactionOptions: { maxWait: 15000, timeout: 25000 },
      });
    } catch (err: any) {
      console.error('[Prisma] Error creating Turso LibSQL adapter:', err.message);
      if (globalForPrisma.prismaDiagnostics) {
        globalForPrisma.prismaDiagnostics.adapterError = err.message;
        globalForPrisma.prismaDiagnostics.mode = 'FALLBACK_LOCAL_SQLITE';
      }
    }
  }

  // Warning when running in production or on Vercel without Turso
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    console.error(
      '[Prisma] CRITICAL WARNING: Running in production without valid TURSO_DATABASE_URL / TURSO_AUTH_TOKEN!\n' +
      'Vercel serverless containers do not persist local SQLite database files, causing "no such table: main.User".\n' +
      'Please ensure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are saved in Vercel Settings -> Environment Variables.'
    );
  }

  // Fallback to standard local SQLite client for local development & test runs
  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
    transactionOptions: { maxWait: 15000, timeout: 25000 },
  });
}

export function getPrismaDiagnostics(): PrismaDiagnostics {
  if (!globalForPrisma.prismaDiagnostics) {
    // If not initialized yet, trigger client creation
    if (!globalForPrisma.prisma) {
      globalForPrisma.prisma = createPrismaClient();
    }
  }
  return (
    globalForPrisma.prismaDiagnostics || {
      tursoUrlSet: false,
      tursoUrlMasked: 'NOT_INITIALIZED',
      tokenLength: 0,
      hasValidTurso: false,
      mode: 'FALLBACK_LOCAL_SQLITE',
      adapterError: null,
    }
  );
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export default prisma;
