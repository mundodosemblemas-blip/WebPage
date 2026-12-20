// Stock and money, worked out from purchases and orders. Pure functions: the
// admin finance API feeds them everything and returns the result. Nothing here
// is ever sent to a public page.
//
// LANDED COST — what one unit really cost, in CVE:
//   unit price × the purchase's exchange rate
//   + its share of the purchase's extra costs (shipping, customs, fees),
//     spread by value, by quantity or by packed weight.
//
// WHICH PURCHASE A SALE CAME FROM — so each sale carries a real cost:
//   - a pre-sale line comes from the purchase linked to that pre-sale;
//   - any other line comes from received stock, oldest purchase first (FIFO),
//     but only from purchases received before the order was placed: stock
//     sold earlier came from what was on the shelf before, not from them.
//   Units no purchase covers (sold before purchases were recorded) have no
//   known cost: counted and shown, but left out of the margin.
//
// A sale counts as SOLD once the order is paid; until then it is RESERVED.
// Cancelled orders do not count at all.

import {
  orderTotal,
  type AdminProduct,
  type CostAllocation,
  type InventorySettings,
  type Order,
  type Purchase,
} from "./types";

// ---------------------------------------------------------------------------
// Landed cost
// ---------------------------------------------------------------------------

export interface LineCost {
  lineId: string;
  baseCve: number; // unit price × rate × qty
  extrasCve: number; // its share of the extra costs
  landedUnitCve: number; // (base + extras) / qty
}

export function purchaseExtras(p: Purchase): number {
  return p.costs.reduce((s, c) => s + c.amountCve, 0);
}

export function landedCosts(p: Purchase, weightOf: (productId: string | null) => number | null): LineCost[] {
  const extras = purchaseExtras(p);
  const base = p.lines.map((l) => l.unitCost * p.exchangeRate * l.qty);

  const shareBy = (method: CostAllocation): number[] => {
    if (method === "value") return base;
    if (method === "weight") {
      const w = p.lines.map((l) => (weightOf(l.productId) ?? 0) * l.qty);
      if (w.some((x) => x > 0)) return w;
    }
    return p.lines.map((l) => l.qty); // quantity, and the fallback when weights are missing
  };
  let shares = shareBy(p.allocation);
  // All values zero (free samples?): spread by quantity instead of dividing by zero.
  if (shares.reduce((a, b) => a + b, 0) === 0) shares = p.lines.map((l) => l.qty);
  const totalShare = shares.reduce((a, b) => a + b, 0) || 1;

  return p.lines.map((l, i) => {
    const extrasCve = extras * (shares[i] / totalShare);
    return {
      lineId: l.id,
      baseCve: base[i],
      extrasCve,
      landedUnitCve: (base[i] + extrasCve) / l.qty,
    };
  });
}

// ---------------------------------------------------------------------------
// Sales → purchases
// ---------------------------------------------------------------------------

export interface SalePiece {
  orderCode: string;
  productId: string;
  qty: number;
  unitPrice: number;
  paid: boolean;
  date: string; // paid date when paid, else when ordered
  purchaseId: string | null; // null = no purchase covers it (cost unknown)
  lineId: string | null;
  unitCost: number | null;
}

interface Pool {
  purchaseId: string;
  lineId: string;
  left: number;
  unitCost: number;
  receivedAt: string | null; // stock pools only: not usable by earlier orders
}

export function attributeSales(
  orders: Order[],
  purchases: Purchase[],
  weightOf: (productId: string | null) => number | null
): { pieces: SalePiece[]; costs: Map<string, LineCost> } {
  const costs = new Map<string, LineCost>();
  const batchPools = new Map<string, Pool[]>(); // batchId|productId
  const stockPools = new Map<string, Pool[]>(); // productId, oldest first

  const received = purchases
    .filter((p) => p.status !== "cancelled" && p.status !== "draft")
    .sort((a, b) => (a.receivedAt ?? a.createdAt).localeCompare(b.receivedAt ?? b.createdAt));

  for (const p of received) {
    const lc = landedCosts(p, weightOf);
    p.lines.forEach((l, i) => {
      costs.set(l.id, lc[i]);
      if (!l.productId) return;
      const toStock = p.status === "received" ? l.qtyToStock ?? (p.batchId ? 0 : l.qty) : 0;
      const forBatch = p.batchId ? l.qty - toStock : 0;
      if (p.batchId && forBatch > 0) {
        const key = p.batchId + "|" + l.productId;
        batchPools.set(key, [...(batchPools.get(key) ?? []), { purchaseId: p.id, lineId: l.id, left: forBatch, unitCost: lc[i].landedUnitCve, receivedAt: null }]);
      }
      if (toStock > 0) {
        stockPools.set(l.productId, [
          ...(stockPools.get(l.productId) ?? []),
          { purchaseId: p.id, lineId: l.id, left: toStock, unitCost: lc[i].landedUnitCve, receivedAt: p.receivedAt },
        ]);
      }
    });
  }

  const pieces: SalePiece[] = [];
  const live = orders
    .filter((o) => o.status !== "cancelled")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const o of live) {
    const paid = Boolean(o.paidAt);
    const date = o.paidAt ?? o.createdAt;
    for (const it of o.items) {
      let need = it.qty;
      const base = { orderCode: o.code, productId: it.pinId, unitPrice: it.price ?? 0, paid, date };
      const pools =
        it.source === "batch" && it.batchId
          ? batchPools.get(it.batchId + "|" + it.pinId) ?? []
          : stockPools.get(it.pinId) ?? [];
      for (const pool of pools) {
        if (need === 0) break;
        if (pool.left === 0) continue;
        if (pool.receivedAt && pool.receivedAt > o.createdAt) continue; // arrived after this order
        const take = Math.min(need, pool.left);
        pool.left -= take;
        need -= take;
        pieces.push({ ...base, qty: take, purchaseId: pool.purchaseId, lineId: pool.lineId, unitCost: pool.unitCost });
      }
      if (need > 0) pieces.push({ ...base, qty: need, purchaseId: null, lineId: null, unitCost: null });
    }
  }
  return { pieces, costs };
}

