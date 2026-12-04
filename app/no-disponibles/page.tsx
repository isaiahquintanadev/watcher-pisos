import { Feed } from "@/app/components/feed";
import type { SearchQuery } from "@/lib/catalog";

export default async function Page({ searchParams }: { searchParams: Promise<SearchQuery> }) {
  return <Feed view="unavailable" query={await searchParams} />;
}
