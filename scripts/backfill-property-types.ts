import "dotenv/config";
import { inferPropertyType } from "@/lib/search-config";
import { prisma } from "@/lib/prisma";

async function main() {
  const listings = await prisma.listing.findMany({
    where: { propertyType: null },
    select: { id: true, title: true },
  });

  let updated = 0;

  for (const listing of listings) {
    await prisma.listing.update({
      where: { id: listing.id },
      data: { propertyType: inferPropertyType(listing.title) },
    });
    updated += 1;
  }

  console.log(`Clasificados ${updated} anuncios.`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
