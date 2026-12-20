import "server-only";

// Everything the admin dashboard needs, loaded once and run through
// lib/finance.ts. Shared by the finance, stock and summary routes.

import { listBatches } from "./db/batches";
import { listAllOrders } from "./db/orders";
import { listProductsAdmin } from "./db/products";
import { listPurchases } from "./db/purchases";
import { getSettings } from "./db/settings";
import {
  attributeSales,
  bestSellers,
  latestLandedCost,
  monthlySeries,
  overview,
  purchaseStats,
  stockRows,
} from "./finance";
import { isAwaitingPayment } from "./types";

export type Period = "30" | "90" | "365" | "all";

export function parsePeriod(value: string | null): Period {
  return value === "30" || value === "90" || value === "365" || value === "all" ? value : "30";
}

function periodStart(period: Period, now = new Date()): Date | null {
  return period === "all" ? null : new Date(now.getTime() - Number(period) * 864e5);
}

export async function loadAdminData() {
  const [orders, purchases, products, settings, batches] = await Promise.all([
    listAllOrders(),
    listPurchases(),
    listProductsAdmin(),
    getSettings(),
    listBatches(),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const weightOf = (id: string | null) => (id ? byId.get(id)?.pkgWeightG ?? null : null);
  return { orders, purchases, products, byId, weightOf, inventory: settings.inventory, batches };
}

export async function financeReport(period: Period) {
  const d = await loadAdminData();
  const from = periodStart(period);
  const { pieces, costs } = attributeSales(d.orders, d.purchases, d.weightOf);
  const stock = stockRows(d.products, d.orders, d.purchases, d.inventory, d.weightOf);
  return {
    period,
    overview: overview(d.orders, pieces, d.products, latestLandedCost(d.purchases, d.weightOf), from),
    months: monthlySeries(pieces, 12),
    bestSellers: bestSellers(d.orders, d.byId, from),
    purchases: purchaseStats(d.purchases, pieces, costs, d.byId, d.weightOf),
    stock,
    inventory: d.inventory,
  };
}

// The numbers on the admin navigation: what needs attention.
export async function adminSummary() {
  const d = await loadAdminData();
  const live = d.orders.filter((o) => o.status !== "cancelled");
  return {
    pendingOrders: live.filter((o) => o.status === "pending").length,
    awaitingPayment: live.filter(isAwaitingPayment).length,
    proofsToCheck: live.filter((o) => o.proofUploadedAt && !o.paidAt).length,
    toShip: live.filter((o) => o.paidAt && (o.status === "pending" || o.status === "confirmed")).length,
    lowStock: stockRows(d.products, d.orders, d.purchases, d.inventory, d.weightOf).filter((r) => r.low).length,
  };
}
