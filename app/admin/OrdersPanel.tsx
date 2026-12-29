"use client";

// Orders. The list answers "what needs doing?": filters with counts (to
// confirm, proofs to check, to ship…), a search, and each order's state at a
// glance. Opening an order shows everything about it in a side panel with the
// obvious next step as the main button — confirm, record the payment, ship,
// deliver — and the rarer actions underneath.
//
// Recording the payment matters: an order not marked paid by its deadline is
// cancelled automatically and its stock released. Confirming, shipping and
// cancelling email the customer (sent by the API).

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { formatCVPhone, normalizeCVPhone } from "@/lib/phone";
import {
  ORDER_CHANNELS,
  PAYMENT_DAYS,
  PAYMENT_METHODS,
  foldText,
  formatDateTime,
  hasReceipt,
  isAwaitingPayment,
  orderCount,
  orderStatusLabel,
  orderSubtotal,
  orderTotal,
  receiptHref,
  type Order,
  type OrderStatus,
} from "@/lib/types";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, Segmented, Sheet, cx, inputCls, money } from "./ui";

type Filter = "todo" | "pending" | "proof" | "unpaid" | "toship" | "shipped" | "delivered" | "cancelled" | "all";

const FILTERS: { value: Filter; label: string; test: (o: Order) => boolean }[] = [
  { value: "todo", label: "Por tratar", test: (o) => needsAction(o) },
  { value: "pending", label: "Por confirmar", test: (o) => o.status === "pending" },
  { value: "proof", label: "Comprovativo", test: (o) => Boolean(o.proofUploadedAt) && !o.paidAt && o.status !== "cancelled" },
  { value: "unpaid", label: "Por pagar", test: (o) => isAwaitingPayment(o) },
  { value: "toship", label: "Por enviar", test: (o) => Boolean(o.paidAt) && (o.status === "pending" || o.status === "confirmed") },
  { value: "shipped", label: "Enviados", test: (o) => o.status === "shipped" },
  { value: "delivered", label: "Entregues", test: (o) => o.status === "delivered" },
  { value: "cancelled", label: "Cancelados", test: (o) => o.status === "cancelled" },
  { value: "all", label: "Todos", test: () => true },
];

// Something for the admin to do: confirm it, check a proof, or ship it.
function needsAction(o: Order): boolean {
  if (o.status === "cancelled" || o.status === "delivered" || o.status === "shipped") return false;
  return o.status === "pending" || Boolean(o.proofUploadedAt && !o.paidAt) || Boolean(o.paidAt);
}

const STATUS_TONE: Record<OrderStatus, "neutral" | "info" | "good" | "warn" | "bad" | "accent"> = {
  pending: "warn",
  confirmed: "info",
  shipped: "accent",
  delivered: "good",
  cancelled: "bad",
};

function PaymentBadge({ order: o }: { order: Order }) {
  if (o.paidAt) return <Badge tone="good" icon="paid">Pago</Badge>;
  if (o.status === "cancelled") return null;
  if (o.proofUploadedAt) return <Badge tone="info" icon="receipt">Comprovativo</Badge>;
  if (!o.paymentDueAt) return <Badge>Por pagar</Badge>;
  const urgent = new Date(o.paymentDueAt).getTime() - Date.now() < 864e5;
  return (
    <Badge tone={urgent ? "bad" : "neutral"} icon="schedule">
      até {formatDateTime(o.paymentDueAt).slice(0, 5)}
    </Badge>
  );
}

function channelIcon(o: Order): string {
  return ORDER_CHANNELS.find((c) => c.value === (o.channel ?? "site"))?.icon ?? "language";
}

