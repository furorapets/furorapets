import { createClient } from '@libsql/client';
import { hashPassword } from './password';

export const SCHEMA_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "username" TEXT,
    "password" TEXT,
    "tempPassword" TEXT,
    "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT 0,
    "staffDocs" TEXT DEFAULT '[]',
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "assignedHub" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "kennelRegNumber" TEXT,
    "kennelRegDoc" TEXT,
    "govIdDoc" TEXT,
    "tradeLicenseDoc" TEXT,
    "vetAffiliationDoc" TEXT,
    "kennelRegExpiry" DATETIME,
    "kciExpiryDate" DATETIME,
    "tradeLicenseExpiry" DATETIME,
    "otherDocs" TEXT DEFAULT '[]',
    "certAlertLog" TEXT DEFAULT '{}',
    "bankDetailsDoc" TEXT,
    "bankAccountName" TEXT,
    "bankAccountNumber" TEXT,
    "bankIfsc" TEXT,
    "bankName" TEXT,
    "onboardingStatus" TEXT DEFAULT 'APPROVED',
    "onboardingNotes" TEXT,
    "assignedCategories" TEXT DEFAULT '[]',
    "mapUrl" TEXT,
    "secondaryAddress" TEXT,
    "secondaryMapUrl" TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS "Category" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true
  )`,
  `CREATE TABLE IF NOT EXISTS "Breed" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "Breed_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "Pet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "petId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "breedId" TEXT NOT NULL,
    "dob" DATETIME NOT NULL,
    "sex" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "microchipNumber" TEXT,
    "otherDetails" TEXT,
    "photos" TEXT NOT NULL DEFAULT '[]',
    "videos" TEXT NOT NULL DEFAULT '[]',
    "fatherName" TEXT,
    "fatherPhoto" TEXT,
    "fatherVideo" TEXT,
    "fatherDocs" TEXT DEFAULT '[]',
    "motherName" TEXT,
    "motherPhoto" TEXT,
    "motherVideo" TEXT,
    "motherDocs" TEXT DEFAULT '[]',
    "kciRegistered" BOOLEAN NOT NULL DEFAULT false,
    "kciDocuments" TEXT DEFAULT '[]',
    "inventoryOwner" TEXT NOT NULL DEFAULT 'FURORA',
    "vendorId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "returnConfirmedAt" DATETIME,
    "returnConfirmedBy" TEXT,
    "returnNotes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Pet_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Pet_breedId_fkey" FOREIGN KEY ("breedId") REFERENCES "Breed" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Pet_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Pet_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "Order" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerContact" TEXT NOT NULL,
    "deliveryAddress" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "breedId" TEXT NOT NULL,
    "productOrPackage" TEXT NOT NULL,
    "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "orderSource" TEXT DEFAULT 'WEBSITE',
    "adCampaign" TEXT,
    "totalAmount" REAL,
    "advancePaid" REAL,
    "paymentMode" TEXT DEFAULT 'FULL_PREPAID',
    "petId" TEXT,
    "vendorId" TEXT,
    "agentId" TEXT,
    "petPhotoAtPickup" TEXT,
    "vetClinicName" TEXT,
    "vetDoctorName" TEXT,
    "medicalCertUrl" TEXT,
    "deliveryDriverLat" REAL,
    "deliveryDriverLng" REAL,
    "estimatedDeliveryTime" TEXT,
    "procurementCost" REAL,
    "vendorPayoutStatus" TEXT DEFAULT 'UNASSIGNED',
    "vendorPayoutRef" TEXT,
    "vendorPayoutAt" DATETIME,
    "vendorPayoutNotes" TEXT,
    "preferredGender" TEXT,
    "preferredColour" TEXT,
    "internalNotes" TEXT,
    "vendorAccepted" BOOLEAN DEFAULT 0,
    "vendorDeclineReason" TEXT,
    "clinicId" TEXT,
    "clinicAddress" TEXT,
    "clinicMapUrl" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdByRole" TEXT,
    "customerEmail" TEXT,
    "refundAmount" REAL,
    "refundRef" TEXT,
    "refundReason" TEXT,
    "refundProofUrl" TEXT,
    "refundedAt" DATETIME,
    "deliveryOtpHash" TEXT,
    "deliveryOtpExpiresAt" DATETIME,
    "deliveryOtpVerifiedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'ORDER_RECEIVED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Order_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Order_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Order_breedId_fkey" FOREIGN KEY ("breedId") REFERENCES "Breed" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Order_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Order_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Order_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "Document" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "petId" TEXT,
    "orderId" TEXT,
    "type" TEXT NOT NULL,
    "visibility" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Document_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Document_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Document_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "InspectionRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "petId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "photos" TEXT NOT NULL DEFAULT '[]',
    "video" TEXT,
    "notes" TEXT NOT NULL,
    "physicalCondition" TEXT NOT NULL,
    "checklist" TEXT DEFAULT '[]',
    "microchipVerified" BOOLEAN NOT NULL DEFAULT 0,
    "result" TEXT NOT NULL,
    "failureReason" TEXT,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InspectionRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InspectionRecord_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InspectionRecord_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "MedicalRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "petId" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "reason" TEXT,
    "proofDocs" TEXT DEFAULT '[]',
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicalRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicalRecord_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "DeliveryRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "petId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "photo" TEXT NOT NULL,
    "video" TEXT,
    "photoWithCustomer" TEXT,
    "customerIdCaptured" TEXT NOT NULL,
    "signedDeliveryReport" TEXT NOT NULL,
    "customerAcknowledgement" TEXT NOT NULL,
    "dateTime" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'DELIVERY COMPLETED',
    CONSTRAINT "DeliveryRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeliveryRecord_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DeliveryRecord_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "Certificate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "petId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "certificateId" TEXT NOT NULL,
    "furoraDetails" TEXT NOT NULL DEFAULT '{}',
    "qrCodeUrl" TEXT NOT NULL,
    "verificationUrl" TEXT NOT NULL,
    "issuedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Certificate_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Certificate_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "fromState" TEXT,
    "toState" TEXT,
    "metadata" TEXT,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "SequenceCounter" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "currentValue" INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS "Clinic" (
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
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Category_name_key" ON "Category"("name")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Breed_categoryId_name_key" ON "Breed"("categoryId", "name")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Pet_petId_key" ON "Pet"("petId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Order_orderId_key" ON "Order"("orderId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Order_petId_key" ON "Order"("petId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryRecord_orderId_key" ON "DeliveryRecord"("orderId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryRecord_petId_key" ON "DeliveryRecord"("petId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Certificate_petId_key" ON "Certificate"("petId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Certificate_orderId_key" ON "Certificate"("orderId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Certificate_certificateId_key" ON "Certificate"("certificateId")`,
  `CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role")`,
  `CREATE INDEX IF NOT EXISTS "User_onboardingStatus_idx" ON "User"("onboardingStatus")`,
  `CREATE INDEX IF NOT EXISTS "Pet_status_idx" ON "Pet"("status")`,
  `CREATE INDEX IF NOT EXISTS "Pet_vendorId_idx" ON "Pet"("vendorId")`,
  `CREATE INDEX IF NOT EXISTS "Pet_categoryId_breedId_idx" ON "Pet"("categoryId", "breedId")`,
  `CREATE INDEX IF NOT EXISTS "Order_status_idx" ON "Order"("status")`,
  `CREATE INDEX IF NOT EXISTS "Order_vendorId_idx" ON "Order"("vendorId")`,
  `CREATE INDEX IF NOT EXISTS "Order_agentId_idx" ON "Order"("agentId")`,
  `CREATE INDEX IF NOT EXISTS "Order_customerId_idx" ON "Order"("customerId")`,
  `CREATE INDEX IF NOT EXISTS "Order_clinicId_idx" ON "Order"("clinicId")`,
  `CREATE INDEX IF NOT EXISTS "Order_createdAt_idx" ON "Order"("createdAt")`,
  `CREATE INDEX IF NOT EXISTS "Document_orderId_idx" ON "Document"("orderId")`,
  `CREATE INDEX IF NOT EXISTS "Document_petId_idx" ON "Document"("petId")`,
  `CREATE INDEX IF NOT EXISTS "InspectionRecord_orderId_idx" ON "InspectionRecord"("orderId")`,
  `CREATE INDEX IF NOT EXISTS "InspectionRecord_petId_idx" ON "InspectionRecord"("petId")`,
  `CREATE INDEX IF NOT EXISTS "MedicalRecord_orderId_idx" ON "MedicalRecord"("orderId")`,
  `CREATE INDEX IF NOT EXISTS "MedicalRecord_petId_idx" ON "MedicalRecord"("petId")`,
  `CREATE INDEX IF NOT EXISTS "AuditLog_orderId_idx" ON "AuditLog"("orderId")`,
  `CREATE INDEX IF NOT EXISTS "AuditLog_userId_idx" ON "AuditLog"("userId")`,
];

