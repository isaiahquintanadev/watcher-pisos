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
  hasElevator?: boolean;
  hasTerrace?: boolean;
  hasStorageRoom?: boolean;
  hasGarage?: boolean;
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
  let maxScore = 100;
  const text = normalizeText(`${listing.title} ${listing.description ?? ""}`);
  const propertyType = listing.propertyType ?? inferListingPropertyType(listing.title);
  const isResidential = ["apartamento", "atico", "casa", "chalet", "duplex", "piso"].includes(propertyType);

  if (!isResidential) {
    maxScore = Math.min(maxScore, 10);
  }

  if (listing.zoneSlug === "astrabudua") {
    score += 35;
  } else if (listing.zoneSlug === "leioa") {
    score += 22;
  } else if (listing.zoneSlug === "erandio") {
    score += 5;
  }

  if (hasAny(text, ["lamiako", "lamako"])) {
    score -= 25;
    maxScore = Math.min(maxScore, 45);
  }

  if (listing.price) {
    if (listing.price <= 260000) {
      score += 25;
    } else if (listing.price <= 280000) {
      score += 18;
    } else if (listing.price <= 300000) {
      score += 10;
    } else {
      score -= 35;
      maxScore = Math.min(maxScore, 30);
    }
  }

  if (listing.rooms) {
    if (listing.rooms >= 3) {
      score += 18;
    } else {
      score -= 45;
      maxScore = Math.min(maxScore, 25);
    }
  }

  if (listing.area && listing.area >= 75) {
    score += 5;
  }

  if (hasAny(text, ["sin ascensor", "no tiene ascensor", "no dispone de ascensor"])) {
    score -= 55;
    maxScore = Math.min(maxScore, 20);
  } else if (hasAny(text, ["ascensor", "elevador"])) {
    score += 18;
  }

  if (hasAny(text, ["interior"])) {
    score -= 55;
    maxScore = Math.min(maxScore, 20);
  }

  if (hasAny(text, ["exterior", "luminoso", "luminosa", "mucha luz", "soleado", "soleada"])) {
    score += 18;
  }

  if (hasAny(text, ["terraza", "balcon", "balcones"])) {
    score += 20;
  }

  if (hasAny(text, ["trastero", "camarote", "despensa"])) {
    score += 8;
  }

  if (
    hasAny(text, [
      "a reformar",
      "para reformar",
      "reforma integral",
      "necesita reforma",
      "necesita actualizar",
    ])
  ) {
    score -= 55;
    maxScore = Math.min(maxScore, 20);
  } else if (hasAny(text, ["reformado", "reformada", "buen estado", "entrar a vivir"])) {
    score += 10;
  }

  if (hasAny(text, ["orientacion sur", "orientacion este", "buena orientacion"])) {
    score += 8;
  }

  return Math.max(0, Math.min(maxScore, score));
}

function inferListingFeatures(listing: NormalizedListing) {
  const text = normalizeText(`${listing.title} ${listing.description ?? ""} ${listing.url}`);

  return {
    hasElevator:
      listing.hasElevator ??
      inferBooleanFeature(text, ["ascensor", "elevador"], ["sin ascensor", "no tiene ascensor", "no dispone de ascensor"]),
    hasTerrace:
      listing.hasTerrace ??
      inferBooleanFeature(text, ["terraza", "balcon", "balcones"], []),
    hasStorageRoom:
      listing.hasStorageRoom ??
      inferBooleanFeature(text, ["trastero", "camarote", "despensa"], []),
    hasGarage:
      listing.hasGarage ??
      inferBooleanFeature(text, ["garaje", "garaje incluido", "parcela de garaje"], ["sin garaje"]),
  };
}

function inferBooleanFeature(text: string, positiveKeywords: string[], negativeKeywords: string[]) {
  if (hasAny(text, negativeKeywords)) {
    return false;
  }

  if (hasAny(text, positiveKeywords)) {
    return true;
  }

  return undefined;
}

function hasAny(text: string, keywords: string[]) {
  return keywords.some((keyword) => text.includes(normalizeText(keyword)));
}

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function inferListingPropertyType(title: string) {
  const normalized = normalizeText(title);

  if (normalized.includes("garaje")) return "garaje";
  if (normalized.includes("lonja")) return "lonja";
  if (normalized.includes("local")) return "local";
  if (normalized.includes("oficina")) return "oficina";
  if (normalized.includes("pabellon")) return "pabellon";
  if (normalized.includes("chalet")) return "chalet";
  if (normalized.includes("casa")) return "casa";
  if (normalized.includes("atico")) return "atico";
  if (normalized.includes("duplex")) return "duplex";
  if (normalized.includes("apartamento")) return "apartamento";
  if (normalized.includes("piso") || normalized.includes("vivienda")) return "piso";

  return "otro";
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
  const features = inferListingFeatures(listing);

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
      hasElevator: features.hasElevator,
      hasTerrace: features.hasTerrace,
      hasStorageRoom: features.hasStorageRoom,
      hasGarage: features.hasGarage,
      status: listing.status ?? "ACTIVE",
      isOpportunity: listing.skipScoring ? false : score >= 75,
      score,
      missingChecks: 0,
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
      hasElevator: features.hasElevator,
      hasTerrace: features.hasTerrace,
      hasStorageRoom: features.hasStorageRoom,
      hasGarage: features.hasGarage,
      status: listing.status ?? "ACTIVE",
      isOpportunity: listing.skipScoring ? false : score >= 75,
      score,
      missingChecks: 0,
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

export async function markMissingListingsUnavailable(
  source: string,
  seenExternalIds: string[],
  missingThreshold = 3,
) {
  if (seenExternalIds.length === 0) {
    return 0;
  }

  await prisma.listing.updateMany({
    where: {
      source,
      status: "ACTIVE",
      externalId: { notIn: seenExternalIds },
    },
    data: {
      missingChecks: { increment: 1 },
      lastCheckedAt: new Date(),
    },
  });

  const result = await prisma.listing.updateMany({
    where: {
      source,
      status: "ACTIVE",
      missingChecks: { gte: missingThreshold },
    },
    data: {
      status: "UNAVAILABLE",
      lastCheckedAt: new Date(),
    },
  });

  return result.count;
}

export async function listingExists(source: string, externalId: string) {
  const listing = await prisma.listing.findUnique({
    where: {
      source_externalId: {
        source,
        externalId,
      },
    },
    select: { id: true },
  });

  return Boolean(listing);
}
