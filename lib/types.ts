// Shared domain types and pure helpers. This module has no server-only imports
// (no Supabase, no nodemailer), so client components can import it freely.
// The database access layers live in lib/db/ and are server-only.

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

// A club type the items are made for: Desbravadores, Aventureiros,
// Embaixadores. The top level of the storefront menu. Managed from /admin.
export interface Club {
  id: string;
  name: string;
  slug: string | null;
  active: boolean;
  sortOrder: number;
}

// One node of the catalog tree (Especialidades > Estudo da natureza). The tree
// is shared by every club; a club's menu shows only the categories that have
// products for that club. Helpers for walking it live in lib/catalog.ts.
export interface Category {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  active: boolean;
  sortOrder: number;
}

// PUBLIC product shape. This is what gets serialised into the page and sent to
// the browser, so it deliberately carries no supplier cost and no packing
// weight — see AdminProduct below.
export interface Product {
  id: string;
  name: string;
  slug: string | null; // URL segment; falls back to id when absent
  description: string | null;
  categoryId: string | null;
  clubIds: string[]; // every club this is for; empty = not filed under a club
  price: number; // sale price, whole CVE
  compareAtPrice: number | null; // "was" price, shown struck through when > price
  badge: string | null; // short card label, e.g. "Mais vendido"
  image: string | null; // MAIN photo — cards, cart, emails, social previews
  size: string | null; // e.g. "25 mm"
  finish: string | null; // enamel / plating, e.g. "Soft enamel, gold"
  active: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

// The struck-through price, or null when there is no real discount to show.
export function wasPrice(p: Pick<Product, "price" | "compareAtPrice">): number | null {
  return p.compareAtPrice !== null && p.compareAtPrice > p.price ? p.compareAtPrice : null;
}

// Whole-percent discount for the "-30%" tag, or null.
export function discountPercent(p: Pick<Product, "price" | "compareAtPrice">): number | null {
  const was = wasPrice(p);
  if (was === null) return null;
  const pct = Math.round((1 - p.price / was) * 100);
  return pct > 0 ? pct : null;
}

// Suggestions for the badge field in admin. Any short text is allowed.
export const BADGE_SUGGESTIONS = ["Mais vendido", "Novo", "Promoção", "Edição limitada", "Últimas unidades"];
export const MAX_BADGE_LENGTH = 24;

// A single product page: the public shape plus its extra photos. The gallery
// is only loaded where it is shown, so catalog grids stay light.
export interface ProductDetail extends Product {
  gallery: string[]; // extra photo URLs, in display order (main excluded)
}

// ADMIN product shape: everything public plus the commercially sensitive
// fields. Only ever returned by the admin API routes, which are behind the
// session cookie. Never pass one of these to a public page.
export interface AdminProduct extends ProductDetail {
  costUsd50: number | null; // supplier unit cost at 50 pcs, USD
  costUsd100: number | null; // supplier unit cost at 100 pcs, USD
  pkgWeightG: number | null; // packed weight, grams
}

// Most extra photos a product may have. Enforced by the admin API.
export const MAX_GALLERY_IMAGES = 12;

// Validates a gallery sent to the admin API. Returns the cleaned list, or null
// when the input is not acceptable (wrong shape, too many, or a value that is
// not an http(s) URL or a site-relative path). Duplicates are dropped.
export function parseGallery(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const urls = Array.from(
    new Set(value.map((v) => (typeof v === "string" ? v.trim() : "")))
  );
  if (urls.length > MAX_GALLERY_IMAGES) return null;
  const valid = urls.every((u) => /^https?:\/\//i.test(u) || u.startsWith("/"));
  return valid ? urls : null;
}

// The URL segment for a product. Older rows may have no slug, so the id is the
// fallback — /produtos/[slug] accepts either.
export function productHref(p: Pick<Product, "id" | "slug">): string {
  return `/produtos/${p.slug || p.id}`;
}

// Lowercase and strip accents, so "Insígnia" and "insignia" compare equal.
// Matches the products.search_text column (migration 006).
export function foldText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

// "Mãos ajudadoras" -> "maos-ajudadoras". Accents are stripped via NFD so the
// slug stays URL-safe without pulling in a dependency.
export function slugify(input: string): string {
  return foldText(input)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function productMap(list: Product[]): Record<string, Product> {
  return Object.fromEntries(list.map((p) => [p.id, p]));
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

// An order line stores the product id plus a snapshot of the name and unit
// price at the time of ordering, so the order stays accurate even if the
// product is later edited, hidden, or removed from the catalog.
export interface OrderItem {
  pinId: string; // product id
  name?: string; // snapshot of product name
  price?: number; // snapshot of unit price (CVE)
  qty: number;
}

// 'pending'   — the customer can still change it themselves
// 'confirmed' — the admin approved it; the customer view becomes read-only
// 'cancelled' — closed without being fulfilled
export type OrderStatus = "pending" | "confirmed" | "cancelled";

export interface Order {
  code: string; // human-friendly order code, e.g. MDE-7F3A
  name?: string; // optional person label
  club?: string; // optional club label
  email: string;
  phone: string;
  items: OrderItem[];
  status: OrderStatus;
  confirmedAt?: string; // ISO, set when the admin confirms
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

export const ORDER_STATUSES: { value: OrderStatus; label: string }[] = [
  { value: "pending", label: "Pendente" },
  { value: "confirmed", label: "Confirmado" },
  { value: "cancelled", label: "Cancelado" },
];

export const ORDER_STATUS_LABEL: Record<string, string> = Object.fromEntries(
  ORDER_STATUSES.map((s) => [s.value, s.label])
);

export const ORDER_STATUS_BADGE: Record<string, string> = {
  pending: "bg-secondary-container text-on-secondary-container",
  confirmed: "bg-primary-container text-on-primary-container",
  cancelled: "bg-error-container text-on-error-container",
};

// The single rule behind the whole edit lock: a customer may change an order
// only while it is still pending. Enforced server-side in lib/db/orders.ts —
// the UI uses this only to decide what to render.
export function isCustomerEditable(order: Pick<Order, "status">): boolean {
  return order.status === "pending";
}

export function orderTotal(order: Pick<Order, "items">): number {
  return order.items.reduce((sum, it) => sum + (it.price ?? 0) * it.qty, 0);
}

export function orderCount(order: Pick<Order, "items">): number {
  return order.items.reduce((sum, it) => sum + it.qty, 0);
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

// Cape Verdean escudo (CVE). Whole escudos, "." thousands separator, e.g.
// "1.500 CVE".
export function formatCVE(value: number): string {
  return `${Math.round(value).toLocaleString("pt-PT")} CVE`;
}

// Generic placeholder shown when a product has no image (or it fails to load).
export const FALLBACK_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(
  `
<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="#eeeef0"/>
  <circle cx="200" cy="180" r="110" fill="#c4c6cf"/>
  <circle cx="200" cy="180" r="110" fill="none" stroke="#74777f" stroke-width="3" stroke-dasharray="6 10"/>
  <rect x="175" y="290" width="50" height="64" rx="6" fill="#aeb0b6"/>
  <text x="200" y="188" font-family="Arial, sans-serif" font-size="28" font-weight="700"
        fill="#002D72" text-anchor="middle" dominant-baseline="middle">PIN</text>
</svg>`.trim()
)}`;
