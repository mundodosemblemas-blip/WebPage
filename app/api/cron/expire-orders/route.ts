import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { expireOverdueOrders } from "@/lib/expire-orders";
import { checkLowStock } from "@/lib/stock-alerts";

// GET /api/cron/expire-orders — run daily by Vercel Cron (vercel.json).
//
// Cancels orders not paid within the payment window, frees their stock and
// emails the customers. Then checks stock and emails the admin if a product
// has newly dropped to its alert level. Vercel sends "Authorization: Bearer $CRON_SECRET" when
// the CRON_SECRET environment variable is set; without a matching header the
// route does nothing, so it cannot be triggered from outside.

export const dynamic = "force-dynamic";

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  if (!authorised(request)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const expired = await expireOverdueOrders();
  let stock: Awaited<ReturnType<typeof checkLowStock>> | { error: string };
  try {
    stock = await checkLowStock();
  } catch (err) {
    console.error("[cron] low-stock check failed", err);
    stock = { error: "failed" };
  }
  return NextResponse.json({ ok: true, expired, stock });
}
