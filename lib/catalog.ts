// Pure helpers for the catalog tree and its URLs. No server-only imports, so
// the header menu (a client component) uses the same logic as the pages.
//
// URL scheme:
//   /<club>                         a club's shop, e.g. /desbravadores
//   /<club>/<cat>/<sub>             a category within it, walked by slug
//   /produtos?categoria=<id>&q=...  everything, across clubs
//   /produtos/<slug>                one product

import { isBatchOpen, type Category, type Club, type OpenBatch, type Product } from "./types";

export interface CategoryNode extends Category {
  children: CategoryNode[];
}

// Snapshot of the catalog that drives the menu: which clubs have products, and
// how many products each (club, category) pair holds — descendants included —
// so the menu never offers a category that would turn out empty.
export interface CatalogIndex {
  clubs: Club[]; // active clubs with at least one active product, in menu order
  categories: Category[]; // every active category
  /** counts[clubId][categoryId]; the key ALL_CLUBS counts across every club. */
  counts: Record<string, Record<string, number>>;
  /** Pre-sale batches taking orders right now, soonest-closing first. */
  batches: OpenBatch[];
}

// ---------------------------------------------------------------------------
// Availability — what the shop says about a product's stock
// ---------------------------------------------------------------------------

// Mirrors the order the database fills a line in (mde_allocate_items):
// tracked stock first, then an open pre-sale batch, then untracked, else sold
// out. The database has the last word at checkout; this is what is displayed.
export type Availability =
  // batch: more can be had on pre-sale, up to room (null = no cap)
  | { kind: "in_stock"; qty: number; batch: OpenBatch | null; room: number | null }
  | { kind: "preorder"; batch: OpenBatch; room: number | null } // room null = no cap
  | { kind: "untracked" }
  | { kind: "sold_out" };

// Below this many units, the shop says "Últimas N".
export const LOW_STOCK = 5;

export function availabilityOf(
  p: Pick<Product, "id" | "stockQty">,
  batches: OpenBatch[]
): Availability {
  // The index is cached for up to a minute, so re-check that a batch is still
  // open rather than trusting that it was when the cache was filled.
  const batch =
    batches.find(
      (b) =>
        isBatchOpen(b) &&
        p.id in b.room &&
        (b.room[p.id] === null || (b.room[p.id] as number) > 0)
    ) ?? null;
  const room = batch ? batch.room[p.id] : null;
  if (p.stockQty !== null && p.stockQty > 0) return { kind: "in_stock", qty: p.stockQty, batch, room };
  if (batch) return { kind: "preorder", batch, room };
  if (p.stockQty === null) return { kind: "untracked" };
  return { kind: "sold_out" };
}

// The most a shopper may order of one product. A line is filled from a single
// source, so with a batch open the limit is whichever source is bigger.
export function maxOrderQty(a: Availability): number {
  switch (a.kind) {
    case "in_stock":
      return a.batch ? Math.max(a.qty, a.room ?? 999) : a.qty;
    case "preorder":
      return a.room === null ? 999 : a.room;
    case "untracked":
      return 999;
    case "sold_out":
      return 0;
  }
}

export const ALL_CLUBS = "*";

export function bySortOrder<T extends { sortOrder: number; name: string }>(a: T, b: T): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt");
}

export function buildTree(categories: Category[]): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>(
    categories.map((c) => [c.id, { ...c, children: [] }])
  );
  const roots: CategoryNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    // A child of a missing (hidden or deleted) parent is treated as a root
    // rather than silently disappearing.
    (parent ? parent.children : roots).push(node);
  }
  const sortDeep = (list: CategoryNode[]) => {
    list.sort(bySortOrder);
    list.forEach((n) => sortDeep(n.children));
  };
  sortDeep(roots);
  return roots;
}

// Depth-first, in display order — for indented lists and <select> options.
export function flattenTree(nodes: CategoryNode[], depth = 0): { node: CategoryNode; depth: number }[] {
  return nodes.flatMap((node) => [{ node, depth }, ...flattenTree(node.children, depth + 1)]);
}

// Root first, ending with the category itself. Guards against a cycle.
export function ancestry(categories: Category[], id: string | null): Category[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const path: Category[] = [];
  const seen = new Set<string>();
  let current = id ? byId.get(id) : undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

// The category and everything below it.
export function descendantIds(categories: Category[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) {
    for (const c of categories) if (c.parentId === out[i] && !out.includes(c.id)) out.push(c.id);
  }
  return out;
}

// Walks slugs from the root: ["especialidades", "estudo-da-natureza"].
export function resolveCategoryPath(categories: Category[], slugs: string[]): Category[] | null {
  const path: Category[] = [];
  let parentId: string | null = null;
  for (const slug of slugs) {
    const next = categories.find((c) => c.parentId === parentId && c.slug === slug);
    if (!next) return null;
    path.push(next);
    parentId = next.id;
  }
  return path;
}

export function clubKey(club: Pick<Club, "id" | "slug">): string {
  return club.slug || club.id;
}

export function clubHref(club: Pick<Club, "id" | "slug">): string {
  return "/" + clubKey(club);
}

// Inside a club the URL is the slug path; outside one it is the catalog page
// filtered by id.
export function categoryHref(
  club: Pick<Club, "id" | "slug"> | null,
  path: Pick<Category, "id" | "slug">[]
): string {
  if (path.length === 0) return club ? clubHref(club) : "/produtos";
  if (!club) return "/produtos?categoria=" + encodeURIComponent(path[path.length - 1].id);
  return clubHref(club) + "/" + path.map((c) => c.slug).join("/");
}

export function countFor(index: CatalogIndex, clubId: string | null, categoryId: string): number {
  return index.counts[clubId ?? ALL_CLUBS]?.[categoryId] ?? 0;
}

// The menu tree for one club (or ALL_CLUBS): only categories with products.
export function menuTree(index: CatalogIndex, clubId: string | null): CategoryNode[] {
  const prune = (nodes: CategoryNode[]): CategoryNode[] =>
    nodes
      .filter((n) => countFor(index, clubId, n.id) > 0)
      .map((n) => ({ ...n, children: prune(n.children) }));
  return prune(buildTree(index.categories));
}

// ---------------------------------------------------------------------------
// Listing options
// ---------------------------------------------------------------------------

export const PAGE_SIZE = 24;

export const SORT_OPTIONS = [
  { value: "relevancia", label: "Destaques" },
  { value: "novidades", label: "Novidades" },
  { value: "preco-asc", label: "Preço: menor primeiro" },
  { value: "preco-desc", label: "Preço: maior primeiro" },
  { value: "nome", label: "Nome (A–Z)" },
] as const;

export type SortOption = (typeof SORT_OPTIONS)[number]["value"];

export function parseSort(value: unknown): SortOption {
  return SORT_OPTIONS.some((o) => o.value === value) ? (value as SortOption) : "relevancia";
}

export function parsePage(value: unknown): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 1000) : 1;
}
