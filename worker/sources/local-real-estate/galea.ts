import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { fetchInmogescoListings } from "./inmogesco";

export function fetchGaleaListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  return fetchInmogescoListings(config, {
    key: "galea",
    baseUrl: "https://www.inmobiliariagalea.com/",
    defaultListingUrl: "https://www.inmobiliariagalea.com/inmuebles/venta/piso/bizkaia/leioa/",
  });
}
