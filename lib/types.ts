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
  stockQty: number | null; // available to sell; null = stock not tracked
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
  lowStockThreshold: number | null; // alert at or below this; null = shop default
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
// Pre-sale batches
// ---------------------------------------------------------------------------

// collecting -> ordered (sent to the supplier) -> arrived; or cancelled.
export type BatchStage = "collecting" | "ordered" | "arrived" | "cancelled";

export const BATCH_STAGES: { value: BatchStage; label: string }[] = [
  { value: "collecting", label: "A receber pedidos" },
  { value: "ordered", label: "Encomendado ao fornecedor" },
  { value: "arrived", label: "Chegou" },
  { value: "cancelled", label: "Cancelado" },
];

export interface Batch {
  id: string;
  name: string;
  description: string | null;
  opensAt: string; // ISO
  closesAt: string; // ISO
  expectedArrival: string | null; // YYYY-MM-DD, approximate
  stage: BatchStage;
}

export interface BatchProduct {
  productId: string;
  maxQty: number | null; // cap for the batch; null = no cap
  reservedQty: number; // units ordered so far — what to order from the supplier
}

export interface AdminBatch extends Batch {
  products: BatchProduct[];
}

// A batch taking orders right now, as the storefront sees it.
export interface OpenBatch extends Batch {
  /** productId -> units still available in the batch; null = no cap. */
  room: Record<string, number | null>;
}

// Same rule as the database (mde_allocate_items).
export function isBatchOpen(b: Pick<Batch, "stage" | "opensAt" | "closesAt">, now = Date.now()): boolean {
  return (
    b.stage === "collecting" &&
    now >= new Date(b.opensAt).getTime() &&
    now < new Date(b.closesAt).getTime()
  );
}

// ---------------------------------------------------------------------------
// Delivery and payment settings
// ---------------------------------------------------------------------------

// The inhabited islands, in the order customers expect to see them.
export const ISLANDS = [
  "Santiago",
  "São Vicente",
  "Sal",
  "Boa Vista",
  "Fogo",
  "Santo Antão",
  "São Nicolau",
  "Maio",
  "Brava",
] as const;

export interface ShippingOption {
  id: string;
  island: string;
  method: "delivery" | "pickup";
  label: string; // "Entrega ao domicílio", "Levantar na loja (Plateau)"
  price: number | null; // CVE; null = to be agreed
  note: string | null; // "2 a 4 dias úteis"
  active: boolean;
  sortOrder: number;
}

// Where the customer sends the money. Every field is optional: the shop says
// "we will send you the details" until the admin fills them in.
export interface BankDetails {
  bankName?: string;
  holder?: string;
  nib?: string;
  iban?: string;
  swift?: string;
  instructions?: string;
}

export interface ContactDetails {
  whatsapp?: string; // CV number, shown as a WhatsApp link
  email?: string;
  pickupAddress?: string;
  instagram?: string; // full URL
  facebook?: string; // full URL
  legalName?: string; // shown in the footer, e.g. "Mundo de Emblemas, Lda."
  nif?: string; // tax number, shown in the footer when set
}

// wa.me link for the shop's WhatsApp, or null when none is set. Accepts the
// number in any of the usual forms (+238 991 23 45, 9912345, 002389912345).
export function whatsappHref(number: string | undefined, text?: string): string | null {
  let digits = (number ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 7) digits = "238" + digits;
  return "https://wa.me/" + digits + (text ? "?text=" + encodeURIComponent(text) : "");
}

// ---------------------------------------------------------------------------
// The home page ("Montra"), arranged from /admin
// ---------------------------------------------------------------------------

//   club     — products for one club (ref = club id)
//   category — one category and its subcategories (ref = category id)
//   new      — newest products
//   sale     — products with an old price struck through
//   preorder — products in an open pre-sale
//   products — a hand-picked list (productIds)
export type HomeSectionKind = "club" | "category" | "new" | "sale" | "preorder" | "products";

export interface HomeSection {
  id: string;
  kind: HomeSectionKind;
  ref?: string;
  productIds?: string[];
  title?: string; // overrides the automatic title
  limit: number;
}

export interface HomeSettings {
  heroTitle?: string;
  heroText?: string;
  /** The scrolling messages at the top of the shop; unset = the defaults. */
  announcements?: string[];
  heroImage?: string; // Storage URL of a background photo
  /** Unset = the automatic layout (a row per club, then per category). */
  sections?: HomeSection[];
}

// One picture in the slideshow at the top of the home page (/admin → Banners).
export interface BannerSlide {
  id: string;
  image: string; // Storage URL, or a file in /public
  alt: string;
  href?: string; // a page of the shop or an https:// link; absent = not clickable
  active: boolean;
}

export const MAX_BANNERS = 10;

export const HOME_SECTION_KINDS: { value: HomeSectionKind; label: string }[] = [
  { value: "club", label: "Um clube" },
  { value: "category", label: "Uma categoria" },
  { value: "new", label: "Novidades" },
  { value: "sale", label: "Promoções" },
  { value: "preorder", label: "Pré-venda" },
  { value: "products", label: "Produtos escolhidos" },
];

