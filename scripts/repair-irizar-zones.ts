import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { findConfiguredZone, getActiveSearchConfig } from "@/lib/search-config";

async function main() {
  const config = await getActiveSearchConfig();
  const listings = await prisma.listing.findMany({
    where: { source: "irizar" },
    select: {
      id: true,
      externalId: true,
      title: true,
      description: true,
      status: true,
      zoneName: true,
    },
  });

  let correctedZones = 0;
  let removedOutOfZone = 0;
  let correctedOutOfZoneNames = 0;
  let unchanged = 0;

  for (const listing of listings) {
    const address = extractIrizarAddress(listing.description) ?? listing.title;
    const zone = findConfiguredZone(address, config);

    if (!zone) {
      const outOfZoneName = formatOutOfZoneName(address);
      const needsUpdate = listing.status !== "REMOVED" || listing.zoneName !== outOfZoneName;

      if (needsUpdate) {
        await prisma.listing.update({
          where: { id: listing.id },
          data: {
            status: "REMOVED",
            zoneId: null,
            zoneName: outOfZoneName,
            lastCheckedAt: new Date(),
          },
        });
        if (listing.status !== "REMOVED") {
          removedOutOfZone += 1;
        }
        if (listing.zoneName !== outOfZoneName) {
          correctedOutOfZoneNames += 1;
        }
      } else {
        unchanged += 1;
      }

      continue;
    }

    if (listing.zoneName !== zone.name) {
      await prisma.listing.update({
        where: { id: listing.id },
        data: {
          zoneId: zone.id,
          zoneName: zone.name,
          lastCheckedAt: new Date(),
        },
      });
      correctedZones += 1;
    } else {
      unchanged += 1;
    }
  }

  console.log(`Irizar revisados: ${listings.length}`);
  console.log(`Zonas corregidas: ${correctedZones}`);
  console.log(`Fuera de zona marcados como REMOVED: ${removedOutOfZone}`);
  console.log(`Nombres fuera de zona corregidos: ${correctedOutOfZoneNames}`);
  console.log(`Sin cambios: ${unchanged}`);
}

function extractIrizarAddress(description: string | null) {
  if (!description) {
    return undefined;
  }

  const parts = description
    .split(" - ")
    .map((part) => decodeHtmlEntities(part).trim())
    .filter(Boolean);

  return parts[1] ?? parts[0];
}

function formatOutOfZoneName(address: string) {
  const parts = address
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  return parts.slice(0, 2).join(", ") || "Fuera de zona";
}

function decodeHtmlEntities(value: string) {
  return value
    .replace(/&aacute;/gi, "a")
    .replace(/&eacute;/gi, "e")
    .replace(/&iacute;/gi, "i")
    .replace(/&oacute;/gi, "o")
    .replace(/&uacute;/gi, "u")
    .replace(/&ntilde;/gi, "n")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
