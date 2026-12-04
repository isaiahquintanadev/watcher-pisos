import "dotenv/config";
import { validEmail } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { ensureDefaultSearchConfig } from "@/lib/search-config";

async function bootstrap() {
  const email = process.env.WATCHER_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email || !validEmail.test(email)) throw new Error("Configura WATCHER_ADMIN_EMAIL con la identidad del administrador.");
  await ensureDefaultSearchConfig();
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(621701, 1)`;
    if (await db.operationStatus.findUnique({ where: { key: "legacy-migration" } })) return;
    const legacy = await db.searchSettings.findUniqueOrThrow({ where: { id: "default" } });
    const destination = legacy.notificationEmail?.trim().toLowerCase();
    const admin = await db.appUser.upsert({
      where: { email },
      update: { role: "ADMIN", isActive: true },
      create: {
        email,
        role: "ADMIN",
        propertyTypes: legacy.allowedTypes,
        excludedKeywords: legacy.excludedKeywords,
        maxPrice: legacy.maxPrice === 320000 ? null : legacy.maxPrice,
        minArea: legacy.minArea,
        minRooms: legacy.minRooms,
        emailEnabled: Boolean(destination),
        emailDestination: destination,
        emailTypes: legacy.notificationTypes,
      },
    });
    await db.$executeRaw`
      INSERT INTO "ListingPersonal" ("userId", "listingId", "seenAt", "savedAt", "dismissedAt", "notes")
      SELECT ${admin.id}, id, "seenAt", CASE WHEN "isFavorite" THEN "updatedAt" END, "dismissedAt", "userNotes"
      FROM "Listing"
      WHERE "isFavorite" OR "seenAt" IS NOT NULL OR "dismissedAt" IS NOT NULL OR "userNotes" IS NOT NULL
      ON CONFLICT DO NOTHING
    `;
    await db.operationStatus.create({ data: { key: "legacy-migration", value: { completed: true } } });
  });
}

bootstrap().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
