import "server-only";

// Server-side order access. Runs under the service-role key, so this is the
// only place orders can be read or written — the browser has no access to the
// table at all. Every function here is called from a route handler in app/api/.
//
// Every write that touches an order's lines or status goes through a database
// function (supabase/migrations/007): reserving stock, releasing it and
// writing the order happen in one transaction, so stock can never be oversold
// or leak, whatever happens between two requests.

import { normalizeCVPhone } from "../phone";
import { supabaseAdmin } from "../supabase-admin";
import { PAYMENT_DAYS, type Order, type OrderItem, type OrderStatus } from "../types";

const TABLE = "orders";

// Shape of a row as stored in / returned from Supabase.
interface OrderRow {
  code: string;
  name: string | null;
  club: string | null;
  email: string;
  phone: string;
  email_key: string;
  phone_key: string;
  items: OrderItem[];
  status: OrderStatus;
  confirmed_at: string | null;
  payment_due_at: string | null;
  paid_at: string | null;
  cancel_reason: string | null;
  edit_token: string;
  created_at: string;
  updated_at: string;
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

// edit_token never leaves the server except inside the emailed link, so it is
// deliberately absent from the Order type returned to callers.
function rowToOrder(row: OrderRow): Order {
  return {
    code: row.code,
    name: row.name ?? undefined,
    club: row.club ?? undefined,
    email: row.email,
    phone: row.phone,
    items: row.items ?? [],
    status: row.status,
    confirmedAt: row.confirmed_at ?? undefined,
    paymentDueAt: row.payment_due_at ?? undefined,
    paidAt: row.paid_at ?? undefined,
    cancelReason:
      row.cancel_reason === "expired" || row.cancel_reason === "admin"
        ? row.cancel_reason
        : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// A database function that finds no order may return null, or a row whose
// every column is null, depending on how PostgREST serialises it. Both mean
// "not found".
function rpcOrder(row: unknown): Order | null {
  const r = row as OrderRow | null;
  return r && r.code ? rowToOrder(r) : null;
}

// ---------------------------------------------------------------------------
// Errors the database functions raise on purpose
// ---------------------------------------------------------------------------

// Thrown when a customer tries to change an order that has already been
// confirmed or cancelled. Route handlers turn this into a 409.
export class OrderLockedError extends Error {
  constructor(public orderStatus: OrderStatus) {
    super("Order is " + orderStatus + " and can no longer be changed by the customer.");
    this.name = "OrderLockedError";
  }
}

// Thrown when a line asks for more than stock (plus any open pre-sale batch)
// can give. `available` is what could still be had. Route handlers turn this
// into a 409 the checkout screen understands.
export class InsufficientStockError extends Error {
  constructor(public productId: string, public available: number) {
    super("Not enough stock for " + productId + " (" + available + " available).");
    this.name = "InsufficientStockError";
  }
}

// The functions signal these cases with a recognisable exception message;
// anything else is a genuine failure and is rethrown as-is.
function rethrow(error: { message?: string }): never {
  const msg = error.message ?? "";
  const insufficient = /MDE_INSUFFICIENT:(.+):(\d+)/.exec(msg);
  if (insufficient) throw new InsufficientStockError(insufficient[1], Number(insufficient[2]));
  const locked = /MDE_LOCKED:(\w+)/.exec(msg);
  if (locked) throw new OrderLockedError(locked[1] as OrderStatus);
  throw error;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function findByCode(code: string): Promise<Order | null> {
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select()
    .eq("code", code.trim().toUpperCase())
    .maybeSingle();

  if (error) throw error;
  return data ? rowToOrder(data as OrderRow) : null;
}

// Look up orders by email OR phone — either identifier is enough. At least one
// of the two must be non-empty.
//
// Each identifier is its own .eq() query, merged here. Never build a PostgREST
// .or() filter string from these values: they come straight from the request,
// and a crafted "email" containing commas could add filter clauses of its own
// and return every order in the table.
export async function findOrders(email: string, phone: string): Promise<Order[]> {
  const e = norm(email);
  const p = normalizeCVPhone(phone);
  if (!e && !p) return [];

  const queries = [];
  if (e) queries.push(supabaseAdmin().from(TABLE).select().eq("email_key", e));
  if (p) queries.push(supabaseAdmin().from(TABLE).select().eq("phone_key", p));

  const byCode = new Map<string, OrderRow>();
  for (const { data, error } of await Promise.all(queries)) {
    if (error) throw error;
    for (const row of data as OrderRow[]) byCode.set(row.code, row);
  }

  return Array.from(byCode.values())
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(rowToOrder);
}

// Admin: every order, newest first, optionally filtered by status.
export async function listAllOrders(status?: OrderStatus): Promise<Order[]> {
  let query = supabaseAdmin().from(TABLE).select();
  if (status) query = query.eq("status", status);
  const { data, error } = await query.order("created_at", { ascending: false });
  if (error) throw error;
  return (data as OrderRow[]).map(rowToOrder);
}

// The secret used to build the "open my order" link in the confirmation email.
export async function getEditToken(code: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select("edit_token")
    .eq("code", code.trim().toUpperCase())
    .maybeSingle();
  if (error) throw error;
  return (data as { edit_token: string } | null)?.edit_token ?? null;
}

// Checks that a token matches the order it claims to open.
export async function verifyEditToken(code: string, token: string): Promise<boolean> {
  if (!token) return false;
  const actual = await getEditToken(code);
  return Boolean(actual) && actual === token;
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export type NewOrder = {
  name?: string;
  club?: string;
  email: string;
  phone: string;
  items: OrderItem[];
};

// Reserves the stock and inserts the order in one go. Throws
// InsufficientStockError if any line cannot be filled.
export async function createOrder(data: NewOrder): Promise<Order> {
  const { data: row, error } = await supabaseAdmin().rpc("mde_create_order", {
    p_name: data.name ?? "",
    p_club: data.club ?? "",
    p_email: data.email,
    p_phone: data.phone,
    p_email_key: norm(data.email),
    p_phone_key: normalizeCVPhone(data.phone),
    p_items: data.items,
    p_payment_days: PAYMENT_DAYS,
  });
  if (error) rethrow(error);
  const order = rpcOrder(row);
  if (!order) throw new Error("mde_create_order returned no order");
  return order;
}

// THE EDIT LOCK. A customer edit lands only while the order is still pending;
// the database function checks that with the row locked, so a customer saving
// at the same moment the admin confirms cannot slip past it. Throws
// OrderLockedError or InsufficientStockError.
export async function updateOrderAsCustomer(
  code: string,
  items: OrderItem[]
): Promise<Order | null> {
  const { data: row, error } = await supabaseAdmin().rpc("mde_update_order_items", {
    p_code: code.trim().toUpperCase(),
    p_items: items,
    p_customer: true,
  });
  if (error) rethrow(error);
  return rpcOrder(row);
}

// Admin-only: move an order through its lifecycle. Cancelling gives the stock
// back; reopening a cancelled order takes it again, and throws
// InsufficientStockError if it has been sold in the meantime.
export async function setOrderStatus(
  code: string,
  status: OrderStatus
): Promise<Order | null> {
  const { data: row, error } = await supabaseAdmin().rpc("mde_set_order_status", {
    p_code: code.trim().toUpperCase(),
    p_status: status,
    p_payment_days: PAYMENT_DAYS,
  });
  if (error) rethrow(error);
  return rpcOrder(row);
}

// Admin-only: record (or undo) that the transfer arrived. A paid order is
// never expired.
export async function setOrderPaid(code: string, paid: boolean): Promise<Order | null> {
  const { data: row, error } = await supabaseAdmin()
    .from(TABLE)
    .update({ paid_at: paid ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq("code", code.trim().toUpperCase())
    .select()
    .maybeSingle();
  if (error) throw error;
  return row ? rowToOrder(row as OrderRow) : null;
}

// Admin-only: give an unpaid order a fresh payment window from now.
export async function extendPaymentDeadline(code: string): Promise<Order | null> {
  const due = new Date(Date.now() + PAYMENT_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data: row, error } = await supabaseAdmin()
    .from(TABLE)
    .update({ payment_due_at: due, updated_at: new Date().toISOString() })
    .eq("code", code.trim().toUpperCase())
    .in("status", ["pending", "confirmed"])
    .select()
    .maybeSingle();
  if (error) throw error;
  return row ? rowToOrder(row as OrderRow) : null;
}

// Admin-only: release the stock and remove the order.
export async function deleteOrder(code: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin().rpc("mde_delete_order", {
    p_code: code.trim().toUpperCase(),
  });
  if (error) throw error;
  return data === true;
}

// Cancels every order whose payment window has passed unpaid and releases its
// stock. Returns the cancelled orders, so the caller can email the customers.
export async function expireUnpaidOrders(): Promise<Order[]> {
  const { data, error } = await supabaseAdmin().rpc("mde_expire_unpaid_orders");
  if (error) throw error;
  const codes = (data as string[] | null) ?? [];
  const orders = await Promise.all(codes.map((c) => findByCode(c)));
  return orders.filter((o): o is Order => o !== null);
}
