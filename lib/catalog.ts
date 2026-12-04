import type { AppUser, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { madridMidnight } from "@/lib/format";
import { preferenceConditions } from "@/lib/preferences";

export type FeedView = "new" | "saved" | "history" | "unavailable";
export type SearchQuery = Record<string, string | string[] | undefined>;
export const pageSize = 18;

export function param(query: SearchQuery, key: string) {
  const value = query[key];
  return typeof value === "string" ? value : "";
}

export function newsConditions(user: AppUser): Prisma.ListingWhereInput[] {
  return [
    ...preferenceConditions(user),
    { status: "ACTIVE" },
    { personal: { none: { userId: user.id, OR: [{ seenAt: { not: null } }, { dismissedAt: { not: null } }] } } },
  ];
}

export function feedWhere(user: AppUser, view: FeedView, query: SearchQuery) {
  const personal = { userId: user.id };
  const and: Prisma.ListingWhereInput[] = view === "new" ? newsConditions(user) :
    view === "saved" ? [{ status: "ACTIVE", personal: { some: { ...personal, savedAt: { not: null } } } }] :
    view === "unavailable" ? [{ status: "UNAVAILABLE", unavailableSince: { not: null } }] :
    [...preferenceConditions(user), { status: "ACTIVE", personal: { some: {
      ...personal, OR: [{ seenAt: { not: null } }, { dismissedAt: { not: null } }],
    } } }];

  const zone = param(query, "zona");
  if (zone) and.push({ zone: { slug: zone } });
  const source = param(query, "agencia");
  if (source) and.push({ source });
  const type = param(query, "tipo");
  if (type) and.push({ propertyType: type });
  const term = param(query, "q").trim().slice(0, 100);
  if (term) and.push({ OR: [
    { title: { contains: term, mode: "insensitive" } },
    { description: { contains: term, mode: "insensitive" } },
    { zoneName: { contains: term, mode: "insensitive" } },
  ] });
  if (view === "history" || view === "saved") {
    const state = param(query, "estado");
    if (state === "activo") and.push({ personal: { none: { ...personal, dismissedAt: { not: null } } } });
    if (state === "revisado") and.push({ personal: { some: { ...personal, seenAt: { not: null }, dismissedAt: null } } });
    if (state === "descartado") and.push({ personal: { some: { ...personal, dismissedAt: { not: null } } } });
  }
  return { AND: and };
}

export async function newsStats(user: AppUser, since?: Date) {
  const [pending, today, incoming, sources] = await Promise.all([
    prisma.listing.count({ where: { AND: newsConditions(user) } }),
    prisma.listing.count({ where: { AND: [...preferenceConditions(user), { status: "ACTIVE", firstSeenAt: { gte: madridMidnight() } }] } }),
    since ? prisma.listing.count({ where: { AND: [...newsConditions(user), { OR: [
      { firstSeenAt: { gt: since } },
      { events: { some: { kind: "AVAILABLE", occurredAt: { gt: since } } } },
    ] }] } }) : 0,
    prisma.watchSource.findMany({
      where: { isActive: true, key: user.sourceKeys.length ? { in: user.sourceKeys } : undefined },
      select: { lastSuccessAt: true, lastResult: true, scanIntervalMinutes: true },
    }),
  ]);
  const monitored = sources.length > 0 && sources.every((source) =>
    source.lastSuccessAt && source.lastResult && ["NEW_LISTINGS", "NO_NEWS"].includes(source.lastResult) &&
    Date.now() - +source.lastSuccessAt < Math.max(45, 2 * source.scanIntervalMinutes) * 60_000);
  return { pending, today, incoming, monitored };
}

export async function getFeed(user: AppUser, view: FeedView, query: SearchQuery) {
  const page = Math.max(1, Math.min(20_000, Math.floor(Number(param(query, "pagina"))) || 1));
  const where = feedWhere(user, view, query);
  const usePreferences = view === "new" || view === "history";
  const [listings, total, zones, sources, stats] = await Promise.all([
    prisma.listing.findMany({
      where, skip: (page - 1) * pageSize, take: pageSize,
      orderBy: [view === "unavailable" ? { unavailableSince: "desc" } : { firstSeenAt: "desc" }, { id: "desc" }],
      select: {
        id: true, title: true, zoneName: true, source: true, firstSeenAt: true,
        url: true, imageUrl: true, price: true, area: true, rooms: true, unavailableSince: true,
        personal: { where: { userId: user.id }, select: { seenAt: true, savedAt: true, dismissedAt: true, notes: true } },
        events: {
          where: { kind: { in: ["PRICE_DOWN", "PRICE_UP"] } }, take: 1,
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }], select: { kind: true, occurredAt: true, oldPrice: true, newPrice: true },
        },
      },
    }),
    prisma.listing.count({ where }),
    prisma.zone.findMany({
      where: { isActive: true, slug: usePreferences && user.zoneSlugs.length ? { in: user.zoneSlugs } : undefined },
      select: { slug: true, name: true }, orderBy: { name: "asc" },
    }),
    prisma.watchSource.findMany({
      where: { key: usePreferences && user.sourceKeys.length ? { in: user.sourceKeys } : undefined },
      select: { key: true, name: true }, orderBy: { name: "asc" },
    }),
    view === "new" ? newsStats(user) : null,
  ]);
  return { listings, total, page, zones, sources, stats };
}
