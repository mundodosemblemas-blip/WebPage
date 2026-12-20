import { NextResponse } from "next/server";
import { refreshStorefront } from "@/lib/db/catalog-index";
import {
  InsufficientStockError,
  createOrder,
  findOrders,
  getEditToken,
  type NewOrder,
} from "@/lib/db/orders";
import { listProducts } from "@/lib/db/products";
import { listShippingOptions } from "@/lib/db/shipping";
import { emailOrderAfterResponse } from "@/lib/email";
import { expireOverdueOrders } from "@/lib/expire-orders";
import { insufficientStockResponse } from "@/lib/stock-errors";
import { isValidCVPhone } from "@/lib/phone";
import { ISLANDS, type OrderItem } from "@/lib/types";

// POST /api/orders — place an order.
//
// The client sends only product ids and quantities. Names and prices are
// resolved here from the catalog, never taken from the request, so a tampered
// payload cannot order a 5.000 CVE belt for 0 CVE. The resolved values are then
// snapshotted onto the order so it stays accurate if the product changes later.
//
// Stock is reserved by the database in the same transaction that inserts the
// order; if a line cannot be filled the whole order is refused with a 409.
//
// Delivery: the island must be one of the nine, and if the admin has set up
// options for it, one of those must be chosen (home delivery also needs an
// address). The option's price is copied from the database, never from the
// request. An island with no options gets "shipping to be agreed".

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type IncomingLine = { productId?: unknown; qty?: unknown };

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }

  const email = String(body.email ?? "").trim();
  const phone = String(body.phone ?? "").trim();
  const name = String(body.name ?? "").trim();
  const club = String(body.club ?? "").trim();

  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "E-mail inválido." }, { status: 400 });
  }
  if (!isValidCVPhone(phone)) {
    return NextResponse.json(
      { error: "Número inválido. Use um número de Cabo Verde (7 dígitos)." },
      { status: 400 }
    );
  }

  const shipping = await resolveShipping(body);
  if ("error" in shipping) {
    return NextResponse.json({ error: shipping.error }, { status: 400 });
  }

  const lines = Array.isArray(body.items) ? (body.items as IncomingLine[]) : [];
  if (lines.length === 0) {
    return NextResponse.json({ error: "O carrinho está vazio." }, { status: 400 });
  }

  // Free anything held by orders whose payment window has passed, so a shopper
  // is never refused stock that only an expired order is sitting on.
  await expireOverdueOrders();

  // Resolve every line against the live catalog.
  const catalog = await listProducts({ activeOnly: true });
  const byId = new Map(catalog.map((p) => [p.id, p]));

  const items: OrderItem[] = [];
  for (const line of lines) {
    const product = byId.get(String(line.productId ?? ""));
    const qty = Math.floor(Number(line.qty));
    if (!product || !Number.isFinite(qty) || qty <= 0) continue;
    items.push({
      pinId: product.id,
      name: product.name,
      price: product.price,
      qty: Math.min(qty, 999),
    });
  }

  if (items.length === 0) {
    return NextResponse.json(
      { error: "Nenhum dos produtos escolhidos está disponível." },
      { status: 400 }
    );
  }

  // A customer with an order still awaiting confirmation should edit that one
  // rather than create a second. Once an order is confirmed or cancelled they
  // are free to place a new one.
  const existing = await findOrders(email, phone);
  const pending = existing.find((o) => o.status === "pending");
  if (pending) {
    return NextResponse.json(
      { error: "pending-order-exists", code: pending.code },
      { status: 409 }
    );
  }

  try {
    const order = await createOrder({ email, phone, name, club, items, shipping: shipping.value });
    emailOrderAfterResponse(order, "created");
    refreshStorefront(); // stock moved
    // The buyer gets their own order's key straight away, so the confirmation
    // screen can link to the order page (bank details, proof upload).
    const token = await getEditToken(order.code);
    return NextResponse.json({ order, token }, { status: 201 });
  } catch (err) {
    if (err instanceof InsufficientStockError) {
      return insufficientStockResponse(err, byId.get(err.productId)?.name);
    }
    console.error("[api/orders] create failed", err);
    return NextResponse.json(
      { error: "Não foi possível salvar o pedido. Tente novamente." },
      { status: 500 }
    );
  }
}

async function resolveShipping(
  body: Record<string, unknown>
): Promise<{ value: NewOrder["shipping"] } | { error: string }> {
  const island = String(body.island ?? "").trim();
  if (!(ISLANDS as readonly string[]).includes(island)) {
    return { error: "Escolha a ilha para onde vai o pedido." };
  }
  const address = String(body.address ?? "").trim().slice(0, 500) || null;
  const notes = String(body.notes ?? "").trim().slice(0, 500) || null;

  const options = (await listShippingOptions({ activeOnly: true })).filter((o) => o.island === island);
  if (options.length === 0) {
    // No options set up for this island yet: the admin agrees the price later.
    return { value: { island, optionId: null, method: null, label: null, price: null, address, notes } };
  }

  const option = options.find((o) => o.id === String(body.shippingOptionId ?? ""));
  if (!option) return { error: "Escolha como quer receber o pedido." };
  if (option.method === "delivery" && !address) {
    return { error: "Indique a morada de entrega." };
  }
  return {
    value: {
      island,
      optionId: option.id,
      method: option.method,
      label: option.label,
      price: option.price,
      address,
      notes,
    },
  };
}
