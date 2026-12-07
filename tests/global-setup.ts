import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

export async function setup() {
  const prismaDir = path.resolve(process.cwd(), 'prisma');
  const sourceDb = path.join(prismaDir, 'dev.db');
  const testDb = path.join(prismaDir, 'test.db');

  if (!fs.existsSync(sourceDb)) {
    throw new Error(`Expected source SQLite database at ${sourceDb}`);
  }

  fs.copyFileSync(sourceDb, testDb);

  const testDbUrl = `file:${testDb.replace(/\\/g, '/')}`;
  const client = new PrismaClient({
    datasources: { db: { url: testDbUrl } },
  });

  try {
    await client.$connect();

    // Ensure standard categories exist in test.db without deleting existing records
    const standardCategories = [
      { id: 'cat_dogs', name: 'Dogs' },
      { id: 'cat_cats', name: 'Cats' },
      { id: 'cat_fish', name: 'Fish' },
      { id: 'cat_birds', name: 'Birds' },
      { id: 'cat_small_animals', name: 'Small Animals' },
      { id: 'cat_reptiles', name: 'Reptiles' },
    ];

    const categoryMap = new Map<string, string>();
    for (const cat of standardCategories) {
      const existing = await client.category.findUnique({ where: { name: cat.name } });
      if (existing) {
        categoryMap.set(cat.id, existing.id);
      } else {
        const created = await client.category.create({
          data: { id: cat.id, name: cat.name, active: true },
        });
        categoryMap.set(cat.id, created.id);
      }
    }

    const dogsCatId = categoryMap.get('cat_dogs')!;
    const ensureBreed = async (id: string, categoryId: string, name: string, active: boolean) => {
      const existing = await client.breed.findFirst({ where: { categoryId, name } });
      if (!existing) {
        await client.breed.create({ data: { id, categoryId, name, active } });
      }
    };

    await ensureBreed('brd_golden', dogsCatId, 'Golden Retriever', true);
    await ensureBreed('brd_labrador', dogsCatId, 'Labrador Retriever', true);
    await ensureBreed('brd_bulldog_inactive', dogsCatId, 'English Bulldog (Seasonal)', false);
  } finally {
    await client.$disconnect();
  }
}

export async function teardown() {
  const prismaDir = path.resolve(process.cwd(), 'prisma');
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const target = path.join(prismaDir, `test.db${suffix}`);
    if (fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch {
        // ignore if locked momentarily
      }
    }
  }
}
