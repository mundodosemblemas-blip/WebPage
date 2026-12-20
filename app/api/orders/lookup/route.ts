import { NextResponse } from "next/server";
import { claimLookupEmail, findOrders, findOrdersByContact, getEditToken } from "@/lib/db/orders";
import { emailOrderLinksAfterResponse } from "@/lib/email";
import type { Order } from "@/lib/types";

// POST /api/orders/lookup — find a customer's orders.
//
//   email AND phone -> the matching orders, with the per-order keys, shown
//                      straight away (knowing both is the proof of identity)
//   email OR phone  -> nothing on screen; the order links are emailed to the
//                      address on each order. Knowing someone's phone number is
//                      therefore not enough to open their orders.
//
// The one-identifier answer is the same whether or not anything was found, so
// the screen cannot be used to test whether someone has ordered. Emails are
// rate-limited per order (LINK_EMAIL_MINUTES), so it cannot be used to flood
// a customer's inbox either.
//
// POST rather than GET so the email and phone stay out of URLs, browser history
// and server access logs.

const LINK_EMAIL_MINUTES = 10;

export async function POST(request: Request) {
  let email = "";
  let phone = "";
  try {
    const body = await request.json();
    email = String(body?.email ?? "").trim();
    phone = String(body?.phone ?? "").trim();
  } catch {
    // ignore malformed body
  }

  if (!email && !phone) {
    return NextResponse.json({ error: "Informe o e-mail ou o telefone." }, { status: 400 });
  }

  try {
    if (email && phone) {
      const orders = await findOrdersByContact(email, phone);
      if (orders.length > 0) {
        const results = await Promise.all(
          orders.map(async (order) => ({ order, token: await getEditToken(order.code) }))
        );
        return NextResponse.json({ mode: "results", results });
      }
      // No order has this exact pair (a typo in one of them, or an old number):
      // fall through and email the links instead.
    }

    const orders = await findOrders(email, phone);
    const allowed = new Set(await claimLookupEmail(orders.map((o) => o.code), LINK_EMAIL_MINUTES));

    // One email per address on file, listing that address's orders.
    const byEmail = new Map<string, Order[]>();
    for (const o of orders) {
      if (!allowed.has(o.code)) continue;
      const key = o.email.trim().toLowerCase();
      byEmail.set(key, [...(byEmail.get(key) ?? []), o]);
    }
    for (const [address, list] of byEmail) emailOrderLinksAfterResponse(address, list);

    return NextResponse.json({ mode: "emailed" });
  } catch (err) {
    console.error("[api/orders/lookup] failed", err);
    return NextResponse.json(
      { error: "Não foi possível buscar o pedido. Tente novamente." },
      { status: 500 }
    );
  }
}
