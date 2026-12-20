import HomeStore from "./HomeStore";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { listProducts } from "@/lib/db/products";
import type { CatalogIndex } from "@/lib/catalog";
import type { Product } from "@/lib/types";

// Same cadence as the catalog: admin edits appear within the minute without
// every visitor hitting the database.
export const revalidate = 60;

export default async function HomePage() {
  let products: Product[] = [];
  let index: CatalogIndex = { clubs: [], categories: [], counts: {}, batches: [] };
  let failed = false;

  try {
    [products, index] = await Promise.all([
      listProducts({ activeOnly: true }),
      getCatalogIndex(),
    ]);
  } catch (err) {
    // Never let a database problem fail the build or masquerade as an empty
    // shop — say so plainly and recover on the next revalidation.
    console.error("[home] could not load the catalog", err);
    failed = true;
  }

  return <HomeStore products={products} index={index} failed={failed} />;
}