export const MAX_HOME_SECTIONS = 12;
export const MAX_SECTION_ITEMS = 18;

// ---------------------------------------------------------------------------
// Help pages (/ajuda/<key>)
// ---------------------------------------------------------------------------

// "envios" and "pagamentos" are built from the shop's real settings and
// always exist; their text is an optional introduction. The others exist only
// once the admin has written them — the shop never publishes a policy it was
// not given.
export const HELP_PAGES = [
  { key: "envios", title: "Envios e entregas", generated: true },
  { key: "pagamentos", title: "Pagamentos", generated: true },
  { key: "trocas", title: "Trocas e devoluções", generated: false },
  { key: "privacidade", title: "Privacidade", generated: false },
  { key: "sobre", title: "Sobre nós", generated: false },
] as const;

export type HelpPageKey = (typeof HELP_PAGES)[number]["key"];
export type PagesContent = Partial<Record<HelpPageKey, string>>;

export function helpHref(key: HelpPageKey): string {
  return "/ajuda/" + key;
}

// ---------------------------------------------------------------------------
// Inventory and purchases (admin only)
// ---------------------------------------------------------------------------

export interface InventorySettings {
  lowStockDefault: number; // alert threshold for products without their own
  coverDays: number; // the buy list suggests enough to sell for this long
}

export const DEFAULT_INVENTORY: InventorySettings = { lowStockDefault: 5, coverDays: 60 };

export type PurchaseStatus = "draft" | "ordered" | "received" | "cancelled";
export type PurchaseCurrency = "USD" | "EUR" | "CVE" | "CNY";
export type CostAllocation = "value" | "quantity" | "weight";

export const PURCHASE_STATUSES: { value: PurchaseStatus; label: string }[] = [
  { value: "draft", label: "Rascunho" },
  { value: "ordered", label: "Encomendada" },
  { value: "received", label: "Recebida" },
  { value: "cancelled", label: "Cancelada" },
];

export const COST_ALLOCATIONS: { value: CostAllocation; label: string; hint: string }[] = [
  { value: "value", label: "Pelo valor", hint: "Produtos mais caros carregam mais custos extra" },
  { value: "quantity", label: "Pela quantidade", hint: "Cada unidade carrega a mesma parte" },
  { value: "weight", label: "Pelo peso", hint: "Usa o peso embalado de cada produto" },
];

export interface PurchaseLine {
  id: string;
  productId: string | null;
  productName: string;
  qty: number;
  unitCost: number; // in the purchase currency
  qtyToStock: number | null; // set when received
}

export interface PurchaseCost {
  id: string;
  label: string;
  amountCve: number;
}

export interface Purchase {
  id: string;
  reference: string;
  supplier: string | null;
  batchId: string | null;
  currency: PurchaseCurrency;
  exchangeRate: number; // CVE per 1 unit of currency
  allocation: CostAllocation;
  status: PurchaseStatus;
  orderedAt: string | null; // YYYY-MM-DD
  receivedAt: string | null; // ISO
  notes: string | null;
  lines: PurchaseLine[];
  costs: PurchaseCost[];
  createdAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  delta: number;
  stockAfter: number | null;
  reason: "receipt" | "adjustment" | "count";
  purchaseId: string | null;
  note: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Order channels (manual orders)
// ---------------------------------------------------------------------------

export type OrderChannel = "site" | "phone" | "whatsapp" | "in_person" | "other";
export type PaymentMethod = "transfer" | "cash" | "other";

export const ORDER_CHANNELS: { value: OrderChannel; label: string; icon: string }[] = [
  { value: "site", label: "Site", icon: "language" },
  { value: "phone", label: "Telefone", icon: "call" },
  { value: "whatsapp", label: "WhatsApp", icon: "chat" },
  { value: "in_person", label: "Presencial", icon: "storefront" },
  { value: "other", label: "Outro", icon: "more_horiz" },
];

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "transfer", label: "Transferência" },
  { value: "cash", label: "Dinheiro" },
  { value: "other", label: "Outro" },
];

export function hasBankDetails(b: BankDetails | null | undefined): boolean {
  return Boolean(b && (b.nib || b.iban));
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
  // Where the line is filled from — decided by the database when the order is
  // placed or edited (migration 007). Absent on orders from before stock.
  source?: "stock" | "batch" | "untracked";
  batchId?: string;
  batchName?: string; // snapshot, for display
}

// 'pending'   — the customer can still change it themselves
// 'confirmed' — the admin approved it; the customer view becomes read-only
// 'shipped'   — sent, or ready to collect (pickup)
// 'delivered' — in the customer's hands
// 'cancelled' — closed without being fulfilled
// Payment is tracked separately (paidAt), since a pre-sale order can be paid
// long before it ships.
export type OrderStatus = "pending" | "confirmed" | "shipped" | "delivered" | "cancelled";

export type ShippingMethod = "delivery" | "pickup";

