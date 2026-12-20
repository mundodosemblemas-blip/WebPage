import "server-only";

// Server-side product access under the service-role key.
//
// THE IMPORTANT RULE IN THIS FILE: there are two read paths.
//   listProducts / searchProducts / findProduct -> PUBLIC_COLUMNS, returns Product
//   listProductsAdmin / findAdminProduct        -> every column, returns AdminProduct
// The public path never selects cost_usd_50, cost_usd_100 or pkg_weight_g, so
// supplier costs cannot reach a page that is sent to the browser even by
// accident. Keep it that way when adding fields.

import { PAGE_SIZE, type SortOption } from "../catalog";
import { removeUnreferencedImages } from "../storage-images";
import { supabaseAdmin } from "../supabase-admin";
import {
  foldText,
  slugify,
  type AdminProduct,
  type Product,
  type ProductDetail,
} from "../types";

const TABLE = "products";
const IMAGES_TABLE = "product_images";
const CLUBS_TABLE = "product_clubs";

const CLUBS_JOIN = "product_clubs ( club_id )";
const GALLERY_JOIN = "product_images ( url, sort_order )";

const PUBLIC_COLUMNS =
  "id, name, slug, description, category_id, price, compare_at_price, badge, stock_qty, image, size, finish, active, sort_order, created_at, updated_at, " +
  CLUBS_JOIN;

// A single product page also needs its gallery; catalog grids do not.
const DETAIL_COLUMNS = PUBLIC_COLUMNS + ", " + GALLERY_JOIN;

const ADMIN_COLUMNS = "*, " + CLUBS_JOIN + ", " + GALLERY_JOIN;

