import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { sendNewListingsEmail } from "@/lib/notifications";
import { inferPropertyType } from "@/lib/search-config";

async function main() {
  const explicitEmail = process.argv[2]?.trim();
  const settings = await prisma.searchSettings.findUnique({
    where: { id: "default" },
    select: { notificationEmail: true, notificationTypes: true },
  });
  const destination = explicitEmail || settings?.notificationEmail?.trim();
  const notificationTypes = settings?.notificationTypes ?? [];

  if (!destination) {
    throw new Error(
      "No hay email destino. Configuralo en /configuracion o pasalo como argumento.",
    );
  }

  if (notificationTypes.length === 0) {
    throw new Error("No hay tipos configurados para notificar.");
  }

  const listings = await prisma.listing.findMany({
    where: {
      source: "casalist",
      status: "ACTIVE",
    },
    orderBy: { firstSeenAt: "desc" },
    select: {
      id: true,
      title: true,
      url: true,
      source: true,
      zoneName: true,
      price: true,
      area: true,
      rooms: true,
      propertyType: true,
    },
  });
  const matchingListings = listings.filter((listing) =>
    notificationTypes.includes(listing.propertyType ?? inferPropertyType(listing.title)),
  );

  if (matchingListings.length === 0) {
    throw new Error(
      `No hay anuncios activos de Casalist que coincidan con los tipos configurados: ${notificationTypes.join(", ")}.`,
    );
  }

  await sendNewListingsEmail(destination, matchingListings);
  console.log(
    `Email de simulacion Casalist enviado a ${destination}: ${matchingListings.length} anuncios.`,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
