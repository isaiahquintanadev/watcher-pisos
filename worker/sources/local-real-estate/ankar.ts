import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { fetchInmogescoListings } from "./inmogesco";

export function fetchAnkarListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  return fetchInmogescoListings(config, {
    key: "ankar",
    baseUrl: "https://www.inmobiliaria-ankar.com/",
    defaultListingUrl: "https://www.inmobiliaria-ankar.com/inmuebles/venta/piso/bizkaia/erandio/",
  });
}