interface ProductRow {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  category_id: string | null;
  price: number;
  compare_at_price: number | null;
  badge: string | null;
  stock_qty: number | null;
  image: string | null;
  size: string | null;
  finish: string | null;
  product_clubs: { club_id: string }[] | null;
  active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface GalleryJoin {
  url: string;
  sort_order: number;
}

interface DetailRow extends ProductRow {
  product_images: GalleryJoin[] | null;
}

interface AdminProductRow extends DetailRow {
  cost_usd_50: number | string | null;
  cost_usd_100: number | string | null;
  pkg_weight_g: number | null;
  low_stock_threshold: number | null;
}

// Embedded rows come back unordered; the gallery order is whatever the admin set.
function toGallery(rows: GalleryJoin[] | null): string[] {
  return (rows ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((r) => r.url);
}

function rowToProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug ?? null,
    description: row.description ?? null,
    categoryId: row.category_id ?? null,
    clubIds: (row.product_clubs ?? []).map((c) => c.club_id),
    price: row.price ?? 0,
    compareAtPrice: row.compare_at_price ?? null,
    badge: row.badge ?? null,
    stockQty: row.stock_qty ?? null,
    image: row.image ?? null,
    size: row.size ?? null,
    finish: row.finish ?? null,
    active: row.active,
    sortOrder: row.sort_order ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// numeric(10,2) comes back from PostgREST as a string; keep it a number.
function toNumber(value: number | string | null): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function rowToAdminProduct(row: AdminProductRow): AdminProduct {
  return {
    ...rowToProduct(row),
    gallery: toGallery(row.product_images),
    costUsd50: toNumber(row.cost_usd_50),
    costUsd100: toNumber(row.cost_usd_100),
    pkgWeightG: row.pkg_weight_g ?? null,
    lowStockThreshold: row.low_stock_threshold ?? null,
  };
}

// ---------------------------------------------------------------------------
// Public reads — safe to pass to a page
// ---------------------------------------------------------------------------

// The whole catalog in one go. For places that genuinely need every product
// (pricing an order, the sitemap, the home page rows); listing pages use
// searchProducts, which pages on the server.
export async function listProducts(opts: { activeOnly?: boolean } = {}): Promise<Product[]> {
  let query = supabaseAdmin()
    .from(TABLE)
    .select(PUBLIC_COLUMNS)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (opts.activeOnly) query = query.eq("active", true);

  const { data, error } = await query;
  if (error) throw error;
  return (data as unknown as ProductRow[]).map(rowToProduct);
}

export interface ProductSearch {
  clubId?: string | null;
  /** A category and its descendants; null/undefined = any category. */
  categoryIds?: string[] | null;
  query?: string;
  sort?: SortOption;
  page?: number; // 1-based
  pageSize?: number;
  excludeId?: string;
  /** Only these products (e.g. the ones in a pre-sale batch). */
  productIds?: string[];
}

// Active products only, filtered, sorted and paged by the database, so a
// category page costs the same whether the catalog has 10 products or 2,000.
export async function searchProducts(
  opts: ProductSearch
): Promise<{ items: Product[]; total: number }> {
  const pageSize = opts.pageSize ?? PAGE_SIZE;
  const page = Math.max(1, opts.page ?? 1);

  const build = () => {
    // The club filter goes through an aliased inner join, so product_clubs
    // itself still lists every club the product belongs to.
    const columns = opts.clubId
      ? PUBLIC_COLUMNS + ", club_filter:product_clubs!inner ( club_id )"
      : PUBLIC_COLUMNS;
    let q = supabaseAdmin().from(TABLE).select(columns, { count: "exact" }).eq("active", true);
    if (opts.clubId) q = q.eq("club_filter.club_id", opts.clubId);
    if (opts.categoryIds) q = q.in("category_id", opts.categoryIds);
    if (opts.excludeId) q = q.neq("id", opts.excludeId);
    if (opts.productIds) q = q.in("id", opts.productIds.length ? opts.productIds : [""]);

    // Every word must appear somewhere in the name or description. Each word is
    // its own filter value (never part of a filter string), with the LIKE
    // wildcards stripped so they match literally-nothing rather than anything.
    const words = foldText(opts.query ?? "")
      .replace(/[%_*\\]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 6);
    for (const w of words) q = q.ilike("search_text", "%" + w.slice(0, 40) + "%");

    switch (opts.sort ?? "relevancia") {
      case "novidades":
        q = q.order("created_at", { ascending: false });
        break;
      case "preco-asc":
        q = q.order("price", { ascending: true });
        break;
      case "preco-desc":
        q = q.order("price", { ascending: false });
        break;
      case "nome":
        break;
      default:
        q = q.order("sort_order", { ascending: true });
    }
    // Name, then id, as tie-breakers so paging is stable.
    return q.order("name", { ascending: true }).order("id", { ascending: true });
  };

  const from = (page - 1) * pageSize;
  const { data, error, count } = await build().range(from, from + pageSize - 1);

  // Asking for a page past the end is "range not satisfiable" in PostgREST.
  // Report it as an empty page with the real total, so the caller can link
  // back to a page that exists.
  if (error && error.code === "PGRST103") {
    const { count: total, error: countError } = await build().range(0, 0);
    if (countError) throw countError;
    return { items: [], total: total ?? 0 };
  }
  if (error) throw error;
  return {
    items: (data as unknown as ProductRow[]).map(rowToProduct),
    total: count ?? 0,
  };
}

// Detail pages are addressed by slug, but older rows may not have one, so the
// id is accepted as a fallback.
export async function findProduct(slugOrId: string): Promise<ProductDetail | null> {
  const key = slugOrId.trim();
  if (!key) return null;

  // Two exact-match lookups rather than an .or() filter string, because the key
  // comes from the URL and must never be able to inject filter clauses.
  for (const column of ["slug", "id"]) {
    const { data, error } = await supabaseAdmin()
      .from(TABLE)
      .select(DETAIL_COLUMNS)
      .eq(column, key)
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (data) {
      const row = data as unknown as DetailRow;
      return { ...rowToProduct(row), gallery: toGallery(row.product_images) };
    }
  }
  return null;
}

// What the menu needs to know about every active product: where it is filed.
export async function listProductPlacements(): Promise<
  { categoryId: string | null; clubIds: string[] }[]
> {
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select("category_id, " + CLUBS_JOIN)
    .eq("active", true);
  if (error) throw error;
  return (data as unknown as Pick<ProductRow, "category_id" | "product_clubs">[]).map((r) => ({
    categoryId: r.category_id ?? null,
    clubIds: (r.product_clubs ?? []).map((c) => c.club_id),
  }));
}

// ---------------------------------------------------------------------------
// Admin reads — include supplier cost and packing weight. Callers must be
// behind the admin session check.
// ---------------------------------------------------------------------------

export async function listProductsAdmin(): Promise<AdminProduct[]> {
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select(ADMIN_COLUMNS)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw error;
  return (data as unknown as AdminProductRow[]).map(rowToAdminProduct);
}

async function findAdminProduct(id: string): Promise<AdminProduct | null> {
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select(ADMIN_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data ? rowToAdminProduct(data as unknown as AdminProductRow) : null;
}

// ---------------------------------------------------------------------------
// Writes — admin only
// ---------------------------------------------------------------------------

export type ProductInput = {
  name: string;
  slug?: string | null;
  description?: string | null;
  categoryId?: string | null;
  /** Replaces the product's whole club list when given. */
  clubIds?: string[];
  price: number; // sale price, whole CVE
  compareAtPrice?: number | null;
  badge?: string | null;
  /** Available to sell; null = not tracked. Orders adjust it themselves.
   *  A change here is a stock count, logged in stock_movements. */
  stockQty?: number | null;
  lowStockThreshold?: number | null;
  /** Why the stock changed, for the movement log. */
  stockNote?: string | null;
  image?: string | null;
  size?: string | null;
  finish?: string | null;
  costUsd50?: number | null;
  costUsd100?: number | null;
  pkgWeightG?: number | null;
  /** Extra photos, in display order. Replaces the whole gallery when given. */
  gallery?: string[];
  active?: boolean;
  sortOrder?: number;
};

// Sets a product's gallery to exactly these URLs, in this order.
async function replaceGallery(productId: string, urls: string[]): Promise<void> {
  const db = supabaseAdmin();
  const cleared = await db.from(IMAGES_TABLE).delete().eq("product_id", productId);
  if (cleared.error) throw cleared.error;
  if (urls.length === 0) return;

  const inserted = await db
    .from(IMAGES_TABLE)
    .insert(urls.map((url, i) => ({ product_id: productId, url, sort_order: i })));
  if (inserted.error) throw inserted.error;
}

// Sets the clubs a product is for to exactly this list.
async function replaceClubs(productId: string, clubIds: string[]): Promise<void> {
  const db = supabaseAdmin();
  const cleared = await db.from(CLUBS_TABLE).delete().eq("product_id", productId);
  if (cleared.error) throw cleared.error;
  const unique = Array.from(new Set(clubIds));
  if (unique.length === 0) return;

  const inserted = await db
    .from(CLUBS_TABLE)
    .insert(unique.map((club_id) => ({ product_id: productId, club_id })));
  if (inserted.error) throw inserted.error;
}

// Deletes photo files that nothing references any more. Runs only after the
// database write it follows has fully succeeded, so a failed save can never
// cost you a photo. A cleanup failure is logged, not thrown: the save itself
// worked, and a leftover file is harmless.
async function cleanUpPhotos(candidates: (string | null)[]): Promise<void> {
  try {
    await removeUnreferencedImages(candidates.filter((u): u is string => Boolean(u)));
  } catch (err) {
    console.error("[products] photo cleanup failed", err);
  }
}

// Slugs must be unique. If the desired slug is taken, a numeric suffix is
// appended (-2, -3, ...) rather than failing the save.
async function uniqueSlug(desired: string, excludeId?: string): Promise<string> {
  const base = slugify(desired) || "produto";
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? base : base + "-" + n;
    const { data, error } = await supabaseAdmin()
      .from(TABLE)
      .select("id")
      .eq("slug", candidate)
      .maybeSingle();
    if (error) throw error;
    const taken = data as { id: string } | null;
    if (!taken || taken.id === excludeId) return candidate;
  }
  return base + "-" + Date.now().toString(36);
}

export async function createProduct(data: ProductInput): Promise<AdminProduct> {
  const slug = await uniqueSlug(data.slug || data.name);
  const { data: row, error } = await supabaseAdmin()
    .from(TABLE)
    .insert({
      name: data.name,
      slug,
      description: data.description ?? null,
      category_id: data.categoryId ?? null,
      price: data.price,
      compare_at_price: data.compareAtPrice ?? null,
      badge: data.badge ?? null,
      low_stock_threshold: data.lowStockThreshold ?? null,
      image: data.image ?? null,
      size: data.size ?? null,
      finish: data.finish ?? null,
      cost_usd_50: data.costUsd50 ?? null,
      cost_usd_100: data.costUsd100 ?? null,
      pkg_weight_g: data.pkgWeightG ?? null,
      active: data.active ?? true,
      sort_order: data.sortOrder ?? 0,
    })
    .select("id")
    .single();
  if (error) throw error;

  const id = (row as { id: string }).id;
  // Opening stock goes through the log like any other count.
  if (data.stockQty !== undefined && data.stockQty !== null) {
    await setStock(id, data.stockQty, data.stockNote ?? "Stock inicial");
  }
  if (data.clubIds && data.clubIds.length > 0) await replaceClubs(id, data.clubIds);
  if (data.gallery && data.gallery.length > 0) await replaceGallery(id, data.gallery);
  return (await findAdminProduct(id)) as AdminProduct;
}

export async function updateProduct(
  id: string,
  patch: Partial<ProductInput>
): Promise<AdminProduct | null> {
  const update: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.description !== undefined) update.description = patch.description ?? null;
  if (patch.categoryId !== undefined) update.category_id = patch.categoryId ?? null;
  if (patch.price !== undefined) update.price = patch.price;
  if (patch.compareAtPrice !== undefined) update.compare_at_price = patch.compareAtPrice ?? null;
  if (patch.badge !== undefined) update.badge = patch.badge ?? null;
  if (patch.lowStockThreshold !== undefined) update.low_stock_threshold = patch.lowStockThreshold ?? null;
  if (patch.image !== undefined) update.image = patch.image ?? null;
  if (patch.size !== undefined) update.size = patch.size ?? null;
  if (patch.finish !== undefined) update.finish = patch.finish ?? null;
  if (patch.costUsd50 !== undefined) update.cost_usd_50 = patch.costUsd50 ?? null;
  if (patch.costUsd100 !== undefined) update.cost_usd_100 = patch.costUsd100 ?? null;
  if (patch.pkgWeightG !== undefined) update.pkg_weight_g = patch.pkgWeightG ?? null;
  if (patch.active !== undefined) update.active = patch.active;
  if (patch.sortOrder !== undefined) update.sort_order = patch.sortOrder;
  // A blank slug means "regenerate from the name".
  if (patch.slug !== undefined) {
    update.slug = await uniqueSlug(patch.slug || patch.name || "produto", id);
  }

  // Remember the photos in use before the change, so any that get replaced or
  // removed can be deleted from Storage once the save has succeeded.
  const photosChanging = patch.image !== undefined || patch.gallery !== undefined;
  const before = photosChanging ? await findAdminProduct(id) : null;

  const { data: row, error } = await supabaseAdmin()
    .from(TABLE)
    .update(update)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!row) return null;

