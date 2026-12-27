// Turns the home page layout chosen in /admin → Montra into rows of products.
// Pure: the home page runs it on the server with the catalog it already has.
//
// With no layout saved, the page arranges itself: pre-sale and sale rows when
// there is something in them, then a row per club, then per top-level
// category. Rows that come out empty are dropped, so the page never shows an
// empty shelf.

import {
  ancestry,
  availabilityOf,
  categoryHref,
  clubHref,
  descendantIds,
  menuTree,
  type CatalogIndex,
} from "./catalog";
import { wasPrice, type HomeSection, type HomeSettings, type Product } from "./types";

export interface ResolvedSection {
  key: string;
  title: string;
  href: string | null; // "Ver todos", when there is a page for it
  items: Product[];
}

const DEFAULT_LIMIT = 8; // two full rows of 4 on a computer

function resolveOne(section: HomeSection, index: CatalogIndex, products: Product[]): ResolvedSection | null {
  const limit = section.limit || DEFAULT_LIMIT;
  const take = (list: Product[], title: string, href: string | null): ResolvedSection => ({
    key: section.id,
    title: section.title || title,
    href,
    items: list.slice(0, limit),
  });

  switch (section.kind) {
    case "club": {
      const club = index.clubs.find((c) => c.id === section.ref);
      if (!club) return null;
      return take(products.filter((p) => p.clubIds.includes(club.id)), club.name, clubHref(club));
    }
    case "category": {
      const path = ancestry(index.categories, section.ref ?? null);
      if (path.length === 0) return null;
      const ids = new Set(descendantIds(index.categories, path[path.length - 1].id));
      return take(
        products.filter((p) => p.categoryId !== null && ids.has(p.categoryId)),
        path[path.length - 1].name,
        categoryHref(null, path)
      );
    }
    case "new":
      return take(
        products.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        "Novidades",
        "/produtos?ordem=novidades"
      );
    case "sale":
      return take(products.filter((p) => wasPrice(p) !== null), "Promoções", null);
    case "preorder":
      return take(
        products.filter((p) => availabilityOf(p, index.batches).kind === "preorder"),
        "Pré-venda",
        "/pre-venda"
      );
    case "products": {
      const byId = new Map(products.map((p) => [p.id, p]));
      const list = (section.productIds ?? []).map((id) => byId.get(id)).filter((p): p is Product => Boolean(p));
      return take(list, "Destaques", null);
    }
  }
}

// The layout used until the admin saves one.
export function defaultSections(index: CatalogIndex): HomeSection[] {
  return [
    { id: "auto-preorder", kind: "preorder", limit: DEFAULT_LIMIT },
    { id: "auto-sale", kind: "sale", limit: DEFAULT_LIMIT },
    ...index.clubs.map((c) => ({ id: "auto-club-" + c.id, kind: "club" as const, ref: c.id, limit: DEFAULT_LIMIT })),
    ...menuTree(index, null).map((top) => ({
      id: "auto-cat-" + top.id,
      kind: "category" as const,
      ref: top.id,
      limit: DEFAULT_LIMIT,
    })),
  ];
}

export function resolveHomeSections(
  home: HomeSettings,
  index: CatalogIndex,
  products: Product[]
): ResolvedSection[] {
  const layout = home.sections ?? defaultSections(index);
  return layout
    .map((s) => resolveOne(s, index, products))
    .filter((s): s is ResolvedSection => s !== null && s.items.length > 0);
}