// ---------------------------------------------------------------------------
// Per purchase: actual and projected
// ---------------------------------------------------------------------------

export interface PurchaseLineStats {
  lineId: string;
  productId: string | null;
  productName: string;
  qty: number;
  landedUnitCve: number;
  costCve: number;
  currentPrice: number | null; // today's sale price; null = product deleted
  unitMarginCve: number | null;
  soldQty: number;
  soldRevenue: number;
  reservedQty: number;
  reservedRevenue: number;
  remainingQty: number;
}

export interface PurchaseStats {
  purchaseId: string;
  units: number;
  goodsCve: number;
  extrasCve: number;
  costCve: number; // goods + extras
  soldQty: number;
  soldRevenue: number;
  soldCost: number;
  realizedProfit: number; // sold revenue − cost of the units sold
  reservedQty: number;
  reservedRevenue: number;
  remainingQty: number;
  projectedRevenue: number; // sold + reserved + remaining at today's price
  projectedProfit: number;
  projectedMargin: number | null; // projectedProfit / projectedRevenue
  recovered: number; // sold revenue / total cost (1 = paid for itself)
  lines: PurchaseLineStats[];
}

export function purchaseStats(
  purchases: Purchase[],
  pieces: SalePiece[],
  costs: Map<string, LineCost>,
  products: Map<string, AdminProduct>,
  weightOf: (productId: string | null) => number | null
): PurchaseStats[] {
  return purchases.map((p) => {
    const lc = new Map(landedCosts(p, weightOf).map((c) => [c.lineId, c]));
    const lines: PurchaseLineStats[] = p.lines.map((l) => {
      const c = costs.get(l.id) ?? lc.get(l.id)!;
      const mine = pieces.filter((x) => x.lineId === l.id);
      const soldQty = mine.filter((x) => x.paid).reduce((s, x) => s + x.qty, 0);
      const soldRevenue = mine.filter((x) => x.paid).reduce((s, x) => s + x.qty * x.unitPrice, 0);
      const reservedQty = mine.filter((x) => !x.paid).reduce((s, x) => s + x.qty, 0);
      const reservedRevenue = mine.filter((x) => !x.paid).reduce((s, x) => s + x.qty * x.unitPrice, 0);
      const product = l.productId ? products.get(l.productId) : undefined;
      const currentPrice = product ? product.price : null;
      return {
        lineId: l.id,
        productId: l.productId,
        productName: product?.name ?? l.productName,
        qty: l.qty,
        landedUnitCve: c.landedUnitCve,
        costCve: c.baseCve + c.extrasCve,
        currentPrice,
        unitMarginCve: currentPrice === null ? null : currentPrice - c.landedUnitCve,
        soldQty,
        soldRevenue,
        reservedQty,
        reservedRevenue,
        remainingQty: Math.max(0, l.qty - soldQty - reservedQty),
      };
    });

    const sum = (f: (l: PurchaseLineStats) => number) => lines.reduce((s, l) => s + f(l), 0);
    const costCve = sum((l) => l.costCve);
    const soldCost = sum((l) => l.soldQty * l.landedUnitCve);
    const soldRevenue = sum((l) => l.soldRevenue);
    const projectedRevenue = sum((l) => l.soldRevenue + l.reservedRevenue + l.remainingQty * (l.currentPrice ?? 0));
    const extrasCve = purchaseExtras(p);
    return {
      purchaseId: p.id,
      units: sum((l) => l.qty),
      goodsCve: costCve - extrasCve,
      extrasCve,
      costCve,
      soldQty: sum((l) => l.soldQty),
      soldRevenue,
      soldCost,
      realizedProfit: soldRevenue - soldCost,
      reservedQty: sum((l) => l.reservedQty),
      reservedRevenue: sum((l) => l.reservedRevenue),
      remainingQty: sum((l) => l.remainingQty),
      projectedRevenue,
      projectedProfit: projectedRevenue - costCve,
      projectedMargin: projectedRevenue > 0 ? (projectedRevenue - costCve) / projectedRevenue : null,
      recovered: costCve > 0 ? soldRevenue / costCve : 0,
      lines,
    };
  });
}

