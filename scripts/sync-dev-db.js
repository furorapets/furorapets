const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient(); // connects to dev.db via DATABASE_URL

async function syncDevDb() {
  const users = [
    {
      id: "usr_admin",
      username: "admin",
      email: "admin@furora.com",
      role: "ADMIN",
      name: "Furora Admin (HQ)",
      phone: "+91 9876543210",
      password: "scrypt$89e13d100062a4200632b55f84be5e3b$f4112e12efc4d2fe9485b0a3901458d34dfd02a5a2b0eebbb99245fc11b5eeb00ea65181e194abff4737dd3b09278ceb4130f14d8ff267e7d692aeebc4dff7c3",
      tempPassword: "admin123",
      onboardingStatus: "APPROVED"
    },
    {
      id: "usr_vendor_mwsyjc25",
      username: "vendor",
      email: "vendor@furora.in",
      role: "VENDOR",
      name: "Royal Paws Kennel (Partner)",
      phone: "+91 9876543210",
      password: "scrypt$76c2fe4f304885ebd03168e1c53fdf61$b6bd4fa14065bd68f7b9cdecb24822b2cef515a5e21819b711fe139ec1abf3d3565a7d48a294239dee707fbe728c6674700eb4f3e4b41cc881b87ab014d72e22",
      tempPassword: "vendor123",
      address: "Whitefield, Bangalore",
      kennelRegNumber: "KCI-KEN-2024-9982",
      kennelRegDoc: "https://r2.furora.com/compliance/verified-sample-document.pdf",
      govIdDoc: "https://r2.furora.com/compliance/verified-sample-document.pdf",
      tradeLicenseDoc: "https://r2.furora.com/compliance/verified-sample-document.pdf",
      vetAffiliationDoc: "https://r2.furora.com/compliance/verified-sample-document.pdf",
      otherDocs: "[]",
      bankDetailsDoc: "https://r2.furora.com/compliance/verified-sample-document.pdf",
      bankAccountName: "Royal Paws Kennel",
      bankAccountNumber: "918273645012",
      bankIfsc: "HDFC0001234",
      bankName: "HDFC Bank Ltd",
      onboardingStatus: "APPROVED",
      assignedCategories: JSON.stringify(["cat_dogs","cat_cats","cat_fish","cat_birds","cat_small_animals","cat_reptiles"])
    },
    {
      id: "usr_sales_mwt0m7gk",
      username: "sales",
      email: "sales@furora.in",
      role: "SALES",
      name: "Furora Sales Executive",
      phone: "+91 9876543211",
      password: "scrypt$4c44d71597816ce61e605d3ee21588c2$eb36181f96ba37b0dd3f9547cb6586022e379d0fdc686e5898dff00075b9ca435cfd804810842db740268ec387cbfa8a901869e9e160e1d1f05e0ae717a63750",
      tempPassword: "sales123",
      onboardingStatus: "APPROVED"
    },
    {
      id: "usr_agent_mwt0mq3v",
      username: "delivery",
      email: "delivery@furora.in",
      role: "DELIVERY_AGENT",
      name: "Furora Delivery Agent",
      phone: "+91 9876543212",
      password: "scrypt$b08a1d74659f81d1136459367f0f63b2$1075c74291845187e5b61fbeee71bc29f6d72cb8bf5fcb9d7990150da52b217036a110a12cf496fe8da52f44766bc90e96db4ae79d63cda18ca1fa2db1b75276",
      tempPassword: "delivery123",
      onboardingStatus: "APPROVED"
    }
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where: { id: u.id },
      create: u,
      update: u
    });
    console.log('Synced user to dev.db:', u.username);
  }
}

syncDevDb().catch(console.error).finally(() => prisma.$disconnect());
