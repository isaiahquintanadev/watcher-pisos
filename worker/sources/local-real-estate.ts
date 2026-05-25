import { listingExists, markMissingListingsUnavailable, upsertListing } from "@/lib/listings";
import { getActiveSearchConfig, shouldKeepListing } from "@/lib/search-config";
import { fetchCasalistListings } from "./local-real-estate/casalist";
import { fetchElkanoListings } from "./local-real-estate/elkano";
import { enrichLacasaListing, fetchLacasaListings } from "./local-real-estate/lacasa";
import { fetchOnenaListings } from "./local-real-estate/onena";

export type LocalRealEstateScanResult = {
  foundCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  unavailableCount: number;
  errorCount: number;
  sourceStats: LocalRealEstateSourceStats[];
  createdListingIds: string[];
};

export type LocalRealEstateSourceStats = {
  source: string;
  foundCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  unavailableCount: number;
  errorCount: number;
  errorMessage?: string;
};

export async function scanLocalRealEstateSources(): Promise<LocalRealEstateScanResult> {
  const config = await getActiveSearchConfig();
  const sources = config.sources;
  const result: LocalRealEstateScanResult = {
    foundCount: 0,
    createdCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    unavailableCount: 0,
    errorCount: 0,
    sourceStats: [],
    createdListingIds: [],
  };

  if (sources.length === 0) {
    console.log("No hay inmobiliarias locales activas.");
    return result;
  }

  for (const source of sources) {
    const sourceStats: LocalRealEstateSourceStats = {
      source: source.key,
      foundCount: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      unavailableCount: 0,
      errorCount: 0,
    };

    result.sourceStats.push(sourceStats);

    if (source.key !== "onena" && source.key !== "lacasa" && source.key !== "elkano" && source.key !== "casalist") {
      result.skippedCount += 1;
      sourceStats.skippedCount += 1;
      console.log(`Conector pendiente de implementar: ${source.key}`);
      continue;
    }

    try {
      const listings =
        source.key === "onena"
          ? await fetchOnenaListings(config)
          : source.key === "elkano"
            ? await fetchElkanoListings(config)
            : source.key === "casalist"
              ? await fetchCasalistListings(config)
              : await fetchLacasaListings(config);
      const seenExternalIds = listings.map((listing) => listing.externalId);
      result.foundCount += listings.length;
      sourceStats.foundCount += listings.length;

      for (const listing of listings) {
        let listingToSave = listing;
        const exists = await listingExists(listing.source, listing.externalId);

        if (!exists && source.key === "lacasa") {
          try {
            listingToSave = await enrichLacasaListing(listing, config);
          } catch (error) {
            console.error(
              error instanceof Error
                ? `No se pudo enriquecer ${listing.url}: ${error.message}`
                : error,
            );
          }
        }

        if (!shouldKeepListing(listingToSave, config)) {
          result.skippedCount += 1;
          sourceStats.skippedCount += 1;
          continue;
        }

        const saved = await upsertListing(listingToSave);

        if (saved.created) {
          result.createdCount += 1;
          sourceStats.createdCount += 1;
          result.createdListingIds.push(saved.id);
        } else {
          result.updatedCount += 1;
          sourceStats.updatedCount += 1;
        }
      }

      sourceStats.unavailableCount += await markMissingListingsUnavailable(source.key, seenExternalIds);
      result.unavailableCount += sourceStats.unavailableCount;
    } catch (error) {
      result.errorCount += 1;
      sourceStats.errorCount += 1;
      sourceStats.errorMessage = error instanceof Error ? error.message : String(error);
      console.error(error instanceof Error ? error.message : error);
    }
  }

  return result;
}
