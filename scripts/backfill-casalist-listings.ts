import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { getActiveSearchConfig } from "@/lib/search-config";
import { parseCasalistListingDetail } from "@/worker/sources/local-real-estate/casalist";

async function main() {
  const config = await getActiveSearchConfig();
  const listings = await prisma.listing.findMany({
    where: { source: "casalist" },
    select: {
      id: true,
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
    },
  });
  let updatedCount = 0;

  for (const listing of listings) {
    const response = await fetch(listing.url, {
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "es-ES,es;q=0.9",
        "User-Agent": "watcher-pisos/0.1 (+https://isaiahhub.com)",
      },
    });

    if (!response.ok) {
      console.error(`Casalist respondio ${response.status} en ${listing.url}`);
      continue;
    }

    const parsed = parseCasalistListingDetail(
      await response.text(),
      {
        source: "casalist",
        externalId: listing.externalId,
        url: listing.url,
        title: listing.title,
        description: listing.description ?? undefined,
        imageUrl: listing.imageUrl ?? undefined,
        propertyType: listing.propertyType ?? undefined,
        zoneSlug: normalizeForSlug(listing.zoneName),
        zoneName: listing.zoneName,
        price: listing.price ?? undefined,
        area: listing.area ?? undefined,
        rooms: listing.rooms ?? undefined,
      },
      config,
    );

    await prisma.listing.update({
      where: { id: listing.id },
      data: {
        title: parsed.title,
        description: parsed.description,
        imageUrl: parsed.imageUrl,
        propertyType: parsed.propertyType,
        zoneName: parsed.zoneName,
        price: parsed.price,
        area: parsed.area,
        rooms: parsed.rooms,
      },
    });
    updatedCount += 1;
  }

  console.log(`Casalist actualizado: ${updatedCount} anuncios.`);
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
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