export async function ensureDatabaseSchema(libsqlClient: ReturnType<typeof createClient>) {
  for (const ddl of SCHEMA_DDL) {
    try {
      await libsqlClient.execute(ddl);
    } catch (err: any) {
      console.error(`[db-init] Error executing DDL: ${ddl.slice(0, 40)}:`, err.message);
    }
  }

  // Ensure assignedCategories column exists on User table for older databases
  try {
    await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "assignedCategories" TEXT DEFAULT '[]'`);
  } catch (err: any) {
    // Column already exists or table freshly created
  }

  // Ensure microchipNumber column exists on Pet table for older databases
  try {
    await libsqlClient.execute(`ALTER TABLE "Pet" ADD COLUMN "microchipNumber" TEXT`);
  } catch (err: any) {
    // Column already exists or table freshly created
  }

  // Phase 2 Workflow Enhancements Self-Healing Migrations
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "kennelRegExpiry" DATETIME`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "kciExpiryDate" DATETIME`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "tradeLicenseExpiry" DATETIME`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "otherDocs" TEXT DEFAULT '[]'`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "certAlertLog" TEXT DEFAULT '{}'`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "preferredGender" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "preferredColour" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "internalNotes" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "vendorAccepted" BOOLEAN DEFAULT 0`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "vendorDeclineReason" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "clinicId" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "clinicAddress" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "clinicMapUrl" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "vendorPayoutAt" DATETIME`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "vendorPayoutNotes" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Clinic" ADD COLUMN "documents" TEXT DEFAULT '[]'`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Clinic" ADD COLUMN "notes" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "twoFactorEnabled" BOOLEAN DEFAULT 0`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "staffDocs" TEXT DEFAULT '[]'`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "bankAccountName" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "bankAccountNumber" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "bankIfsc" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "bankName" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "mapUrl" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "secondaryAddress" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "User" ADD COLUMN "secondaryMapUrl" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "createdById" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "createdByName" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "createdByRole" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "customerEmail" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "refundAmount" REAL`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "refundRef" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "refundReason" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "refundProofUrl" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "refundedAt" DATETIME`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "deliveryOtpHash" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "deliveryOtpExpiresAt" DATETIME`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Order" ADD COLUMN "deliveryOtpVerifiedAt" DATETIME`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Pet" ADD COLUMN "returnConfirmedAt" DATETIME`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Pet" ADD COLUMN "returnConfirmedBy" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "Pet" ADD COLUMN "returnNotes" TEXT`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "InspectionRecord" ADD COLUMN "checklist" TEXT DEFAULT '[]'`); } catch {}
  try { await libsqlClient.execute(`ALTER TABLE "InspectionRecord" ADD COLUMN "microchipVerified" BOOLEAN DEFAULT 0`); } catch {}

  // Seed default clinics if not present
  try {
    await libsqlClient.execute(`INSERT OR IGNORE INTO "Clinic" ("id", "name", "address", "mapUrl", "licenseNumber", "doctorName", "phone", "active")
      VALUES
      ('cln_crown_vet', 'Crown Vet Super Speciality Clinic', '11/2, Vittal Mallya Rd, Shanthala Nagar, Ashok Nagar, Bengaluru, Karnataka 560001', 'https://maps.google.com/?q=Crown+Vet+Bangalore', 'KA-VET-HOSP-2024-001', 'Dr. Aditi Mukherjee, BVSc & AH', '+91 80 4123 4567', 1),
      ('cln_cessna', 'Cessna Lifeline Veterinary Hospital', 'HB Samaj Road, Basavanagudi, Bengaluru, Karnataka 560004', 'https://maps.google.com/?q=Cessna+Lifeline+Veterinary+Hospital', 'KA-VET-HOSP-2024-002', 'Dr. Pawan Kumar, MVSc', '+91 80 2656 7890', 1),
      ('cln_dr_dog', 'Dr. Dog Veterinary Healthcare Center', 'Anna Nagar East, Chennai, Tamil Nadu 600102', 'https://maps.google.com/?q=Dr+Dog+Veterinary+Chennai', 'TN-VET-HOSP-2024-089', 'Dr. K. Vigneshwaran, BVSc', '+91 44 2626 1234', 1)`);
  } catch {}

  // Seed default admin and categories if not present
  try {
    const now = new Date().toISOString();
    const adminPasswordHash = await hashPassword(process.env.SEED_ADMIN_PASSWORD || 'Furora@2026');
    // 1. Single Master Admin account
    await libsqlClient.execute({
      sql: `INSERT OR IGNORE INTO "User" ("id", "email", "username", "password", "tempPassword", "name", "role", "phone", "address", "createdAt", "updatedAt", "onboardingStatus")
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        'usr_admin',
        'breeder@furora.in',
        'admin',
        adminPasswordHash,
        null,
        'Furora Admin (HQ)',
        'ADMIN',
        '+91 9876543210',
        'Furora HQ, Chennai',
        now,
        now,
        'APPROVED',
      ],
    });

    // 2b. Standard Vendor Partner (vendor / vendor123)
    await libsqlClient.execute({
      sql: `INSERT OR IGNORE INTO "User" ("id", "email", "username", "password", "tempPassword", "name", "role", "phone", "address", "createdAt", "updatedAt", "onboardingStatus", "kennelRegNumber", "assignedCategories")
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        'usr_vendor_standard',
        'vendor@furora.in',
        'vendor',
        'vendor123',
        'vendor123',
        'Furora Royal Kennels',
        'VENDOR',
        '+91 9876500001',
        'Furora Breeder Partner, Indiranagar, Bengaluru, Karnataka',
        now,
        now,
        'APPROVED',
        'AWBI/2026/BLR-0042',
        JSON.stringify(['cat_dogs', 'cat_cats']),
      ],
    });

    // 2c. Standard Sales Executive (sales / sales123)
    await libsqlClient.execute({
      sql: `INSERT OR IGNORE INTO "User" ("id", "email", "username", "password", "tempPassword", "name", "role", "phone", "createdAt", "updatedAt", "onboardingStatus")
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        'usr_sales_standard',
        'sales@furora.in',
        'sales',
        'sales123',
        'sales123',
        'Furora Sales Executive',
        'SALES',
        '+91 9876500002',
        now,
        now,
        'APPROVED',
      ],
    });

    // 2d. Standard Delivery Agent (delivery / delivery123)
    await libsqlClient.execute({
      sql: `INSERT OR IGNORE INTO "User" ("id", "email", "username", "password", "tempPassword", "name", "role", "phone", "createdAt", "updatedAt", "onboardingStatus")
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        'usr_delivery_standard',
        'delivery@furora.in',
        'delivery',
        'delivery123',
        'delivery123',
        'Furora Express Logistics',
        'DELIVERY_AGENT',
        '+91 9876500003',
        now,
        now,
        'APPROVED',
      ],
    });

    // 3. 6 Core Categories
    const categories = [
      { id: 'cat_dogs', name: 'Dogs' },
      { id: 'cat_cats', name: 'Cats' },
      { id: 'cat_fish', name: 'Fish' },
      { id: 'cat_birds', name: 'Birds' },
      { id: 'cat_small_animals', name: 'Small Animals' },
      { id: 'cat_reptiles', name: 'Reptiles' },
    ];
    for (const cat of categories) {
      await libsqlClient.execute({
        sql: `INSERT OR IGNORE INTO "Category" ("id", "name", "active") VALUES (?, ?, true)`,
        args: [cat.id, cat.name],
      });
    }

    // 4. 16 Breeds
    const breeds = [
      { id: 'brd_golden', categoryId: 'cat_dogs', name: 'Golden Retriever', active: 1 },
      { id: 'brd_labrador', categoryId: 'cat_dogs', name: 'Labrador Retriever', active: 1 },
      { id: 'brd_beagle', categoryId: 'cat_dogs', name: 'Beagle', active: 1 },
      { id: 'brd_gsd', categoryId: 'cat_dogs', name: 'German Shepherd', active: 1 },
      { id: 'brd_bulldog_inactive', categoryId: 'cat_dogs', name: 'English Bulldog (Seasonal)', active: 0 },
      { id: 'brd_persian', categoryId: 'cat_cats', name: 'Persian Cat', active: 1 },
      { id: 'brd_siamese', categoryId: 'cat_cats', name: 'Siamese Cat', active: 1 },
      { id: 'brd_bengal', categoryId: 'cat_cats', name: 'Bengal Cat', active: 1 },
      { id: 'brd_betta', categoryId: 'cat_fish', name: 'Betta Fish', active: 1 },
      { id: 'brd_goldfish', categoryId: 'cat_fish', name: 'Oranda Goldfish', active: 1 },
      { id: 'brd_cockatiel', categoryId: 'cat_birds', name: 'Cockatiel', active: 1 },
      { id: 'brd_budgerigar', categoryId: 'cat_birds', name: 'Budgerigar', active: 1 },
      { id: 'brd_hamster', categoryId: 'cat_small_animals', name: 'Syrian Hamster', active: 1 },
      { id: 'brd_rabbit', categoryId: 'cat_small_animals', name: 'Holland Lop Rabbit', active: 1 },
      { id: 'brd_gecko', categoryId: 'cat_reptiles', name: 'Leopard Gecko', active: 1 },
      { id: 'brd_dragon', categoryId: 'cat_reptiles', name: 'Bearded Dragon', active: 1 },
    ];
    for (const b of breeds) {
      await libsqlClient.execute({
        sql: `INSERT OR IGNORE INTO "Breed" ("id", "categoryId", "name", "active") VALUES (?, ?, ?, ?)`,
        args: [b.id, b.categoryId, b.name, b.active],
      });
    }

    console.log('[db-init] Schema verification and core seed completed successfully.');
    return { success: true };
  } catch (seedErr: any) {
    console.error('[db-init] Seed error:', seedErr.message);
    return { success: false, error: seedErr.message };
  }
}