function Panel() {
  const params = useSearchParams();
  const initial = (FILTERS.some((f) => f.value === params.get("f")) ? params.get("f") : "todo") as Filter;
  const [filter, setFilter] = useState<Filter>(initial);
  const [orders, setOrders] = useState<Order[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openCode, setOpenCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/orders");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível carregar os pedidos.");
      setOrders(data.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.value, orders.filter(f.test).length])), [orders]);

  const shown = useMemo(() => {
    const test = FILTERS.find((f) => f.value === filter)!.test;
    const needle = foldText(query.trim());
    const digits = normalizeCVPhone(query);
    return orders.filter((o) => {
      if (!test(o)) return false;
      if (!needle) return true;
      return (
        foldText(o.code).includes(needle) ||
        foldText(o.name ?? "").includes(needle) ||
        foldText(o.email).includes(needle) ||
        foldText(o.club ?? "").includes(needle) ||
        (digits.length >= 3 && normalizeCVPhone(o.phone).includes(digits))
      );
    });
  }, [orders, filter, query]);

  const open = orders.find((o) => o.code === openCode) ?? null;
  const replace = (o: Order) => setOrders((list) => list.map((x) => (x.code === o.code ? o : x)));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Pedidos"
        description="Confirme, registe o pagamento e envie. O cliente recebe um e-mail a cada passo."
        actions={
          <>
            <Button icon="refresh" onClick={load}>
              Atualizar
            </Button>
            <Link href="/admin/pedidos/novo" className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 min-h-[42px] bg-primary text-white font-semibold text-[14px] shadow-sm">
              <span className="material-symbols-outlined text-[20px]">add</span>
              Novo pedido
            </Link>
          </>
        }
      />

      <Segmented
        label="Filtrar pedidos"
        value={filter}
        onChange={setFilter}
        options={FILTERS.map((f) => ({
          value: f.value,
          label: f.label,
          count: f.value === "all" || f.value === "delivered" || f.value === "cancelled" ? undefined : counts[f.value],
        }))}
      />

      <div className="relative">
        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]">search</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Procurar por código, nome, telefone ou e-mail"
          aria-label="Procurar pedidos"
          className={inputCls + " pl-10"}
        />
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {loading && orders.length === 0 && <Loading />}

      {!loading && shown.length === 0 && !error && (
        <Card>
          <EmptyState icon={filter === "todo" ? "task_alt" : "receipt_long"} title={filter === "todo" ? "Nada por tratar" : "Nenhum pedido aqui"}>
            {query ? "Nenhum pedido corresponde à procura." : filter === "todo" ? "Todos os pedidos estão em dia." : undefined}
          </EmptyState>
        </Card>
      )}

      {shown.length > 0 && (
        <Card padded={false}>
          {/* Computer: table */}
          <div className="hidden md:block">
            <table className="w-full text-[14px]">
              <thead>
                <tr className="text-left text-[12px] text-on-surface-variant uppercase tracking-wide border-b border-outline-variant/50">
                  <th className="pl-5 py-3 font-semibold">Pedido</th>
                  <th className="py-3 pr-3 font-semibold">Cliente</th>
                  <th className="py-3 pr-3 font-semibold">Estado</th>
                  <th className="py-3 pr-3 font-semibold">Pagamento</th>
                  <th className="py-3 pr-5 font-semibold text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40">
                {shown.map((o) => (
                  <tr key={o.code} onClick={() => setOpenCode(o.code)} className="cursor-pointer hover:bg-surface-container-low/60">
                    <td className="pl-5 py-3">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[18px] text-on-surface-variant" title={o.channel}>
                          {channelIcon(o)}
                        </span>
                        <button type="button" className="font-bold text-primary hover:underline" onClick={() => setOpenCode(o.code)}>
                          {o.code}
                        </button>
                      </div>
                      <div className="text-[12px] text-on-surface-variant">{formatDateTime(o.createdAt)}</div>
                    </td>
                    <td className="py-3 pr-3 max-w-[260px]">
                      <div className="font-semibold truncate">{o.name || o.email || formatCVPhone(o.phone)}</div>
                      <div className="text-[12px] text-on-surface-variant truncate">
                        {[o.island, orderCount(o) + " itens"].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <Badge tone={STATUS_TONE[o.status]}>{orderStatusLabel(o)}</Badge>
                    </td>
                    <td className="py-3 pr-3">
                      <PaymentBadge order={o} />
                    </td>
                    <td className="py-3 pr-5 text-right font-bold whitespace-nowrap">{money(orderTotal(o))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: cards */}
          <ul className="md:hidden divide-y divide-outline-variant/40">
            {shown.map((o) => (
              <li key={o.code}>
                <button type="button" onClick={() => setOpenCode(o.code)} className="w-full text-left p-4 flex flex-col gap-1.5 active:bg-surface-container-low">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-on-surface-variant">{channelIcon(o)}</span>
                    <span className="font-bold text-primary">{o.code}</span>
                    <span className="ml-auto font-bold">{money(orderTotal(o))}</span>
                  </div>
                  <div className="text-[14px] font-semibold truncate">{o.name || o.email || formatCVPhone(o.phone)}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={STATUS_TONE[o.status]}>{orderStatusLabel(o)}</Badge>
                    <PaymentBadge order={o} />
                    <span className="text-[12px] text-on-surface-variant ml-auto">{formatDateTime(o.createdAt)}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {open && <OrderSheet order={open} onClose={() => setOpenCode(null)} onChange={replace} onDeleted={() => { setOpenCode(null); load(); }} />}
    </div>
  );
}

export default function OrdersPanel() {
  return (
    <Suspense fallback={<Loading />}>
      <Panel />
    </Suspense>
  );
}

// ---------------------------------------------------------------------------
// One order
// ---------------------------------------------------------------------------

function OrderSheet({
  order: o,
  onClose,
  onChange,
  onDeleted,
}: {
  order: Order;
  onClose: () => void;
  onChange: (o: Order) => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shippingDraft, setShippingDraft] = useState<string | null>(null);

  async function patch(body: Record<string, unknown>, question?: string) {
    if (question && !confirm(question)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/orders/" + o.code, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.error ?? "Não foi possível atualizar o pedido.");
      onChange(data.order as Order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm("Apagar o pedido " + o.code + "? O stock volta a ficar disponível. Não pode ser desfeito.")) return;
    setBusy(true);
    const res = await fetch("/api/admin/orders/" + o.code, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setError((await res.json()).error ?? "Não foi possível apagar.");
    onDeleted();
  }

  async function viewProof() {
    const win = window.open("", "_blank");
    try {
      const res = await fetch("/api/admin/orders/" + o.code + "/proof");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível abrir o comprovativo.");
      if (win) win.location.href = data.url;
      else window.location.href = data.url;
    } catch (err) {
      win?.close();
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    }
  }

  // The one thing to do next, as the main button.
  const pickup = o.shippingMethod === "pickup";
  let next: { label: string; icon: string; run: () => void } | null = null;
  if (o.status !== "cancelled") {
    if (o.status === "pending" && !o.paidAt && !o.proofUploadedAt) {
      next = { label: "Confirmar pedido", icon: "check_circle", run: () => patch({ status: "confirmed" }, "Confirmar o pedido " + o.code + "? O cliente deixa de o poder alterar.") };
    } else if (!o.paidAt && (o.status === "pending" || o.status === "confirmed")) {
      next = { label: "Marcar como pago", icon: "paid", run: () => patch({ paid: true }, "O pagamento de " + money(orderTotal(o)) + " chegou?") };
    } else if (o.status === "pending" || o.status === "confirmed") {
      next = { label: pickup ? "Pronto para levantar" : "Marcar enviado", icon: pickup ? "storefront" : "local_shipping", run: () => patch({ status: "shipped" }) };
    } else if (o.status === "shipped") {
      next = { label: "Marcar entregue", icon: "done_all", run: () => patch({ status: "delivered" }) };
    }
  }

  const steps = [
    { label: "Recebido", at: o.createdAt },
    { label: "Confirmado", at: o.confirmedAt },
    { label: "Pago", at: o.paidAt },
    { label: pickup ? "Pronto" : "Enviado", at: o.shippedAt },
    { label: "Entregue", at: o.deliveredAt },
  ];
  const whatsapp = "https://wa.me/238" + normalizeCVPhone(o.phone);

  return (
    <Sheet
      open
      title={"Pedido " + o.code}
      onClose={onClose}
      footer={
        <>
          {error && <span className="text-error text-[13px] w-full sm:w-auto sm:mr-auto">{error}</span>}
          {next ? (
            <Button variant="primary" icon={next.icon} onClick={next.run} disabled={busy} className="w-full sm:w-auto">
              {next.label}
            </Button>
          ) : (
            <Button onClick={onClose} className="w-full sm:w-auto">
              Fechar
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[o.status]}>{orderStatusLabel(o)}</Badge>
          <PaymentBadge order={o} />
          <Badge icon={channelIcon(o)}>{ORDER_CHANNELS.find((c) => c.value === (o.channel ?? "site"))?.label}</Badge>
          {o.paymentMethod && <Badge>{PAYMENT_METHODS.find((m) => m.value === o.paymentMethod)?.label}</Badge>}
        </div>

        {o.status !== "cancelled" && (
          <ol className="grid grid-cols-5 gap-1 text-center">
            {steps.map((s) => (
              <li key={s.label} className="flex flex-col items-center gap-1">
                <span className={cx("w-7 h-7 rounded-full grid place-items-center", s.at ? "bg-primary text-white" : "bg-surface-container-high text-outline")}>
                  <span className="material-symbols-outlined text-[16px]">{s.at ? "check" : "radio_button_unchecked"}</span>
                </span>
                <span className={cx("text-[11px] leading-tight", s.at ? "text-on-surface font-semibold" : "text-on-surface-variant")}>{s.label}</span>
                {s.at && <span className="text-[10px] text-on-surface-variant leading-tight">{formatDateTime(s.at).slice(0, 5)}</span>}
              </li>
            ))}
          </ol>
        )}

        {o.proofUploadedAt && !o.paidAt && (
          <div className="bg-primary-container/50 rounded-xl p-3 flex items-center gap-3">
            <span className="material-symbols-outlined text-primary">receipt</span>
            <span className="flex-1 text-[14px]">Comprovativo enviado em {formatDateTime(o.proofUploadedAt)}.</span>
            <Button size="sm" variant="primary" onClick={viewProof}>
              Ver
            </Button>
          </div>
        )}
        {hasReceipt(o) && (
          <div className="bg-primary-container/50 rounded-xl p-3 flex items-center gap-3">
            <span className="material-symbols-outlined text-primary">receipt_long</span>
            <span className="flex-1 text-[14px]">Pago em {formatDateTime(o.paidAt)}.</span>
            <Button size="sm" variant="primary" onClick={() => window.open(receiptHref(o.code), "_blank", "noopener")}>
              Ver recibo
            </Button>
          </div>
        )}
        {isAwaitingPayment(o) && o.paymentDueAt && !o.proofUploadedAt && (
          <p className="text-[13px] text-on-surface-variant">
            Prazo de pagamento: <strong>{formatDateTime(o.paymentDueAt)}</strong>. Depois disso é cancelado e o stock libertado.
          </p>
        )}
        {o.status === "cancelled" && o.cancelReason === "expired" && (
          <p className="text-[13px] text-error">Cancelado automaticamente: não foi pago dentro do prazo.</p>
        )}

        <Card title="Cliente" className="shadow-none">
          <div className="flex flex-col gap-1 text-[14px]">
            <div className="font-semibold">{o.name || "—"}{o.club ? " · " + o.club : ""}</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <a href={"tel:+238" + normalizeCVPhone(o.phone)} className="text-primary hover:underline flex items-center gap-1">
                <span className="material-symbols-outlined text-[18px]">call</span>
                {formatCVPhone(o.phone)}
              </a>
              <a href={whatsapp} target="_blank" rel="noreferrer" className="text-primary hover:underline flex items-center gap-1">
                <span className="material-symbols-outlined text-[18px]">chat</span>
                WhatsApp
              </a>
              {o.email && (
                <a href={"mailto:" + o.email} className="text-primary hover:underline flex items-center gap-1 break-all">
                  <span className="material-symbols-outlined text-[18px]">mail</span>
                  {o.email}
                </a>
              )}
            </div>
          </div>
        </Card>

        <Card title="Entrega" className="shadow-none">
          <div className="text-[14px] flex flex-col gap-1">
            <div className="font-semibold">{[o.shippingLabel ?? "A combinar", o.island].filter(Boolean).join(" — ")}</div>
            {o.address && <div className="whitespace-pre-line">{o.address}</div>}
            {o.notes && <div className="text-on-surface-variant whitespace-pre-line">Notas: {o.notes}</div>}
          </div>
        </Card>

        <Card title={"Itens (" + orderCount(o) + ")"} className="shadow-none" padded={false}>
          <ul className="divide-y divide-outline-variant/40">
            {o.items.map((it) => (
              <li key={it.pinId} className="px-4 sm:px-5 py-2.5 flex items-center gap-2 text-[14px]">
                <span className="flex-1 min-w-0">
                  <span className="font-semibold">{it.name ?? it.pinId}</span>
                  <span className="text-on-surface-variant"> × {it.qty}</span>
                  {it.source === "batch" && <span className="ml-2"><Badge tone="warn">pré-venda{it.batchName ? ": " + it.batchName : ""}</Badge></span>}
                  {it.source === "stock" && <span className="ml-2"><Badge tone="info">stock</Badge></span>}
                </span>
                <span className="whitespace-nowrap">{money((it.price ?? 0) * it.qty)}</span>
              </li>
            ))}
          </ul>
          <div className="px-4 sm:px-5 py-3 border-t border-outline-variant/40 flex flex-col gap-1 text-[14px]">
            <div className="flex justify-between text-on-surface-variant">
              <span>Produtos</span>
              <span>{money(orderSubtotal(o))}</span>
            </div>
            <div className="flex justify-between items-center gap-2 text-on-surface-variant">
              <span>Portes</span>
              {shippingDraft === null ? (
                <button type="button" onClick={() => setShippingDraft(o.shippingPrice == null ? "" : String(o.shippingPrice))} className="flex items-center gap-1 text-primary hover:underline">
                  {o.shippingPrice == null ? "a combinar" : money(o.shippingPrice)}
                  <span className="material-symbols-outlined text-[16px]">edit</span>
                </button>
              ) : (
                <span className="flex items-center gap-1">
                  <input inputMode="numeric" value={shippingDraft} onChange={(e) => setShippingDraft(e.target.value)} placeholder="a combinar" aria-label="Portes em CVE" className={inputCls + " w-28"} autoFocus />
                  <Button size="sm" variant="primary" disabled={busy} onClick={async () => { await patch({ shippingPrice: shippingDraft.trim() === "" ? null : shippingDraft.trim() }); setShippingDraft(null); }}>
                    OK
                  </Button>
                </span>
              )}
            </div>
            <div className="flex justify-between text-[17px] font-extrabold pt-1">
              <span>Total</span>
              <span>{money(orderTotal(o))}</span>
            </div>
          </div>
        </Card>

        <div className="flex flex-col gap-2">
          <h3 className="text-[13px] font-bold text-on-surface-variant uppercase tracking-wide">Outras ações</h3>
          <div className="flex flex-wrap gap-2">
            {o.status === "pending" && (o.paidAt || o.proofUploadedAt) && (
              <Button size="sm" icon="check_circle" disabled={busy} onClick={() => patch({ status: "confirmed" })}>
                Confirmar
              </Button>
            )}
            {o.status !== "cancelled" && !o.paidAt && o.proofUploadedAt && (
              <Button size="sm" icon="paid" disabled={busy} onClick={() => patch({ paid: true }, "O pagamento de " + money(orderTotal(o)) + " chegou?")}>
                Marcar como pago
              </Button>
            )}
            {isAwaitingPayment(o) && o.paymentDueAt && (
              <Button size="sm" icon="more_time" disabled={busy} onClick={() => patch({ extendPayment: true }, "Dar mais " + PAYMENT_DAYS + " dias, a contar de agora, para pagar?")}>
                Prolongar prazo
              </Button>
            )}
            {o.paidAt && o.status !== "cancelled" && (
              <Button size="sm" icon="money_off" disabled={busy} onClick={() => patch({ paid: false }, "Desmarcar o pagamento? O prazo de pagamento volta a contar.")}>
                Desmarcar pago
              </Button>
            )}
            {(o.status === "confirmed" || o.status === "shipped" || o.status === "delivered") && (
              <Button size="sm" icon="undo" disabled={busy} onClick={() => patch({ status: o.status === "confirmed" ? "pending" : o.status === "shipped" ? "confirmed" : "shipped" })}>
                Voltar um passo
              </Button>
            )}
            {o.status === "cancelled" ? (
              <Button size="sm" icon="restart_alt" disabled={busy} onClick={() => patch({ status: "pending" }, "Reabrir o pedido? O stock volta a ser reservado.")}>
                Reabrir
              </Button>
            ) : (
              <Button size="sm" icon="block" disabled={busy} onClick={() => patch({ status: "cancelled" }, "Cancelar o pedido " + o.code + "? O stock volta a ficar disponível e o cliente é avisado.")}>
                Cancelar pedido
              </Button>
            )}
            <Button size="sm" variant="danger" icon="delete" disabled={busy} onClick={remove}>
              Apagar
            </Button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
