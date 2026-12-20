import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { refreshStorefront } from "@/lib/db/catalog-index";
import {
  InsufficientStockError,
  deleteOrder,
  extendPaymentDeadline,
  findByCode,
  setOrderPaid,
  setOrderStatus,
} from "@/lib/db/orders";
import { emailOrderAfterResponse } from "@/lib/email";
import { insufficientStockResponse } from "@/lib/stock-errors";
import { ORDER_STATUSES, type Order, type OrderStatus } from "@/lib/types";

// PATCH  /api/admin/orders/<code>  one of:
//          { status }            confirm, reopen or cancel
//          { paid: true|false }  record (or undo) that the transfer arrived
//          { extendPayment: true } a fresh payment window from now
// DELETE /api/admin/orders/<code>  remove it entirely
//
// Confirming is what closes the customer edit window. Cancelling or deleting
// gives the order's stock back; reopening a cancelled order takes it again.

type Ctx = { params: Promise<{ code: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const { code } = await params;

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    // ignore malformed body
  }

  try {
    let order: Order | null;
    if (typeof body.paid === "boolean") {
      order = await setOrderPaid(code, body.paid);
    } else if (body.extendPayment === true) {
      order = await extendPaymentDeadline(code);
    } else {
      const status = typeof body.status === "string" ? body.status : undefined;
      if (!ORDER_STATUSES.some((s) => s.value === status)) {
        return NextResponse.json({ error: "Estado inválido." }, { status: 400 });
      }
      const before = await findByCode(code);
      order = await setOrderStatus(code, status as OrderStatus);
      // Tell the customer their order is now locked (or closed). Reopening an
      // order back to pending sends nothing, as before.
      if (order && before?.status !== order.status) {
        if (order.status === "confirmed" || order.status === "cancelled") {
          emailOrderAfterResponse(order, order.status);
        }
        refreshStorefront(); // stock may have moved
      }
    }

    if (!order) {
      return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    }
    return NextResponse.json({ order });
  } catch (err) {
    if (err instanceof InsufficientStockError) {
      // Reopening a cancelled order whose stock has been sold since.
      const order = await findByCode(code).catch(() => null);
      const name = order?.items.find((it) => it.pinId === err.productId)?.name;
      return insufficientStockResponse(err, name);
    }
    console.error("[api/admin/orders/code] update failed", err);
    return NextResponse.json(
      { error: "Não foi possível atualizar o pedido." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const { code } = await params;

  try {
    if (!(await deleteOrder(code))) {
      return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    }
    refreshStorefront(); // its stock is back on sale
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[api/admin/orders/code] delete failed", err);
    return NextResponse.json(
      { error: "Não foi possível apagar o pedido." },
      { status: 500 }
    );
  }
}
