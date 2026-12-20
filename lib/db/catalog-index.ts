import "server-only";

// The catalog index behind the storefront menu and the category pages: the
// clubs and categories worth showing, and how many products sit under each.
//
// It is read on every storefront page, so it is cached for a minute, and the
// admin routes clear the cache on every catalog write (refreshStorefront), so
// an edit shows up on the next page load rather than up to a minute later.

import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { ALL_CLUBS, ancestry, type CatalogIndex } from "../catalog";
import { listCategories } from "./categories";
import { listClubs } from "./clubs";
import { listProductPlacements } from "./products";

const CATALOG_TAG = "catalog";

async function buildIndex(): Promise<CatalogIndex> {
  const [clubs, allCategories, placements] = await Promise.all([
    listClubs({ activeOnly: true }),
    listCategories(),
    listProductPlacements(),
  ]);

  // A category is shown only if it and every category above it are active —
  // hiding "Especialidades" hides everything inside it too.
  const visible = allCategories.filter((c) =>
    ancestry(allCategories, c.id).every((a) => a.active)
  );
  const visibleIds = new Set(visible.map((c) => c.id));
  const activeClubIds = new Set(clubs.map((c) => c.id));

  const counts: CatalogIndex["counts"] = { [ALL_CLUBS]: {} };
  const clubTotals = new Map<string, number>();

  for (const p of placements) {
    const keys = [ALL_CLUBS, ...p.clubIds.filter((id) => activeClubIds.has(id))];
    for (const key of keys) {
      if (key !== ALL_CLUBS) clubTotals.set(key, (clubTotals.get(key) ?? 0) + 1);
    }

    const path = ancestry(allCategories, p.categoryId);
    if (path.length === 0 || !path.every((c) => visibleIds.has(c.id))) continue;
    for (const key of keys) {
      const bucket = (counts[key] ??= {});
      for (const c of path) bucket[c.id] = (bucket[c.id] ?? 0) + 1;
    }
  }

  return {
    clubs: clubs.filter((c) => (clubTotals.get(c.id) ?? 0) > 0),
    categories: visible,
    counts,
  };
}

export const getCatalogIndex = unstable_cache(buildIndex, ["catalog-index"], {
  revalidate: 60,
  tags: [CATALOG_TAG],
});

// Call after any admin write to products, categories or clubs.
export function refreshStorefront(): void {
  revalidateTag(CATALOG_TAG);
  revalidatePath("/", "layout");
}