// ---------------------------------------------------------------------------
// The dashboard: a period's money, month by month, best sellers
// ---------------------------------------------------------------------------

export interface Overview {
  revenue: number; // products, paid in the period
  shippingRevenue: number; // shipping charged on orders paid in the period
  cogs: number; // landed cost of the units sold with a known cost
  grossProfit: number; // revenue (known-cost units) − cogs
  margin: number | null;
  unknownCostUnits: number;
  unknownCostRevenue: number;
  paidOrders: number;
  placedOrders: number; // not cancelled, placed in the period
  averageOrder: number | null; // paid orders' total / count
  awaitingPayment: number; // money in orders still waiting (any date)
  awaitingOrders: number;
  stockValueCve: number; // tracked stock × its latest landed cost
  stockUnits: number;
  stockUnitsUncosted: number;
}

export interface MonthPoint {
  month: string; // YYYY-MM
  revenue: number;
  cogs: number;
  profit: number;
}

export interface BestSeller {
  productId: string;
  name: string;
  units: number;
  revenue: number;
}

const inPeriod = (iso: string, from: Date | null) => !from || new Date(iso) >= from;

export function overview(
  orders: Order[],
  pieces: SalePiece[],
  products: AdminProduct[],
  latestCost: Map<string, number>,
  from: Date | null
): Overview {
  const paidPieces = pieces.filter((p) => p.paid && inPeriod(p.date, from));
  const known = paidPieces.filter((p) => p.unitCost !== null);
  const unknown = paidPieces.filter((p) => p.unitCost === null);
  const revenue = paidPieces.reduce((s, p) => s + p.qty * p.unitPrice, 0);
  const knownRevenue = known.reduce((s, p) => s + p.qty * p.unitPrice, 0);
  const cogs = known.reduce((s, p) => s + p.qty * (p.unitCost as number), 0);

  const live = orders.filter((o) => o.status !== "cancelled");
  const paidOrders = live.filter((o) => o.paidAt && inPeriod(o.paidAt, from));
  const awaiting = live.filter((o) => !o.paidAt && (o.status === "pending" || o.status === "confirmed"));

  let stockValueCve = 0;
  let stockUnits = 0;
  let stockUnitsUncosted = 0;
  for (const p of products) {
    if (p.stockQty === null || p.stockQty <= 0) continue;
    stockUnits += p.stockQty;
    const c = latestCost.get(p.id);
    if (c === undefined) stockUnitsUncosted += p.stockQty;
    else stockValueCve += c * p.stockQty;
  }

  return {
    revenue,
    shippingRevenue: paidOrders.reduce((s, o) => s + (o.shippingPrice ?? 0), 0),
    cogs,
    grossProfit: knownRevenue - cogs,
    margin: knownRevenue > 0 ? (knownRevenue - cogs) / knownRevenue : null,
    unknownCostUnits: unknown.reduce((s, p) => s + p.qty, 0),
    unknownCostRevenue: unknown.reduce((s, p) => s + p.qty * p.unitPrice, 0),
    paidOrders: paidOrders.length,
    placedOrders: live.filter((o) => inPeriod(o.createdAt, from)).length,
    averageOrder: paidOrders.length ? paidOrders.reduce((s, o) => s + orderTotal(o), 0) / paidOrders.length : null,
    awaitingPayment: awaiting.reduce((s, o) => s + orderTotal(o), 0),
    awaitingOrders: awaiting.length,
    stockValueCve,
    stockUnits,
    stockUnitsUncosted,
  };
}

// The last `months` calendar months, oldest first, including the current one.
export function monthlySeries(pieces: SalePiece[], months: number, now = new Date()): MonthPoint[] {
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  const byMonth = new Map(keys.map((k) => [k, { month: k, revenue: 0, cogs: 0, profit: 0 }]));
  for (const p of pieces) {
    if (!p.paid) continue;
    const m = byMonth.get(p.date.slice(0, 7));
    if (!m) continue;
    m.revenue += p.qty * p.unitPrice;
    if (p.unitCost !== null) {
      m.cogs += p.qty * p.unitCost;
      m.profit += p.qty * (p.unitPrice - p.unitCost);
    }
  }
  return keys.map((k) => byMonth.get(k)!);
}

