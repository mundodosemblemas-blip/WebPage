import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { refreshStorefront } from "@/lib/db/catalog-index";
import { NegativeStockError, adjustStock, listStockMovements, setStock } from "@/lib/db/products";

// GET  /api/admin/stock?productId=… — that product's stock movements
// POST /api/admin/stock { productId, delta, note } — add or remove units
//      /api/admin/stock { productId, set, note }   — a stock-take: set the count
// Every change is logged (stock_movements) with its note.

export async function GET(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const productId = new URL(request.url).searchParams.get("productId") ?? "";
  if (!productId) return NextResponse.json({ error: "Falta o produto." }, { status: 400 });
  try {
    return NextResponse.json({ movements: await listStockMovements(productId) });
  } catch (err) {
    console.error("[api/admin/stock] list failed", err);
    return NextResponse.json({ error: "Não foi possível carregar o histórico." }, { status: 500 });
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
  const productId = String(body.productId ?? "");
  const note = String(body.note ?? "").trim().slice(0, 200) || null;
  if (!productId) return NextResponse.json({ error: "Falta o produto." }, { status: 400 });

  try {
    let stock: number | null;
    if ("set" in body) {
      const v = body.set === null || body.set === "" ? null : Math.floor(Number(body.set));
      if (v !== null && (!Number.isFinite(v) || v < 0)) {
        return NextResponse.json({ error: "Quantidade inválida." }, { status: 400 });
      }
      stock = await setStock(productId, v, note ?? "Contagem");
    } else {
      const delta = Math.trunc(Number(body.delta));
      if (!Number.isFinite(delta) || delta === 0) {
        return NextResponse.json({ error: "Indique quantas unidades entram ou saem." }, { status: 400 });
      }
      if (!note) return NextResponse.json({ error: "Escreva o motivo (ex.: partido, oferta, encontrado)." }, { status: 400 });
      stock = await adjustStock(productId, delta, note);
    }
    refreshStorefront();
    return NextResponse.json({ stock });
  } catch (err) {
    if (err instanceof NegativeStockError) {
      return NextResponse.json({ error: "Só há " + err.current + " em stock." }, { status: 400 });
    }
    if (/MDE_NO_PRODUCT/.test((err as Error).message ?? "")) {
      return NextResponse.json({ error: "Produto não encontrado." }, { status: 404 });
    }
    console.error("[api/admin/stock] failed", err);
    return NextResponse.json({ error: "Não foi possível mudar o stock." }, { status: 500 });
  }
}
