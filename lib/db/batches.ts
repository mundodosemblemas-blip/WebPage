import "server-only";

// Pre-sale batches: a window during which customers can order a product that
// is out of stock, so the shop knows how many to import.
//
// reserved_qty on batch_products is maintained by the order functions in the
// database (migration 007). This module never writes it — it only manages the
// batch itself and which products are in it.

import { supabaseAdmin } from "../supabase-admin";
import {
  isBatchOpen,
  type AdminBatch,
  type BatchProduct,
  type BatchStage,
  type OpenBatch,
} from "../types";

const TABLE = "batches";
const PRODUCTS_TABLE = "batch_products";
const COLUMNS =
  "id, name, description, opens_at, closes_at, expected_arrival, stage, batch_products ( product_id, max_qty, reserved_qty )";

interface BatchRow {
  id: string;
  name: string;
  description: string | null;
  opens_at: string;
  closes_at: string;
  expected_arrival: string | null;
  stage: BatchStage;
  batch_products: { product_id: string; max_qty: number | null; reserved_qty: number }[] | null;
}

function rowToBatch(row: BatchRow): AdminBatch {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    opensAt: row.opens_at,
    closesAt: row.closes_at,
    expectedArrival: row.expected_arrival ?? null,
    stage: row.stage,
    products: (row.batch_products ?? []).map((p) => ({
      productId: p.product_id,
      maxQty: p.max_qty ?? null,
      reservedQty: p.reserved_qty ?? 0,
    })),
  };
}

// Thrown for a change that would lose track of orders already placed.
export class BatchRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BatchRuleError";
  }
}

export async function listBatches(): Promise<AdminBatch[]> {
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select(COLUMNS)
    .order("closes_at", { ascending: false });
  if (error) throw error;
  return (data as unknown as BatchRow[]).map(rowToBatch);
}

async function findBatch(id: string): Promise<AdminBatch | null> {
  const { data, error } = await supabaseAdmin().from(TABLE).select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? rowToBatch(data as unknown as BatchRow) : null;
}

// The batches taking orders right now, soonest-closing first, with how much
// room each product has left. What the storefront shows as "Pré-venda".
export async function listOpenBatches(): Promise<OpenBatch[]> {
  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select(COLUMNS)
    .eq("stage", "collecting")
    .lte("opens_at", now)
    .gt("closes_at", now)
    .order("closes_at", { ascending: true });
  if (error) throw error;

  return (data as unknown as BatchRow[])
    .map(rowToBatch)
    .filter((b) => isBatchOpen(b))
    .map(({ products, ...batch }) => ({
      ...batch,
      room: Object.fromEntries(
        products.map((p) => [
          p.productId,
          p.maxQty === null ? null : Math.max(0, p.maxQty - p.reservedQty),
        ])
      ),
    }));
}

export type BatchInput = {
  name: string;
  description?: string | null;
  opensAt: string;
  closesAt: string;
  expectedArrival?: string | null;
  stage?: BatchStage;
  /** Replaces the product list when given. */
  products?: { productId: string; maxQty: number | null }[];
};

function toRow(data: Partial<BatchInput>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (data.name !== undefined) row.name = data.name;
  if (data.description !== undefined) row.description = data.description ?? null;
  if (data.opensAt !== undefined) row.opens_at = data.opensAt;
  if (data.closesAt !== undefined) row.closes_at = data.closesAt;
  if (data.expectedArrival !== undefined) row.expected_arrival = data.expectedArrival ?? null;
  if (data.stage !== undefined) row.stage = data.stage;
  return row;
}

// Sets the batch's products to exactly this list. Caps are updated in place,
// so reserved_qty — the count of units already ordered — is never reset. A
// product that already has orders in the batch cannot be taken out, and its
// cap cannot drop below what has been ordered.
async function replaceProducts(
  batchId: string,
  wanted: { productId: string; maxQty: number | null }[],
  current: BatchProduct[]
): Promise<void> {
  const db = supabaseAdmin();
  const wantedIds = new Set(wanted.map((w) => w.productId));

  const blocked = current.filter((c) => !wantedIds.has(c.productId) && c.reservedQty > 0);
  if (blocked.length > 0) {
    throw new BatchRuleError(
      "Não pode retirar produtos que já têm pedidos nesta pré-venda (" + blocked.length + ")."
    );
  }
  for (const w of wanted) {
    const c = current.find((x) => x.productId === w.productId);
    if (c && w.maxQty !== null && w.maxQty < c.reservedQty) {
      throw new BatchRuleError(
        "O limite não pode ser menor do que as unidades já pedidas (" + c.reservedQty + ")."
      );
    }
  }

  const removed = current.filter((c) => !wantedIds.has(c.productId)).map((c) => c.productId);
  if (removed.length > 0) {
    const { error } = await db
      .from(PRODUCTS_TABLE)
      .delete()
      .eq("batch_id", batchId)
      .in("product_id", removed);
    if (error) throw error;
  }

  if (wanted.length > 0) {
    // Upsert writes only the columns given, so reserved_qty keeps its value on
    // existing rows and starts at its default of 0 on new ones.
    const { error } = await db.from(PRODUCTS_TABLE).upsert(
      wanted.map((w) => ({ batch_id: batchId, product_id: w.productId, max_qty: w.maxQty })),
      { onConflict: "batch_id,product_id" }
    );
    if (error) throw error;
  }
}

export async function createBatch(data: BatchInput): Promise<AdminBatch> {
  const { data: row, error } = await supabaseAdmin()
    .from(TABLE)
    .insert(toRow(data))
    .select("id")
    .single();
  if (error) throw error;

  const id = (row as { id: string }).id;
  if (data.products?.length) await replaceProducts(id, data.products, []);
  return (await findBatch(id)) as AdminBatch;
}

export async function updateBatch(id: string, patch: Partial<BatchInput>): Promise<AdminBatch | null> {
  const current = await findBatch(id);
  if (!current) return null;

  const row = toRow(patch);
  if (Object.keys(row).length > 0) {
    const { error } = await supabaseAdmin()
      .from(TABLE)
      .update({ ...row, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
  }
  if (patch.products !== undefined) await replaceProducts(id, patch.products, current.products);
  return findBatch(id);
}

// Only a batch nobody has ordered from can be deleted; otherwise the orders
// would point at a batch that no longer exists. Cancel it instead.
export async function deleteBatch(id: string): Promise<void> {
  const current = await findBatch(id);
  if (!current) return;
  if (current.products.some((p) => p.reservedQty > 0)) {
    throw new BatchRuleError(
      "Esta pré-venda já tem pedidos. Mude a fase para “Cancelado” em vez de a apagar."
    );
  }
  const { error } = await supabaseAdmin().from(TABLE).delete().eq("id", id);
  if (error) throw error;
}

