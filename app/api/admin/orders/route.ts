import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { refreshStorefront } from "@/lib/db/catalog-index";
import {
  InsufficientStockError,
  createOrder,
  findByCode,
  listAllOrders,
  setOrderOrigin,
  setOrderPaid,
  type NewOrder,
} from "@/lib/db/orders";
import { listProductsAdmin } from "@/lib/db/products";
import { findShippingOption } from "@/lib/db/shipping";
import { emailOrderAfterResponse } from "@/lib/email";
import { expireOverdueOrders } from "@/lib/expire-orders";
import { isValidCVPhone } from "@/lib/phone";
import { insufficientStockResponse } from "@/lib/stock-errors";
import {
  ISLANDS,
  ORDER_CHANNELS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  type OrderChannel,
  type OrderItem,
  type OrderStatus,
  type PaymentMethod,
} from "@/lib/types";

// GET  /api/admin/orders?status=pending — the admin order list.
// POST /api/admin/orders                 — an order taken by phone, WhatsApp
//                                          or in person.
//
// Customer contact details live behind this route, so the session cookie is
// checked before anything is read. Overdue orders are expired first, so the
// list never shows an order as waiting when its deadline has already passed.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const raw = new URL(request.url).searchParams.get("status");
  const status = ORDER_STATUSES.some((s) => s.value === raw) ? (raw as OrderStatus) : undefined;

  try {
    await expireOverdueOrders();
    return NextResponse.json({ orders: await listAllOrders(status) });
  } catch (err) {
    console.error("[api/admin/orders] list failed", err);
    return NextResponse.json({ error: "Não foi possível carregar os pedidos." }, { status: 500 });
  }
}

// A manual order goes through exactly the same stock reservation as one from
// the site. What differs: email is optional (a phone customer may have none),
// a line's price can be changed (a club discount), shipping can be any amount,
// and it can be recorded as already paid.
export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }

  const name = String(body.name ?? "").trim().slice(0, 120);
  const phone = String(body.phone ?? "").trim();
  const email = String(body.email ?? "").trim();
  const club = String(body.club ?? "").trim().slice(0, 120);
  if (!name) return NextResponse.json({ error: "Indique o nome do cliente." }, { status: 400 });
  if (!isValidCVPhone(phone)) {
    return NextResponse.json({ error: "Telefone inválido (número de Cabo Verde, 7 dígitos)." }, { status: 400 });
  }
  if (email && !EMAIL_RE.test(email)) return NextResponse.json({ error: "E-mail inválido." }, { status: 400 });

  const channel = ORDER_CHANNELS.some((c) => c.value === body.channel) ? (body.channel as OrderChannel) : "phone";
  const paymentMethod = PAYMENT_METHODS.some((m) => m.value === body.paymentMethod)
    ? (body.paymentMethod as PaymentMethod)
    : null;

  // Lines: any product, hidden ones included; the price may be changed.
  const products = new Map((await listProductsAdmin()).map((p) => [p.id, p]));
  const items: OrderItem[] = [];
  for (const raw of Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : []) {
    const product = products.get(String(raw.productId ?? ""));
    const qty = Math.floor(Number(raw.qty));
    if (!product || !(qty > 0)) continue;
    const price = raw.price === undefined || raw.price === "" ? product.price : Math.round(Number(raw.price));
    if (!Number.isFinite(price) || price < 0) {
      return NextResponse.json({ error: "Preço inválido em " + product.name + "." }, { status: 400 });
    }
    items.push({ pinId: product.id, name: product.name, price, qty: Math.min(qty, 999) });
  }
  if (items.length === 0) return NextResponse.json({ error: "Adicione pelo menos um produto." }, { status: 400 });

  // Delivery: one of the shop's options, or anything agreed with the customer.
  const island = String(body.island ?? "").trim();
  if (island && !(ISLANDS as readonly string[]).includes(island)) {
    return NextResponse.json({ error: "Ilha inválida." }, { status: 400 });
  }
  let shipping: NewOrder["shipping"];
  const optionId = String(body.shippingOptionId ?? "");
  const address = String(body.address ?? "").trim().slice(0, 500) || null;
  const notes = String(body.notes ?? "").trim().slice(0, 500) || null;
  if (optionId) {
    const option = await findShippingOption(optionId);
    if (!option) return NextResponse.json({ error: "Opção de entrega não encontrada." }, { status: 400 });
    shipping = {
      island: option.island,
      optionId: option.id,
      method: option.method,
      label: option.label,
      price: option.price,
      address,
      notes,
    };
  } else {
    const rawPrice = body.shippingPrice;
    const price = rawPrice === null || rawPrice === undefined || rawPrice === "" ? null : Math.round(Number(rawPrice));
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      return NextResponse.json({ error: "Valor dos portes inválido." }, { status: 400 });
    }
    const method = body.shippingMethod === "delivery" ? "delivery" : body.shippingMethod === "pickup" ? "pickup" : null;
    shipping = {
      island: island || "Santiago",
      optionId: null,
      method,
      label: method === "pickup" ? "Levantamento" : method === "delivery" ? "Entrega combinada" : null,
      price,
      address,
      notes,
    };
  }

  try {
    let order = await createOrder({ name, club, email, phone, items, shipping });
    order = (await setOrderOrigin(order.code, { channel, paymentMethod })) ?? order;
    if (body.paid === true) order = (await setOrderPaid(order.code, true)) ?? order;
    // Only when asked, and only with an address to send to.
    if (email && body.notify === true) emailOrderAfterResponse(order, order.paidAt ? "paid" : "created");
    refreshStorefront(); // stock moved
    return NextResponse.json({ order: (await findByCode(order.code)) ?? order }, { status: 201 });
  } catch (err) {
    if (err instanceof InsufficientStockError) {
      return insufficientStockResponse(err, products.get(err.productId)?.name);
    }
    console.error("[api/admin/orders] manual create failed", err);
    return NextResponse.json({ error: "Não foi possível criar o pedido." }, { status: 500 });
  }
}
