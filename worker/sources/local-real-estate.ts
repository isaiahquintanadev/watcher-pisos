import type { ActiveSearchConfig } from "@/lib/search-config";
import { agencyCatalogs } from "@/lib/agency-catalogs";
import { fetchAnkarListings } from "./local-real-estate/ankar";
import { fetchCasalistListings } from "./local-real-estate/casalist";
import { fetchChomonListings } from "./local-real-estate/chomon";
import { fetchElkanoListings } from "./local-real-estate/elkano";
import { fetchGaleaListings } from "./local-real-estate/galea";
import { fetchInmoHappyListings } from "./local-real-estate/inmohappy";
import { fetchIrizarListings } from "./local-real-estate/irizar";
import { fetchLacasaListings } from "./local-real-estate/lacasa";
import { fetchOnenaListings } from "./local-real-estate/onena";
import { fetchPisosLeioaListings } from "./local-real-estate/pisos-leioa";
import { fetchCatalogFeed, fetchCatalogListings } from "./local-real-estate/catalog-cards";
import { fetchBizkaiaListings } from "./local-real-estate/bizkaia";

const connectors = new Map([
  ["ankar", fetchAnkarListings], ["casalist", fetchCasalistListings], ["chomon", fetchChomonListings],
  ["elkano", fetchElkanoListings], ["galea", fetchGaleaListings], ["inmohappy", fetchInmoHappyListings],
  ["irizar", fetchIrizarListings], ["lacasa", fetchLacasaListings], ["onena", fetchOnenaListings],
  ["pisosleioa", fetchPisosLeioaListings],
  ...agencyCatalogs.map((source) => {
    const fetchCatalog = source.key === "bizkaia-inmo" ? fetchBizkaiaListings :
      source.key === "infogestion" ? fetchCatalogFeed : fetchCatalogListings;
    return [source.key, (config: ActiveSearchConfig) => fetchCatalog(source, config)] as const;
  }),
]);

export async function scanAgency(key: string, config: ActiveSearchConfig) {
  const connector = connectors.get(key);
  if (!connector) throw new Error("Agencia sin conector implementado");
  const listings = await connector(config);
  const valid = listings.filter((listing) => listing.source === key && listing.externalId && listing.title &&
    listing.zoneSlug !== "sin-zona" && listing.url.length <= 1800);
  return {
    listings: [...new Map(valid.map((listing) => [listing.externalId, listing])).values()],
    recognizedCount: new Set(listings.map((listing) => listing.externalId)).size,
  };
}

// Solo se infieren retiradas cuando el conector recorre un índice con cobertura conocida.
export const tracksAbsence = new Set(["ankar", "casalist", "galea", "irizar"]);
