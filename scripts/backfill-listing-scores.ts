import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { calculatePricePerSquare, calculateScore } from "@/lib/listings";

async function main() {
  const listings = await prisma.listing.findMany({
    select: {
      id: true,
      source: true,
      externalId: true,
      url: true,
      title: true,
      description: true,
      imageUrl: true,
      propertyType: true,
      zoneName: true,
      price: true,
      area: true,
      rooms: true,
      status: true,
      zone: {
        select: { slug: true },
      },
    },
  });
  let updatedCount = 0;

  for (const listing of listings) {
    const score = calculateScore({
      source: listing.source,
      externalId: listing.externalId,
      url: listing.url,
      title: listing.title,
      description: listing.description ?? undefined,
      imageUrl: listing.imageUrl ?? undefined,
      propertyType: listing.propertyType ?? undefined,
      zoneSlug: listing.zone?.slug ?? normalizeForSlug(listing.zoneName),
      zoneName: listing.zoneName,
      price: listing.price ?? undefined,
      area: listing.area ?? undefined,
      rooms: listing.rooms ?? undefined,
      status: listing.status,
    });

    await prisma.listing.update({
      where: { id: listing.id },
      data: {
        score,
        isOpportunity: score >= 75,
        pricePerSquare: calculatePricePerSquare(
          listing.price ?? undefined,
          listing.area ?? undefined,
        ),
      },
    });
    updatedCount += 1;
  }

  console.log(`Scores recalculados: ${updatedCount} anuncios.`);
}

function normalizeForSlug(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