  if (patch.clubIds !== undefined) await replaceClubs(id, patch.clubIds);
  if (patch.stockQty !== undefined) {
    const current = (await findAdminProduct(id))?.stockQty ?? null;
    if (current !== patch.stockQty) await setStock(id, patch.stockQty, patch.stockNote ?? "Contagem");
  }
  if (patch.gallery !== undefined) await replaceGallery(id, patch.gallery);

  if (before) await cleanUpPhotos([before.image, ...before.gallery]);
  return findAdminProduct(id);
}

// ---------------------------------------------------------------------------
// Stock by hand — always through the database function, which logs it
// ---------------------------------------------------------------------------

// Thrown when a removal would take stock below zero.
export class NegativeStockError extends Error {
  constructor(public current: number) {
    super("Stock cannot go below zero (now " + current + ").");
    this.name = "NegativeStockError";
  }
}

async function changeStock(
  productId: string,
  args: { delta?: number; set?: number | null },
  note: string | null
): Promise<number | null> {
  const isSet = "set" in args;
  const { data, error } = await supabaseAdmin().rpc("mde_change_stock", {
    p_product_id: productId,
    p_delta: args.delta ?? 0,
    p_is_set: isSet,
    p_set: isSet ? args.set ?? null : null,
    p_note: note ?? "",
  });
  if (error) {
    const neg = /MDE_NEGATIVE_STOCK:(\d+)/.exec(error.message ?? "");
    if (neg) throw new NegativeStockError(Number(neg[1]));
    throw error;
  }
  return (data as number | null) ?? null;
}

