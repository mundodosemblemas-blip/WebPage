"use client";

// Admin order list. Confirming an order is the action that closes the customer
// edit window, so it is the primary control here. Recording the transfer
// ("Marcar como pago") is the other: an order not marked paid by its deadline
// is cancelled automatically and its stock released.

import { useCallback, useEffect, useState } from "react";
import { normalizeCVPhone } from "@/lib/phone";
import {
  ORDER_STATUSES,
  ORDER_STATUS_BADGE,
  ORDER_STATUS_LABEL,
  PAYMENT_DAYS,
  formatCVE,
  formatDateTime as formatDate,
  isAwaitingPayment,
  orderCount,
  orderStatusLabel,
  orderSubtotal,
  orderTotal,
  type Order,
  type OrderStatus,
} from "@/lib/types";

// "unpaid" is worked out here rather than by the API: it cuts across statuses.
type Filter = "all" | "unpaid" | OrderStatus;

const DAY_MS = 24 * 60 * 60 * 1000;

export default function OrdersPanel() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const load = useCallback(async (which: Filter) => {
    setLoading(true);
    setError("");
    try {
      const qs = which === "all" || which === "unpaid" ? "" : "?status=" + which;
      const res = await fetch("/api/admin/orders" + qs);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Não foi possível carregar os pedidos.");
        return;
      }
      setOrders(
        which === "unpaid" ? (data.orders as Order[]).filter(isAwaitingPayment) : data.orders
      );
    } catch {
      setError("Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(filter);
  }, [filter, load]);

  // Confirming or cancelling emails the customer (sent by the API route), so
  // they learn the order is now locked without having to check the site.
  async function changeStatus(code: string, status: OrderStatus) {
    const label = (ORDER_STATUS_LABEL[status] ?? status).toLowerCase();
    if (!confirm("Marcar o pedido " + code + " como " + label + "?")) return;
    await patch(code, { status });
  }

  async function setPaid(o: Order, paid: boolean) {
    const question = paid
      ? "Confirmar que o pagamento do pedido " + o.code + " (" + formatCVE(orderTotal(o)) + ") chegou?"
      : "Desmarcar o pagamento do pedido " + o.code + "? Volta a contar o prazo de pagamento.";
    if (!confirm(question)) return;
    await patch(o.code, { paid });
  }

  // The proof lives in a private bucket: ask for a link that works for a few
  // minutes and open it.
  async function viewProof(o: Order) {
    // Opened before the request so the browser does not treat it as a pop-up.
    const win = window.open("", "_blank");
    try {
      const res = await fetch("/api/admin/orders/" + o.code + "/proof");
      const data = await res.json();
      if (!res.ok) {
        win?.close();
        alert(data.error ?? "Não foi possível abrir o comprovativo.");
        return;
      }
      if (win) win.location.href = data.url;
      else window.location.href = data.url;
    } catch {
      win?.close();
      alert("Falha de ligação.");
    }
  }

  async function editShipping(o: Order) {
    const current = o.shippingPrice === null || o.shippingPrice === undefined ? "" : String(o.shippingPrice);
    const value = prompt(
      "Portes para " + (o.island ?? "este pedido") + " (CVE). Deixe vazio para \"a combinar\".",
      current
    );
    if (value === null) return;
    await patch(o.code, { shippingPrice: value.trim() === "" ? null : value.trim() });
  }

  async function extend(o: Order) {
    if (!confirm("Dar mais " + PAYMENT_DAYS + " dias, a contar de agora, para pagar o pedido " + o.code + "?")) return;
    await patch(o.code, { extendPayment: true });
  }

  async function patch(code: string, body: Record<string, unknown>) {
    setWorking(code);
    try {
      const res = await fetch("/api/admin/orders/" + code, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        // A 409 "insufficient" (reopening an order whose stock has been sold
        // since) comes with a ready-made message.
        alert(data.message ?? data.error ?? "Não foi possível atualizar o pedido.");
        return;
      }
      setOrders((list) =>
        list.map((o) => (o.code === code ? (data.order as Order) : o))
      );
    } catch {
      alert("Falha de ligação.");
    } finally {
      setWorking(null);
    }
  }

  async function remove(code: string) {
    if (!confirm("Apagar o pedido " + code + "? Esta ação não pode ser desfeita."))
      return;
    setWorking(code);
    try {
      const res = await fetch("/api/admin/orders/" + code, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        alert(data.error ?? "Não foi possível apagar o pedido.");
        return;
      }
      setOrders((list) => list.filter((o) => o.code !== code));
    } catch {
      alert("Falha de ligação.");
    } finally {
      setWorking(null);
    }
  }

  const grandTotal = orders.reduce((s, o) => s + orderTotal(o), 0);
  const grandItems = orders.reduce((s, o) => s + orderCount(o), 0);
  const pendingCount = orders.filter((o) => o.status === "pending").length;
  const unpaidCount = orders.filter(isAwaitingPayment).length;

  return (
    <div className="flex flex-col gap-4">
      {/* Summary */}
      <div className="flex flex-wrap gap-3">
        <Stat label="Pedidos" value={String(orders.length)} />
        <Stat label="Por confirmar" value={String(pendingCount)} />
        <Stat label="Por pagar" value={String(unpaidCount)} />
        <Stat label="Itens" value={String(grandItems)} />
        <Stat label="Total" value={formatCVE(grandTotal)} />
      </div>

      {/* Status filter */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {([{ value: "all", label: "Todos" }, { value: "unpaid", label: "Por pagar" }, ...ORDER_STATUSES] as {
          value: Filter;
          label: string;
        }[]).map((s) => (
          <button
            key={s.value}
            onClick={() => setFilter(s.value)}
            className={
              "px-4 py-2 rounded-full font-label-md text-label-md whitespace-nowrap transition-colors " +
              (filter === s.value
                ? "bg-primary text-on-primary"
                : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container")
            }
          >
            {s.label}
          </button>
        ))}
        <button
          onClick={() => load(filter)}
          className="ml-auto flex items-center gap-1 text-primary font-label-sm text-label-sm px-2 py-1 rounded-lg hover:bg-surface-container-low flex-none"
        >
          <span className="material-symbols-outlined text-[18px]">refresh</span>
          Atualizar
        </button>
      </div>

      {loading && (
        <p className="text-center text-on-surface-variant py-10">
          A carregar pedidos…
        </p>
      )}

      {error && (
        <div className="text-center py-10">
          <p className="text-error mb-3">{error}</p>
          <button
            onClick={() => load(filter)}
            className="bg-primary text-on-primary px-4 py-2 rounded-lg font-label-md text-label-md"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {!loading && !error && orders.length === 0 && (
        <p className="text-center text-on-surface-variant py-8">
          Nenhum pedido para mostrar.
        </p>
      )}

      {!loading &&
        !error &&
        orders.map((o) => {
          const open = expanded === o.code;
          const busy = working === o.code;
          return (
            <div
              key={o.code}
              className="bg-surface-container-lowest rounded-xl card-shadow overflow-hidden"
            >
              <button
                onClick={() => setExpanded(open ? null : o.code)}
                className="w-full text-left p-4 flex items-center gap-3"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-label-md text-label-md text-primary">
                      {o.code}
                    </span>
                    <span
                      className={
                        "px-2 py-0.5 rounded-full font-label-sm text-[10px] uppercase tracking-wide " +
                        (ORDER_STATUS_BADGE[o.status] ?? "")
                      }
                    >
                      {orderStatusLabel(o)}
                    </span>
                    <PaymentChip order={o} />
                    {o.proofUploadedAt && !o.paidAt && (
                      <span className="px-2 py-0.5 rounded-full font-label-sm text-[10px] uppercase tracking-wide bg-secondary-container text-on-secondary-container">
                        comprovativo
                      </span>
                    )}
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      {formatDate(o.createdAt)}
                    </span>
                  </div>
                  <div className="font-body-md text-body-md text-on-surface truncate">
                    {o.name ? o.name + " · " : ""}
                    {o.email}
                  </div>
                  <div className="font-label-sm text-label-sm text-on-surface-variant truncate">
                    {o.phone}
                    {o.club ? " · " + o.club : ""} · {orderCount(o)} itens
                  </div>
                </div>
                <div className="text-right flex-none">
                  <div className="font-label-md text-label-md text-on-surface">
                    {formatCVE(orderTotal(o))}
                  </div>
                  <span className="material-symbols-outlined text-on-surface-variant">
                    {open ? "expand_less" : "expand_more"}
                  </span>
                </div>
              </button>

              {open && (
                <div className="px-4 pb-4 border-t border-surface-variant">
                  <div className="py-2 flex flex-col gap-1">
                    {o.items.map((it) => (
                      <div
                        key={it.pinId}
                        className="flex items-center justify-between font-body-md text-body-md"
                      >
                        <span className="text-on-surface">
                          {it.name ?? it.pinId}
                          <span className="text-on-surface-variant">
                            {" "}
                            x {it.qty}
                          </span>
                          {it.source === "batch" && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm text-[10px]">
                              pré-venda{it.batchName ? ": " + it.batchName : ""}
                            </span>
                          )}
                          {it.source === "stock" && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-primary-container text-on-primary-container font-label-sm text-[10px]">
                              stock
                            </span>
                          )}
                        </span>
                        <span className="text-on-surface-variant">
                          {formatCVE((it.price ?? 0) * it.qty)}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between font-body-md text-body-md pt-1 border-t border-outline-variant/30">
                      <span className="text-on-surface-variant">Produtos</span>
                      <span className="text-on-surface-variant">{formatCVE(orderSubtotal(o))}</span>
                    </div>
                    <div className="flex items-center justify-between font-body-md text-body-md">
                      <button
                        onClick={() => editShipping(o)}
                        disabled={busy}
                        className="text-primary hover:underline flex items-center gap-1"
                        title="Alterar portes"
                      >
                        Portes
                        <span className="material-symbols-outlined text-[16px]">edit</span>
                      </button>
                      <span className={o.shippingPrice == null ? "text-tertiary" : "text-on-surface-variant"}>
                        {o.shippingPrice == null ? "a combinar" : formatCVE(o.shippingPrice)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-body-md text-body-md font-semibold">
                      <span className="text-on-surface">Total</span>
                      <span className="text-on-surface">{formatCVE(orderTotal(o))}</span>
                    </div>
                  </div>

                  {(o.island || o.address || o.notes) && (
                    <div className="mt-2 bg-surface-container-low rounded-lg p-3 font-body-md text-body-md flex flex-col gap-0.5">
                      <div className="flex items-center gap-1.5 font-label-md text-label-md text-on-surface">
                        <span className="material-symbols-outlined text-[18px]">
                          {o.shippingMethod === "pickup" ? "storefront" : "local_shipping"}
                        </span>
                        {[o.shippingLabel ?? "Entrega a combinar", o.island].filter(Boolean).join(" — ")}
                      </div>
                      {o.address && <p className="text-on-surface whitespace-pre-line">{o.address}</p>}
                      {o.notes && <p className="text-on-surface-variant whitespace-pre-line">Notas: {o.notes}</p>}
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap gap-3 font-label-md text-label-md">
                    <a
                      href={"https://wa.me/238" + normalizeCVPhone(o.phone)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-primary hover:underline"
                    >
                      <span className="material-symbols-outlined text-[18px]">chat</span>
                      WhatsApp
                    </a>
                    <a href={"mailto:" + o.email} className="flex items-center gap-1 text-primary hover:underline">
                      <span className="material-symbols-outlined text-[18px]">mail</span>
                      E-mail
                    </a>
                    {o.proofUploadedAt && (
                      <button onClick={() => viewProof(o)} className="flex items-center gap-1 text-primary hover:underline">
                        <span className="material-symbols-outlined text-[18px]">receipt</span>
                        Ver comprovativo
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 mt-3">
                    {o.status !== "cancelled" && (
                      <button
                        onClick={() => setPaid(o, !o.paidAt)}
                        disabled={busy}
                        className={
                          "flex items-center gap-1 font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50 active:scale-95 transition-transform " +
                          (o.paidAt
                            ? "bg-surface-container-high text-on-surface"
                            : "bg-secondary-container text-on-secondary-container")
                        }
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          {o.paidAt ? "money_off" : "paid"}
                        </span>
                        {o.paidAt ? "Desmarcar pago" : "Marcar como pago"}
                      </button>
                    )}
                    {isAwaitingPayment(o) && o.paymentDueAt && (
                      <button
                        onClick={() => extend(o)}
                        disabled={busy}
                        className="flex items-center gap-1 bg-surface-container-high text-on-surface font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50"
                        title={"Novo prazo: " + PAYMENT_DAYS + " dias a partir de agora"}
                      >
                        <span className="material-symbols-outlined text-[18px]">more_time</span>
                        Prolongar prazo
                      </button>
                    )}
                    {(o.status === "pending" || o.status === "confirmed") && (
                      <button
                        onClick={() => changeStatus(o.code, "shipped")}
                        disabled={busy}
                        className="flex items-center gap-1 bg-primary text-on-primary font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50 active:scale-95 transition-transform"
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          {o.shippingMethod === "pickup" ? "storefront" : "local_shipping"}
                        </span>
                        {o.shippingMethod === "pickup" ? "Pronto para levantar" : "Marcar enviado"}
                      </button>
                    )}
                    {o.status === "shipped" && (
                      <button
                        onClick={() => changeStatus(o.code, "delivered")}
                        disabled={busy}
                        className="flex items-center gap-1 bg-primary text-on-primary font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50 active:scale-95 transition-transform"
                      >
                        <span className="material-symbols-outlined text-[18px]">done_all</span>
                        Marcar entregue
                      </button>
                    )}
                    {o.status === "pending" && (
                      <button
                        onClick={() => changeStatus(o.code, "confirmed")}
                        disabled={busy}
                        className="flex items-center gap-1 bg-primary text-on-primary font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50 active:scale-95 transition-transform"
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          check_circle
                        </span>
                        Confirmar
                      </button>
                    )}
                    {o.status !== "pending" && (
                      <button
                        onClick={() => changeStatus(o.code, "pending")}
                        disabled={busy}
                        className="flex items-center gap-1 bg-surface-container-high text-on-surface font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50"
                        title="Devolve o pedido ao cliente para edição"
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          lock_open
                        </span>
                        Reabrir
                      </button>
                    )}
                    {o.status !== "cancelled" && (
                      <button
                        onClick={() => changeStatus(o.code, "cancelled")}
                        disabled={busy}
                        className="flex items-center gap-1 bg-surface-container-high text-on-surface-variant font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          block
                        </span>
                        Cancelar
                      </button>
                    )}
                    <button
                      onClick={() => remove(o.code)}
                      disabled={busy}
                      className="flex items-center gap-1 text-error font-label-md text-label-md px-3 py-2 rounded-xl hover:bg-error-container/40 disabled:opacity-50 ml-auto"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        delete
                      </span>
                      Apagar
                    </button>
                  </div>

                  <p className="font-label-sm text-label-sm text-on-surface-variant mt-2 flex flex-col gap-0.5">
                    {o.confirmedAt && <span>Confirmado em {formatDate(o.confirmedAt)}</span>}
                    {o.paidAt && <span>Pago em {formatDate(o.paidAt)}</span>}
                    {isAwaitingPayment(o) && o.paymentDueAt && (
                      <span>
                        Prazo de pagamento: {formatDate(o.paymentDueAt)} — depois disso é
                        cancelado e o stock libertado.
                      </span>
                    )}
                    {isAwaitingPayment(o) && !o.paymentDueAt && (
                      <span>Pedido anterior ao controlo de stock: sem prazo de pagamento.</span>
                    )}
                    {o.status === "cancelled" && o.cancelReason === "expired" && (
                      <span>Cancelado automaticamente por falta de pagamento.</span>
                    )}
                  </p>
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}

// "Pago", or the deadline — in red once less than a day is left.
function PaymentChip({ order: o }: { order: Order }) {
  if (o.paidAt) {
    return (
      <span className="px-2 py-0.5 rounded-full font-label-sm text-[10px] uppercase tracking-wide bg-primary text-on-primary">
        Pago
      </span>
    );
  }
  if (!isAwaitingPayment(o) || !o.paymentDueAt) return null;
  const urgent = new Date(o.paymentDueAt).getTime() - Date.now() < DAY_MS;
  return (
    <span
      className={
        "px-2 py-0.5 rounded-full font-label-sm text-[10px] tracking-wide " +
        (urgent
          ? "bg-error-container text-on-error-container"
          : "bg-surface-container-high text-on-surface-variant")
      }
    >
      pagar até {formatDate(o.paymentDueAt)}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex-1 min-w-[130px] bg-surface-container-lowest rounded-xl card-shadow p-4">
      <div className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
        {label}
      </div>
      <div className="font-headline-md text-headline-md text-primary">
        {value}
      </div>
    </div>
  );
}
