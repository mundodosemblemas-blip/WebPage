import "server-only";

// Purchases: what the shop orders from its suppliers, with what it really
// cost — unit prices in the supplier's currency at that purchase's exchange
// rate, plus shipping, customs and fees spread over the units. Admin only:
// none of this ever reaches a public page.
//
// Receiving a purchase moves its units into stock (mde_receive_purchase).
// After that its products and quantities are fixed — stock has moved — but
// its costs can still be corrected, since a customs bill often arrives later.

import { supabaseAdmin } from "../supabase-admin";
import type {
  CostAllocation,
  Purchase,
  PurchaseCurrency,
  PurchaseStatus,
} from "../types";

const COLUMNS =
  "id, reference, supplier, batch_id, currency, exchange_rate, allocation, status, ordered_at, received_at, notes, created_at, " +
  "purchase_lines ( id, product_id, product_name, qty, unit_cost, qty_to_stock, sort_order ), " +
  "purchase_costs ( id, label, amount_cve, sort_order )";

interface PurchaseRow {
  id: string;
  reference: string;
  supplier: string | null;
  batch_id: string | null;
  currency: PurchaseCurrency;
  exchange_rate: number | string;
  allocation: CostAllocation;
  status: PurchaseStatus;
  ordered_at: string | null;
  received_at: string | null;
  notes: string | null;
  created_at: string;
  purchase_lines: {
    id: string;
    product_id: string | null;
    product_name: string;
    qty: number;
    unit_cost: number | string;
    qty_to_stock: number | null;
    sort_order: number;
  }[] | null;
  purchase_costs: { id: string; label: string; amount_cve: number | string; sort_order: number }[] | null;
}

function rowToPurchase(r: PurchaseRow): Purchase {
  return {
    id: r.id,
    reference: r.reference,
    supplier: r.supplier ?? null,
    batchId: r.batch_id ?? null,
    currency: r.currency,
    exchangeRate: Number(r.exchange_rate),
    allocation: r.allocation,
    status: r.status,
    orderedAt: r.ordered_at ?? null,
    receivedAt: r.received_at ?? null,
    notes: r.notes ?? null,
    createdAt: r.created_at,
    lines: (r.purchase_lines ?? [])
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((l) => ({
        id: l.id,
        productId: l.product_id ?? null,
        productName: l.product_name,
        qty: l.qty,
        unitCost: Number(l.unit_cost),
        qtyToStock: l.qty_to_stock ?? null,
      })),
    costs: (r.purchase_costs ?? [])
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((c) => ({ id: c.id, label: c.label, amountCve: Number(c.amount_cve) })),
  };
}

export class PurchaseRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PurchaseRuleError";
  }
}

export async function listPurchases(): Promise<Purchase[]> {
  const { data, error } = await supabaseAdmin()
    .from("purchases")
    .select(COLUMNS)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as unknown as PurchaseRow[]).map(rowToPurchase);
}

export async function findPurchase(id: string): Promise<Purchase | null> {
  const { data, error } = await supabaseAdmin().from("purchases").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? rowToPurchase(data as unknown as PurchaseRow) : null;
}

export type PurchaseInput = {
  reference: string;
  supplier: string | null;
  batchId: string | null;
  currency: PurchaseCurrency;
  exchangeRate: number;
  allocation: CostAllocation;
  status: Exclude<PurchaseStatus, "received">; // receiving has its own action
  orderedAt: string | null;
  notes: string | null;
  lines: { id?: string; productId: string | null; productName: string; qty: number; unitCost: number }[];
  costs: { label: string; amountCve: number }[];
};

function header(data: PurchaseInput) {
  return {
    reference: data.reference,
    supplier: data.supplier,
    batch_id: data.batchId,
    currency: data.currency,
    exchange_rate: data.exchangeRate,
    allocation: data.allocation,
    ordered_at: data.orderedAt,
    notes: data.notes,
    updated_at: new Date().toISOString(),
  };
}