// A stock-take: the count is now exactly this (null = stop tracking).
export function setStock(productId: string, qty: number | null, note: string | null) {
  return changeStock(productId, { set: qty }, note);
}

// Add (positive) or remove (negative) units: breakage, a gift, a find.
export function adjustStock(productId: string, delta: number, note: string | null) {
  return changeStock(productId, { delta }, note);
}

export async function listStockMovements(productId: string, limit = 30) {
  const { data, error } = await supabaseAdmin()
    .from("stock_movements")
    .select("id, product_id, delta, stock_after, reason, purchase_id, note, created_at")
    .eq("product_id", productId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data as {
    id: string; product_id: string; delta: number; stock_after: number | null;
    reason: "receipt" | "adjustment" | "count"; purchase_id: string | null; note: string | null; created_at: string;
  }[]).map((r) => ({
    id: r.id,
    productId: r.product_id,
    delta: r.delta,
    stockAfter: r.stock_after,
    reason: r.reason,
    purchaseId: r.purchase_id,
    note: r.note,
    createdAt: r.created_at,
  }));
}

export async function deleteProduct(id: string): Promise<void> {
  const before = await findAdminProduct(id);

  // Gallery and club rows go with the product (on delete cascade); the photo
  // files do not, so they are cleaned up explicitly afterwards.
  const { error } = await supabaseAdmin().from(TABLE).delete().eq("id", id);
  if (error) throw error;

  if (before) await cleanUpPhotos([before.image, ...before.gallery]);
}
