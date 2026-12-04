import type { NormalizedListing } from "@/lib/listings";
import { prisma } from "@/lib/prisma";

export type ActiveSearchConfig = Awaited<ReturnType<typeof getActiveSearchConfig>>;

const DEFAULT_SOURCES = [
  {
    key: "onena",
    scanIntervalMinutes: 10,
    name: "Inmobiliaria Onena",
    baseUrl: "https://www.inmobiliariaonena.com/",
    listingUrl: "https://www.inmobiliariaonena.com/",
    crawlDelaySeconds: 30,
    isActive: true,
  },
  {
    key: "elkano",
    scanIntervalMinutes: 30,
    name: "Inmobiliaria Elkano",
    baseUrl: "https://inmobiliariaelkano.com/",
    listingUrl: "https://inmobiliariaelkano.com/encargos-sitemap.xml",
    crawlDelaySeconds: 10,
    isActive: false,
  },
  {
    key: "galea",
    scanIntervalMinutes: 20,
    name: "Inmobiliaria Galea",
    baseUrl: "https://www.inmobiliariagalea.com/",
    listingUrl: "https://www.inmobiliariagalea.com/inmuebles/venta/piso/bizkaia/leioa/",
    crawlDelaySeconds: 30,
    isActive: true,
  },
  {
    key: "inmohappy",
    scanIntervalMinutes: 60,
    name: "InmoHappy Leioa",
    baseUrl: "https://inmohappy.com/",
    listingUrl: "https://inmohappy.com/leioa",
    crawlDelaySeconds: 30,
    isActive: true,
  },
  {
    key: "pisosleioa",
    scanIntervalMinutes: 20,
    name: "AZ Inmobiliaria Leioa",
    baseUrl: "https://pisoscompraventaleioa.com/",
    listingUrl: "https://pisoscompraventaleioa.com/inmuebles/",
    crawlDelaySeconds: 30,
    isActive: true,
  },
  {
    key: "chomon",
    scanIntervalMinutes: 30,
    name: "Chomon",
    baseUrl: "https://chomon.net/",
    listingUrl: "https://chomon.net/comprar/",
    crawlDelaySeconds: 10,
    isActive: true,
  },
  {
    key: "irizar",
    scanIntervalMinutes: 60,
    name: "Irizar",
    baseUrl: "https://www.irizar.es/",
    listingUrl: "https://www.irizar.es/es/buscador",
    crawlDelaySeconds: 10,
    isActive: true,
  },
  {
    key: "ankar",
    scanIntervalMinutes: 20,
    name: "Inmobiliaria Ankar",
    baseUrl: "https://www.inmobiliaria-ankar.com/",
    listingUrl: "https://www.inmobiliaria-ankar.com/inmuebles/venta/piso/bizkaia/erandio/",
    crawlDelaySeconds: 30,
    isActive: true,
  },
  {
    key: "casalist",
    scanIntervalMinutes: 20,
    name: "Casalist",
    baseUrl: "https://casalist.es/",
    listingUrl: "https://casalist.es/inmuebles/",
    crawlDelaySeconds: 10,
    isActive: false,
  },
  {
    key: "lacasa",
    scanIntervalMinutes: 20,
    name: "La Casa",
    baseUrl: "https://www.lacasa.net/",
    listingUrl: "https://www.lacasa.net/inmobiliarias/75-estudio-astrabudua-2024-s-l",
    crawlDelaySeconds: 10,
    isActive: true,
  },
];

const DEFAULT_ZONES = [
  {
    slug: "astrabudua",
    name: "Astrabudua",
    keywords: ["astrabudua"],
    postalCodes: ["48950"],
    priority: 100,
  },
  {
    slug: "leioa",
    name: "Leioa",
    keywords: ["leioa", "elexalde", "estartetxe"],
    postalCodes: [],
    priority: 60,
  },
  {
    slug: "erandio",
    name: "Erandio",
    keywords: ["erandio"],
    postalCodes: [],
    priority: 50,
  },
];

