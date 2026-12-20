import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { refreshStorefront } from "@/lib/db/catalog-index";
import {
  PurchaseRuleError,
  deletePurchase,
  receivePurchase,
  updatePurchase,
} from "@/lib/db/purchases";
import { parsePurchase } from "@/lib/purchase-input";

// PATCH  /api/admin/purchases/<id>  — edit; or { receive: [{ lineId, toStock }] }
//                                     to receive it (units go into stock)
// DELETE /api/admin/purchases/<id>  — only one not yet received

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }

  try {
    if (Array.isArray(body.receive)) {
      const lines = (body.receive as Record<string, unknown>[]).map((l) => ({
        lineId: String(l.lineId ?? ""),
        toStock: Math.max(0, Math.floor(Number(l.toStock) || 0)),
      }));
      if (!(await receivePurchase(id, lines))) {
        return NextResponse.json({ error: "Compra não encontrada." }, { status: 404 });
      }
      refreshStorefront(); // stock went up
      return NextResponse.json({ ok: true });
    }

    const parsed = parsePurchase(body);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const purchase = await updatePurchase(id, parsed.value);
    if (!purchase) return NextResponse.json({ error: "Compra não encontrada." }, { status: 404 });
    return NextResponse.json({ purchase });
  } catch (err) {
    if (err instanceof PurchaseRuleError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[api/admin/purchases/id] failed", err);
    return NextResponse.json({ error: "Não foi possível guardar a compra." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const { id } = await params;
  try {
    await deletePurchase(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof PurchaseRuleError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[api/admin/purchases/id] delete failed", err);
    return NextResponse.json({ error: "Não foi possível apagar a compra." }, { status: 500 });
  }
}
