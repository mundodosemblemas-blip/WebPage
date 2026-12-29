import HomeStore from "./HomeStore";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { listProducts } from "@/lib/db/products";
import { getPublicSettings } from "@/lib/db/settings";
import { resolveHomeSections, type ResolvedSection } from "@/lib/home-sections";
import type { CatalogIndex } from "@/lib/catalog";
import { DEFAULT_BANNERS } from "@/lib/marketing";
import type { HomeSettings } from "@/lib/types";

// Same cadence as the catalog: admin edits appear within the minute (at once,
// when made from /admin, which clears the cache) without every visitor
// hitting the database.
export const revalidate = 60;

export default async function HomePage() {
  let index: CatalogIndex = { clubs: [], categories: [], counts: {}, batches: [] };
  let home: HomeSettings = {};
  let sections: ResolvedSection[] = [];
  let banners = DEFAULT_BANNERS;
  let failed = false;

  try {
    const [products, idx, settings] = await Promise.all([
      listProducts({ activeOnly: true }),
      getCatalogIndex(),
      getPublicSettings(),
    ]);
    index = idx;
    home = settings.home;
    banners = settings.banners ?? DEFAULT_BANNERS;
    sections = resolveHomeSections(home, index, products);
  } catch (err) {
    // Never let a database problem fail the build or masquerade as an empty
    // shop — say so plainly and recover on the next revalidation.
    console.error("[home] could not load the catalog", err);
    failed = true;
  }

  return <HomeStore index={index} home={home} banners={banners.filter((b) => b.active)} sections={sections} failed={failed} />;
}