export async function ensureDefaultSearchConfig() {
  for (const source of DEFAULT_SOURCES) {
    await prisma.watchSource.upsert({
      where: { key: source.key },
      update: {},
      create: source,
    });
  }

  for (const zone of DEFAULT_ZONES) {
    await prisma.watchZone.upsert({
      where: { slug: zone.slug },
      update: {},
      create: {
        ...zone,
        isActive: true,
      },
    });
  }

  await prisma.searchSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      allowedTypes: [],
      excludedKeywords: [],
      notificationEmail: null,
      notificationTypes: ["piso"],
      maxPrice: null,
      minArea: null,
      minRooms: null,
      scanIntervalMinutes: 60,
    },
  });
}

export async function getActiveSearchConfig() {
  const [sources, zones, settings] = await Promise.all([
    prisma.watchSource.findMany({
      where: { isActive: true },
      orderBy: { key: "asc" },
    }),
    prisma.watchZone.findMany({
      where: { isActive: true },
      orderBy: [{ priority: "desc" }, { name: "asc" }],
    }),
    prisma.searchSettings.findUniqueOrThrow({
      where: { id: "default" },
    }),
  ]);

  return {
    sources,
    zones,
    settings,
  };
}

export function findConfiguredZone(text: string, config: Pick<ActiveSearchConfig, "zones">) {
  const normalized = normalize(text);

  return config.zones.find((zone) =>
    [...zone.keywords, ...zone.postalCodes].some((keyword) => normalized.includes(normalize(keyword))),
  );
}

export function inferPropertyType(title: string) {
  const normalized = normalize(title);

  if (normalized.includes("garaje")) return "garaje";
  if (normalized.includes("lonja")) return "lonja";
  if (normalized.includes("local")) return "local";
  if (normalized.includes("oficina")) return "oficina";
  if (normalized.includes("pabellon")) return "pabellon";
  if (normalized.includes("degustacion")) return "degustacion";
  if (normalized.includes("chalet")) return "chalet";
  if (normalized.includes("casa")) return "casa";
  if (normalized.includes("atico")) return "atico";
  if (normalized.includes("duplex")) return "duplex";
  if (normalized.includes("apartamento")) return "apartamento";
  if (normalized.includes("piso")) return "piso";

  return "otro";
}

export function getPropertyTypeLabel(type?: string | null) {
  const labels: Record<string, string> = {
    apartamento: "Apartamento",
    atico: "Atico",
    casa: "Casa",
    chalet: "Chalet",
    degustacion: "Degustacion",
    duplex: "Duplex",
    garaje: "Garaje",
    local: "Local",
    lonja: "Lonja",
    oficina: "Oficina",
    otro: "Otro",
    pabellon: "Pabellon",
    piso: "Piso",
  };

  return labels[type ?? ""] ?? "Sin clasificar";
}

export function shouldKeepListing(
  listing: NormalizedListing,
  config: Pick<ActiveSearchConfig, "settings" | "zones">,
) {
  const text = `${listing.title} ${listing.description ?? ""}`;
  const normalized = normalize(text);
  const propertyType = listing.propertyType ?? inferPropertyType(listing.title);

  if (!findConfiguredZone(text, config)) {
    return false;
  }

  if (config.settings.allowedTypes.length > 0 && !config.settings.allowedTypes.includes(propertyType)) {
    return false;
  }

  if (config.settings.excludedKeywords.some((keyword) => normalized.includes(normalize(keyword)))) {
    return false;
  }

  if (config.settings.maxPrice && listing.price && listing.price > config.settings.maxPrice) {
    return false;
  }

  if (config.settings.minArea && listing.area && listing.area < config.settings.minArea) {
    return false;
  }

  if (config.settings.minRooms && listing.rooms && listing.rooms < config.settings.minRooms) {
    return false;
  }

  return true;
}

export function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