async function replaceCosts(purchaseId: string, costs: PurchaseInput["costs"]) {
  const db = supabaseAdmin();
  const cleared = await db.from("purchase_costs").delete().eq("purchase_id", purchaseId);
  if (cleared.error) throw cleared.error;
  if (costs.length === 0) return;
  const { error } = await db
    .from("purchase_costs")
    .insert(costs.map((c, i) => ({ purchase_id: purchaseId, label: c.label, amount_cve: c.amountCve, sort_order: i })));
  if (error) throw error;
}

async function replaceLines(purchaseId: string, lines: PurchaseInput["lines"]) {
  const db = supabaseAdmin();
  const cleared = await db.from("purchase_lines").delete().eq("purchase_id", purchaseId);
  if (cleared.error) throw cleared.error;
  if (lines.length === 0) return;
  const { error } = await db.from("purchase_lines").insert(
    lines.map((l, i) => ({
      purchase_id: purchaseId,
      product_id: l.productId,
      product_name: l.productName,
      qty: l.qty,
      unit_cost: l.unitCost,
      sort_order: i,
    }))
  );
  if (error) throw error;
}

export async function createPurchase(data: PurchaseInput): Promise<Purchase> {
  const { data: row, error } = await supabaseAdmin()
    .from("purchases")
    .insert({ ...header(data), status: data.status })
    .select("id")
    .single();
  if (error) throw error;
  const id = (row as { id: string }).id;
  await replaceLines(id, data.lines);
  await replaceCosts(id, data.costs);
  return (await findPurchase(id)) as Purchase;
}

export async function updatePurchase(id: string, data: PurchaseInput): Promise<Purchase | null> {
  const current = await findPurchase(id);
  if (!current) return null;
  const db = supabaseAdmin();

  if (current.status === "received") {
    // Stock has moved: only prices and costs may change. Lines are matched
    // by id and keep their product and quantity.
    const byId = new Map(data.lines.filter((l) => l.id).map((l) => [l.id as string, l]));
    if (data.lines.length !== current.lines.length || current.lines.some((l) => {
      const n = byId.get(l.id);
      return !n || n.qty !== l.qty || n.productId !== l.productId;
    })) {
      throw new PurchaseRuleError(
        "Esta compra já foi recebida: pode corrigir custos e câmbio, mas não produtos nem quantidades. Use um ajuste de stock."
      );
    }
    const { error } = await db.from("purchases").update(header(data)).eq("id", id);
    if (error) throw error;
    for (const l of current.lines) {
      const n = byId.get(l.id)!;
      if (n.unitCost !== l.unitCost) {
        const r = await db.from("purchase_lines").update({ unit_cost: n.unitCost }).eq("id", l.id);
        if (r.error) throw r.error;
      }
    }
  } else {
    const { error } = await db.from("purchases").update({ ...header(data), status: data.status }).eq("id", id);
    if (error) throw error;
    await replaceLines(id, data.lines);
  }
  await replaceCosts(id, data.costs);
  return findPurchase(id);
}

// Moves the units into stock. toStock per line defaults to the full quantity;
// for a purchase filling a pre-sale the screen proposes the quantity minus
// what customers already reserved.
export async function receivePurchase(id: string, lines: { lineId: string; toStock: number }[]): Promise<boolean> {
  const { data, error } = await supabaseAdmin().rpc("mde_receive_purchase", {
    p_purchase_id: id,
    p_lines: lines,
  });
  if (error) {
    if (/MDE_PURCHASE_CLOSED/.test(error.message ?? "")) {
      throw new PurchaseRuleError("Esta compra já foi recebida ou está cancelada.");
    }
    throw error;
  }
  return data === true;
}

export async function deletePurchase(id: string): Promise<void> {
  const current = await findPurchase(id);
  if (!current) return;
  if (current.status === "received") {
    throw new PurchaseRuleError("Uma compra recebida não pode ser apagada: o stock já entrou. Pode corrigir os custos.");
  }
  const { error } = await supabaseAdmin().from("purchases").delete().eq("id", id);
  if (error) throw error;
}
