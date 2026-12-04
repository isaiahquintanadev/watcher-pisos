import type { ListingStatus } from "@/generated/prisma/enums";
import type { Listing, ListingEventKind, Prisma } from "@/generated/prisma/client";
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
  cached?: boolean;
  preserveDescription?: boolean;
  suppressDetectedNotification?: boolean;
};

export type UpsertListingResult = {
  id: string;
  created: boolean;
  eventIds: string[];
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
  db: Prisma.TransactionClient = prisma,
  trustedCheck?: Date,
): Promise<UpsertListingResult> {
  const now = new Date();
  const [existing] = await db.$queryRaw<Pick<Listing, "id" | "price" | "area" | "status" | "description" | "unavailableSince">[]>`
    SELECT id, price, area, status, description, "unavailableSince"
    FROM "Listing" WHERE source = ${listing.source} AND "externalId" = ${listing.externalId}
    FOR UPDATE
  `;
  if (existing && listing.cached) {
    await db.listing.update({
      where: { id: existing.id }, data: { lastSeenAt: now, lastCheckedAt: now, missingChecks: 0 },
    });
    return { id: existing.id, created: false, eventIds: [] };
  }
  const zone = await db.zone.upsert({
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
  const pricePerSquare = calculatePricePerSquare(listing.price ?? existing?.price ?? undefined, listing.area ?? existing?.area ?? undefined);
  const features = inferListingFeatures(listing);
  const status = listing.status ?? "ACTIVE";
  const unavailableSince = status === "UNAVAILABLE" ? existing?.unavailableSince ?? trustedCheck ?? now : null;
  const availability = { status, unavailableSince, absenceCheckedAt: unavailableSince ? trustedCheck ?? null : null };

  const saved = await db.listing.upsert({
    where: {
      source_externalId: {
        source: listing.source,
        externalId: listing.externalId,
      },
    },
    update: {
      url: listing.url,
      title: listing.title,
      description: listing.preserveDescription && existing?.description ? undefined : listing.description?.slice(0, 20_000),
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
      ...availability,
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
      description: listing.description?.slice(0, 20_000),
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
      ...availability,
      isOpportunity: listing.skipScoring ? false : score >= 75,
      score,
      missingChecks: 0,
      firstSeenAt: now,
      lastSeenAt: now,
      lastCheckedAt: now,
    },
    select: { id: true },
  });

  const changes = listingChanges(existing ?? null, listing);
  if (changes.some(({ kind }) => kind === "AVAILABLE")) {
    await db.listingPersonal.updateMany({
      where: { listingId: saved.id, OR: [{ seenAt: { not: null } }, { dismissedAt: { not: null } }] },
      data: { seenAt: null, dismissedAt: null },
    });
  }
  const eventIds: string[] = [];
  for (const change of changes) {
    const event = await db.listingEvent.create({ data: { listingId: saved.id, ...change, occurredAt: now } });
    eventIds.push(event.id);
  }
  return {
    id: saved.id,
    created: !existing,
    eventIds,
  };
}

export function listingChanges(
  existing: { price: number | null; status: ListingStatus } | null,
  listing: Pick<NormalizedListing, "status" | "price">,
) {
  const changes: { kind: ListingEventKind; oldPrice?: number; newPrice?: number }[] = [];
  if (!existing) return [{ kind: "DETECTED" as const, newPrice: listing.price }];
  const price = listing.price;
  if (existing.price !== null && price !== undefined && price !== existing.price) {
    changes.push({ kind: price < existing.price ? "PRICE_DOWN" : "PRICE_UP", oldPrice: existing.price, newPrice: price });
  }
  const active = (listing.status ?? "ACTIVE") === "ACTIVE";
  if (active !== (existing.status === "ACTIVE")) {
    changes.push({ kind: active ? "AVAILABLE" : "UNAVAILABLE", newPrice: price ?? existing.price ?? undefined });
  }
  return changes;
}

export async function markMissingListingsUnavailable(
  source: string,
  seenExternalIds: string[],
  zoneSlugs: string[],
  db: Prisma.TransactionClient,
  checkedAt = new Date(),
) {
  if (seenExternalIds.length === 0 || zoneSlugs.length === 0) return [];
  const coverage: Prisma.ListingWhereInput = {
    source, externalId: { notIn: seenExternalIds }, zone: { slug: { in: zoneSlugs } },
  };
  await db.listing.updateMany({
    where: { ...coverage, status: "UNAVAILABLE" },
    data: { absenceCheckedAt: checkedAt, lastCheckedAt: checkedAt },
  });
  const where = { ...coverage, status: "ACTIVE" as const };
  await db.listing.updateMany({
    where,
    data: {
      missingChecks: { increment: 1 },
      lastCheckedAt: checkedAt,
    },
  });

  const removed = await db.listing.updateManyAndReturn({
    where: { ...where, missingChecks: { gte: 3 }, lastSeenAt: { lte: new Date(checkedAt.getTime() - 24 * 3_600_000) } },
    data: {
      status: "UNAVAILABLE",
      unavailableSince: checkedAt,
      absenceCheckedAt: checkedAt,
      lastCheckedAt: checkedAt,
    },
    select: { id: true, price: true },
  });
  return db.listingEvent.createManyAndReturn({
    data: removed.map((row) => ({ listingId: row.id, kind: "UNAVAILABLE", newPrice: row.price, occurredAt: checkedAt })),
    select: { id: true },
  });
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
