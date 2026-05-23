import type { ListingStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";

export type NormalizedListing = {
  source: string;
  externalId: string;
  url: string;
  title: string;
  description?: string;
  imageUrl?: string;
  propertyType?: string;
  zoneSlug: string;
  zoneName: string;
  price?: number;
  area?: number;
  rooms?: number;
  status?: ListingStatus;
  skipScoring?: boolean;
};

export type UpsertListingResult = {
  id: string;
  created: boolean;
};

export function calculatePricePerSquare(price?: number, area?: number) {
  if (!price || !area) {
    return undefined;
  }

  return Math.round(price / area);
}

export function calculateScore(listing: NormalizedListing) {
  let score = 0;

  if (listing.zoneSlug === "astrabudua") {
    score += 35;
  }

  if (listing.price && listing.price <= 190000) {
    score += 30;
  }

  if (listing.area && listing.area >= 65) {
    score += 15;
  }

  if (listing.rooms && listing.rooms >= 2) {
    score += 10;
  }

  const pricePerSquare = calculatePricePerSquare(listing.price, listing.area);
  if (pricePerSquare && pricePerSquare <= 2700) {
    score += 10;
  }

  return score;
}

export async function upsertListing(
  listing: NormalizedListing,
): Promise<UpsertListingResult> {
  const now = new Date();
  const existing = await prisma.listing.findUnique({
    where: {
      source_externalId: {
        source: listing.source,
        externalId: listing.externalId,
      },
    },
    select: { id: true },
  });
  const zone = await prisma.zone.upsert({
    where: { slug: listing.zoneSlug },
    update: {
      name: listing.zoneName,
      isActive: true,
    },
    create: {
      name: listing.zoneName,
      slug: listing.zoneSlug,
    },
  });
  const score = listing.skipScoring ? 0 : calculateScore(listing);
  const pricePerSquare = calculatePricePerSquare(listing.price, listing.area);

  const saved = await prisma.listing.upsert({
    where: {
      source_externalId: {
        source: listing.source,
        externalId: listing.externalId,
      },
    },
    update: {
      url: listing.url,
      title: listing.title,
      description: listing.description,
      imageUrl: listing.imageUrl,
      propertyType: listing.propertyType,
      zoneId: zone.id,
      zoneName: zone.name,
      price: listing.price,
      area: listing.area,
      rooms: listing.rooms,
      pricePerSquare,
      status: listing.status ?? "ACTIVE",
      isOpportunity: listing.skipScoring ? false : score >= 75,
      score,
      lastSeenAt: now,
      lastCheckedAt: now,
    },
    create: {
      source: listing.source,
      externalId: listing.externalId,
      url: listing.url,
      title: listing.title,
      description: listing.description,
      imageUrl: listing.imageUrl,
      propertyType: listing.propertyType,
      zoneId: zone.id,
      zoneName: zone.name,
      price: listing.price,
      area: listing.area,
      rooms: listing.rooms,
      pricePerSquare,
      status: listing.status ?? "ACTIVE",
      isOpportunity: listing.skipScoring ? false : score >= 75,
      score,
      firstSeenAt: now,
      lastSeenAt: now,
      lastCheckedAt: now,
    },
    select: { id: true },
  });

  return {
    id: saved.id,
    created: !existing,
  };
}
