import type { AppUser, Prisma } from "@/generated/prisma/client";

export const propertyTypes = [
  ["piso", "Piso"], ["apartamento", "Apartamento"], ["atico", "Ático"], ["duplex", "Dúplex"],
  ["casa", "Casa"], ["chalet", "Chalet"], ["garaje", "Garaje"], ["local", "Local"], ["lonja", "Lonja"],
  ["oficina", "Oficina"], ["pabellon", "Pabellón"], ["degustacion", "Degustación"], ["otro", "Otro"],
] as const;

export const eventLabels = {
  DETECTED: "Nuevo anuncio",
  PRICE_DOWN: "Bajada de precio",
  PRICE_UP: "Subida de precio",
  UNAVAILABLE: "Anuncio retirado",
  AVAILABLE: "Vuelve a estar disponible",
} as const;

export function preferenceConditions(user: AppUser): Prisma.ListingWhereInput[] {
  return [
    ...(user.zoneSlugs.length ? [{ zone: { slug: { in: user.zoneSlugs } } }] : []),
    ...(user.sourceKeys.length ? [{ source: { in: user.sourceKeys } }] : []),
    ...(user.propertyTypes.length ? [{ propertyType: { in: user.propertyTypes } }] : []),
    ...(user.minPrice !== null || user.maxPrice !== null ? [{ price: {
      gte: user.minPrice ?? undefined, lte: user.maxPrice ?? undefined,
    } }] : []),
    ...(user.minArea !== null ? [{ OR: [{ area: null }, { area: { gte: user.minArea } }] }] : []),
    ...(user.minRooms !== null ? [{ OR: [{ rooms: null }, { rooms: { gte: user.minRooms } }] }] : []),
    ...user.excludedKeywords.filter(Boolean).map((keyword): Prisma.ListingWhereInput => ({ NOT: { OR: [
      { title: { contains: keyword, mode: "insensitive" } },
      { description: { contains: keyword, mode: "insensitive" } },
    ] } })),
  ];
}
