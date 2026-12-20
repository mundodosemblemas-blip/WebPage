import "server-only";

// Delivery options per island, managed from /admin → Loja. Checkout offers the
// active ones for the island the customer picks; the chosen option is copied
// onto the order, so editing or deleting an option never changes past orders.

import { supabaseAdmin } from "../supabase-admin";
import { ISLANDS, type ShippingOption } from "../types";

const TABLE = "shipping_options";
const COLUMNS = "id, island, method, label, price, note, active, sort_order";

interface ShippingRow {
  id: string;
  island: string;
  method: "delivery" | "pickup";
  label: string;
  price: number | null;
  note: string | null;
  active: boolean;
  sort_order: number;
}

function rowToOption(r: ShippingRow): ShippingOption {
  return {
    id: r.id,
    island: r.island,
    method: r.method,
    label: r.label,
    price: r.price ?? null,
    note: r.note ?? null,
    active: r.active,
    sortOrder: r.sort_order ?? 0,
  };
}

export async function listShippingOptions(opts: { activeOnly?: boolean } = {}): Promise<ShippingOption[]> {
  let query = supabaseAdmin().from(TABLE).select(COLUMNS).order("sort_order", { ascending: true });
  if (opts.activeOnly) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw error;
  const order = (island: string) => {
    const i = (ISLANDS as readonly string[]).indexOf(island);
    return i < 0 ? ISLANDS.length : i;
  };
  return (data as ShippingRow[])
    .map(rowToOption)
    .sort((a, b) => order(a.island) - order(b.island) || a.sortOrder - b.sortOrder);
}

export async function findShippingOption(id: string): Promise<ShippingOption | null> {
  const { data, error } = await supabaseAdmin().from(TABLE).select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? rowToOption(data as ShippingRow) : null;
}

export type ShippingInput = Omit<ShippingOption, "id">;

export async function replaceShippingOptions(
  options: (ShippingInput & { id?: string })[]
): Promise<ShippingOption[]> {
  const db = supabaseAdmin();
  const current = await listShippingOptions();
  const keep = new Set(options.map((o) => o.id).filter(Boolean));

  const removed = current.filter((c) => !keep.has(c.id)).map((c) => c.id);
  if (removed.length > 0) {
    const { error } = await db.from(TABLE).delete().in("id", removed);
    if (error) throw error;
  }

  const rows = options.map((o, i) => ({
    ...(o.id ? { id: o.id } : {}),
    island: o.island,
    method: o.method,
    label: o.label,
    price: o.price,
    note: o.note,
    active: o.active,
    sort_order: i,
    updated_at: new Date().toISOString(),
  }));
  // Existing rows (with an id) and new ones are written separately, since an
  // upsert batch must have the same columns in every row.
  const existing = rows.filter((r) => "id" in r);
  const fresh = rows.filter((r) => !("id" in r));
  if (existing.length) {
    const { error } = await db.from(TABLE).upsert(existing, { onConflict: "id" });
    if (error) throw error;
  }
  if (fresh.length) {
    const { error } = await db.from(TABLE).insert(fresh);
    if (error) throw error;
  }
  return listShippingOptions();
}