export interface Order {
  code: string; // human-friendly order code, e.g. MDE-7F3A
  name?: string; // optional person label
  club?: string; // optional club label
  email: string;
  phone: string;
  items: OrderItem[];
  status: OrderStatus;
  confirmedAt?: string; // ISO, set when the admin confirms
  paymentDueAt?: string; // ISO; unpaid after this, the order is cancelled
  paidAt?: string; // ISO, set when the admin records the transfer
  cancelReason?: "expired" | "admin";
  channel?: OrderChannel; // where the order came from; "site" unless entered by the admin
  paymentMethod?: PaymentMethod;
  // Delivery, as chosen at checkout (snapshots — an order outlives its option)
  island?: string;
  shippingMethod?: ShippingMethod;
  shippingLabel?: string;
  shippingPrice?: number | null; // CVE; null = to be agreed with the customer
  address?: string;
  notes?: string;
  proofUploadedAt?: string; // ISO; the customer sent a proof of transfer
  shippedAt?: string; // ISO
  deliveredAt?: string; // ISO
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

// Days a customer has to pay before an order is cancelled and its stock
// released. Counted from when the order is placed.
export const PAYMENT_DAYS = 5;

// Still holding stock and waiting for money: the orders the deadline applies to.
export function isAwaitingPayment(order: Pick<Order, "status" | "paidAt">): boolean {
  return (order.status === "pending" || order.status === "confirmed") && !order.paidAt;
}

export const ORDER_STATUSES: { value: OrderStatus; label: string }[] = [
  { value: "pending", label: "Pendente" },
  { value: "confirmed", label: "Confirmado" },
  { value: "shipped", label: "Enviado" },
  { value: "delivered", label: "Entregue" },
  { value: "cancelled", label: "Cancelado" },
];

// "Enviado" reads wrong for an order the customer collects.
export function orderStatusLabel(order: Pick<Order, "status" | "shippingMethod" | "cancelReason">): string {
  if (order.status === "shipped" && order.shippingMethod === "pickup") return "Pronto para levantar";
  if (order.status === "cancelled" && order.cancelReason === "expired") return "Expirado";
  return ORDER_STATUS_LABEL[order.status] ?? order.status;
}

export const ORDER_STATUS_LABEL: Record<string, string> = Object.fromEntries(
  ORDER_STATUSES.map((s) => [s.value, s.label])
);

export const ORDER_STATUS_BADGE: Record<string, string> = {
  pending: "bg-secondary-container text-on-secondary-container",
  confirmed: "bg-primary-container text-on-primary-container",
  shipped: "bg-primary text-on-primary",
  delivered: "bg-inverse-surface text-inverse-on-surface",
  cancelled: "bg-error-container text-on-error-container",
};

// The single rule behind the whole edit lock: a customer may change an order
// only while it is still pending, and not once they have sent the money (the
// amount would no longer match). Enforced in the database — the UI uses this
// only to decide what to render.
export function isCustomerEditable(
  order: Pick<Order, "status" | "proofUploadedAt" | "paidAt">
): boolean {
  return order.status === "pending" && !order.proofUploadedAt && !order.paidAt;
}

// The products alone.
export function orderSubtotal(order: Pick<Order, "items">): number {
  return order.items.reduce((sum, it) => sum + (it.price ?? 0) * it.qty, 0);
}

// What the customer pays: products plus shipping (when the price is known).
export function orderTotal(order: Pick<Order, "items" | "shippingPrice">): number {
  return orderSubtotal(order) + (order.shippingPrice ?? 0);
}

// A receipt exists while the order is marked paid. Not for a cancelled order,
// whose money may have been returned.
export function hasReceipt<T extends Pick<Order, "status" | "paidAt">>(order: T): order is T & { paidAt: string } {
  return Boolean(order.paidAt) && order.status !== "cancelled";
}

// Orders from the site are always paid by transfer; one entered by the admin
// may have no method recorded, and then the receipt does not guess.
export function receiptPaymentLabel(order: Pick<Order, "channel" | "paymentMethod">): string | null {
  const method = order.paymentMethod ?? ((order.channel ?? "site") === "site" ? "transfer" : null);
  return PAYMENT_METHODS.find((m) => m.value === method)?.label ?? null;
}

// The receipt page. Customers need the order's token; an admin session does not.
export function receiptHref(code: string, token?: string): string {
  return "/recibo/" + encodeURIComponent(code) + (token ? "?token=" + encodeURIComponent(token) : "");
}

export function orderCount(order: Pick<Order, "items">): number {
  return order.items.reduce((sum, it) => sum + it.qty, 0);
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

// Cabo Verde time, so a deadline reads the same on the server and in the
// browser whatever the machine's own time zone.
const TIME_ZONE = "Atlantic/Cape_Verde";

// "20/12/2026, 18:30"
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-PT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  });
}

// "março de 2027" — for approximate arrival dates.
export function formatMonth(isoDate: string): string {
  const d = new Date(isoDate + "T12:00:00Z");
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("pt-PT", { month: "long", year: "numeric", timeZone: TIME_ZONE });
}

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