// Demand, not just payment: paid and reserved units in orders placed in the period.
export function bestSellers(orders: Order[], products: Map<string, AdminProduct>, from: Date | null, limit = 10): BestSeller[] {
  const totals = new Map<string, BestSeller>();
  for (const o of orders) {
    if (o.status === "cancelled" || !inPeriod(o.createdAt, from)) continue;
    for (const it of o.items) {
      const cur = totals.get(it.pinId) ?? {
        productId: it.pinId,
        name: products.get(it.pinId)?.name ?? it.name ?? it.pinId,
        units: 0,
        revenue: 0,
      };
      cur.units += it.qty;
      cur.revenue += it.qty * (it.price ?? 0);
      totals.set(it.pinId, cur);
    }
  }
  return Array.from(totals.values())
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// Low stock and what to buy
// ---------------------------------------------------------------------------

export const VELOCITY_DAYS = 90;

export interface StockRow {
  productId: string;
  name: string;
  image: string | null;
  stock: number;
  threshold: number;
  low: boolean;
  soldPerMonth: number; // units ordered per 30 days, over the last 90 days
  daysLeft: number | null; // at that pace; null = no recent sales
  onOrder: number; // in purchases ordered but not yet received
  suggested: number; // to cover `coverDays` and stay above the threshold
  lastUnitCostCve: number | null; // landed, from the latest purchase
  lastUnitCost: number | null; // in that purchase's currency
  lastCurrency: string | null;
  supplier: string | null;
}

export function stockRows(
  products: AdminProduct[],
  orders: Order[],
  purchases: Purchase[],
  settings: InventorySettings,
  weightOf: (productId: string | null) => number | null,
  now = new Date()
): StockRow[] {
  const since = new Date(now.getTime() - VELOCITY_DAYS * 864e5);
  const demand = new Map<string, number>();
  for (const o of orders) {
    if (o.status === "cancelled" || new Date(o.createdAt) < since) continue;
    for (const it of o.items) demand.set(it.pinId, (demand.get(it.pinId) ?? 0) + it.qty);
  }

  const onOrder = new Map<string, number>();
  for (const p of purchases) {
    if (p.status !== "ordered") continue;
    for (const l of p.lines) if (l.productId) onOrder.set(l.productId, (onOrder.get(l.productId) ?? 0) + l.qty);
  }

  // The most recent purchase of each product, for the price to expect.
  const last = new Map<string, { cve: number; unit: number; currency: string; supplier: string | null }>();
  const byDate = purchases
    .filter((p) => p.status !== "cancelled")
    .sort((a, b) => (a.orderedAt ?? a.createdAt).localeCompare(b.orderedAt ?? b.createdAt));
  for (const p of byDate) {
    const lc = landedCosts(p, weightOf);
    p.lines.forEach((l, i) => {
      if (l.productId) {
        last.set(l.productId, { cve: lc[i].landedUnitCve, unit: l.unitCost, currency: p.currency, supplier: p.supplier });
      }
    });
  }

  return products
    .filter((p) => p.stockQty !== null) // only products whose stock is tracked
    .map((p) => {
      const stock = p.stockQty as number;
      const threshold = p.lowStockThreshold ?? settings.lowStockDefault;
      const perDay = (demand.get(p.id) ?? 0) / VELOCITY_DAYS;
      const coming = onOrder.get(p.id) ?? 0;
      const target = Math.ceil(perDay * settings.coverDays) + threshold;
      const l = last.get(p.id);
      return {
        productId: p.id,
        name: p.name,
        image: p.image,
        stock,
        threshold,
        low: stock <= threshold,
        soldPerMonth: Math.round(perDay * 30 * 10) / 10,
        daysLeft: perDay > 0 ? Math.floor(stock / perDay) : null,
        onOrder: coming,
        suggested: Math.max(0, target - stock - coming),
        lastUnitCostCve: l?.cve ?? null,
        lastUnitCost: l?.unit ?? null,
        lastCurrency: l?.currency ?? null,
        supplier: l?.supplier ?? null,
      };
    })
    .sort((a, b) => Number(b.low) - Number(a.low) || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || a.stock - b.stock);
}

// Latest landed unit cost per product, for valuing what is on the shelf.
export function latestLandedCost(
  purchases: Purchase[],
  weightOf: (productId: string | null) => number | null
): Map<string, number> {
  const out = new Map<string, number>();
  const received = purchases
    .filter((p) => p.status === "received")
    .sort((a, b) => (a.receivedAt ?? "").localeCompare(b.receivedAt ?? ""));
  for (const p of received) {
    const lc = landedCosts(p, weightOf);
    p.lines.forEach((l, i) => {
      if (l.productId) out.set(l.productId, lc[i].landedUnitCve);
    });
  }
  return out;
}
