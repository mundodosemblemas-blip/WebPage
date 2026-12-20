import type { MetadataRoute } from "next";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { listProducts } from "@/lib/db/products";
import { categoryHref, clubHref, menuTree, type CategoryNode } from "@/lib/catalog";
import { SITE_URL } from "@/lib/site";
import { productHref } from "@/lib/types";

// Every club shop, every non-empty category inside it, and every product.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticPages: MetadataRoute.Sitemap = [
    { url: SITE_URL + "/", lastModified: now, changeFrequency: "weekly", priority: 1 },
    {
      url: SITE_URL + "/produtos",
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.9,
    },
  ];

  try {
    const [index, products] = await Promise.all([
      getCatalogIndex(),
      listProducts({ activeOnly: true }),
    ]);

    const listings: MetadataRoute.Sitemap = [];
    if (index.batches.length > 0) {
      listings.push({ url: SITE_URL + "/pre-venda", lastModified: now, changeFrequency: "daily", priority: 0.8 });
    }
    for (const club of index.clubs) {
      listings.push({ url: SITE_URL + clubHref(club), lastModified: now, changeFrequency: "weekly", priority: 0.8 });
      const walk = (nodes: CategoryNode[], trail: CategoryNode[]) => {
        for (const n of nodes) {
          const path = [...trail, n];
          listings.push({
            url: SITE_URL + categoryHref(club, path),
            lastModified: now,
            changeFrequency: "weekly",
            priority: 0.7,
          });
          walk(n.children, path);
        }
      };
      walk(menuTree(index, club.id), []);
    }

    return [
      ...staticPages,
      ...listings,
      ...products.map((p) => ({
        url: SITE_URL + productHref(p),
        lastModified: new Date(p.updatedAt),
        changeFrequency: "weekly" as const,
        priority: 0.6,
      })),
    ];
  } catch (err) {
    // A database hiccup should degrade the sitemap, not fail the build.
    console.error("[sitemap] could not list the catalog", err);
    return staticPages;
  }
}
