import { upsertListing } from "@/lib/listings";
import { getActiveSearchConfig, shouldKeepListing } from "@/lib/search-config";
import { fetchLacasaListings } from "./local-real-estate/lacasa";
import { fetchOnenaListings } from "./local-real-estate/onena";

export type LocalRealEstateScanResult = {
  foundCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
};

export async function scanLocalRealEstateSources(): Promise<LocalRealEstateScanResult> {
  const config = await getActiveSearchConfig();
  const sources = config.sources;
  const result: LocalRealEstateScanResult = {
    foundCount: 0,
    createdCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    errorCount: 0,
  };

  if (sources.length === 0) {
    console.log("No hay inmobiliarias locales activas.");
    return result;
  }

  for (const source of sources) {
    if (source.key !== "onena" && source.key !== "lacasa") {
      result.skippedCount += 1;
      console.log(`Conector pendiente de implementar: ${source.key}`);
      continue;
    }

    try {
      const listings = source.key === "onena" ? await fetchOnenaListings(config) : await fetchLacasaListings(config);
      result.foundCount += listings.length;

      for (const listing of listings) {
        if (!shouldKeepListing(listing, config)) {
          result.skippedCount += 1;
          continue;
        }

        const saved = await upsertListing(listing);

        if (saved.created) {
          result.createdCount += 1;
        } else {
          result.updatedCount += 1;
        }
      }
    } catch (error) {
      result.errorCount += 1;
      console.error(error instanceof Error ? error.message : error);
    }
  }

  return result;
}
