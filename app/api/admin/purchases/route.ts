import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { createPurchase, listPurchases } from "@/lib/db/purchases";
import { parsePurchase } from "@/lib/purchase-input";

// GET  /api/admin/purchases — every purchase with its lines and extra costs
// POST /api/admin/purchases — record a new one

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  try {
    return NextResponse.json({ purchases: await listPurchases() });
  } catch (err) {
    console.error("[api/admin/purchases] list failed", err);
    return NextResponse.json({ error: "Não foi possível carregar as compras." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }
  const parsed = parsePurchase(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    return NextResponse.json({ purchase: await createPurchase(parsed.value) }, { status: 201 });
  } catch (err) {
    console.error("[api/admin/purchases] create failed", err);
    return NextResponse.json({ error: "Não foi possível guardar a compra." }, { status: 500 });
  }
}
