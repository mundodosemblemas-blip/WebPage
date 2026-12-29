"use client";

// An order taken by phone, WhatsApp or in person. It reserves stock exactly
// like an order from the site (so the shop never sells the same unit twice),
// but email is optional, each line's price can be changed (a club discount),
// shipping can be any amount, and it can be recorded as already paid.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CV_PHONE_PLACEHOLDER, isValidCVPhone } from "@/lib/phone";
import {
  FALLBACK_IMAGE,
  ISLANDS,
  ORDER_CHANNELS,
  PAYMENT_METHODS,
  hasReceipt,
  receiptHref,
  foldText,
  type AdminProduct,
  type Order,
  type OrderChannel,
  type PaymentMethod,
  type ShippingOption,
} from "@/lib/types";
import { Badge, Button, Card, ErrorBox, Field, IconButton, Loading, PageHeader, Segmented, cx, inputCls, money } from "./ui";

type Line = { productId: string; qty: number; price: string };

export default function ManualOrderPanel() {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [shipping, setShipping] = useState<ShippingOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [club, setClub] = useState("");
  const [channel, setChannel] = useState<OrderChannel>("phone");
  const [lines, setLines] = useState<Line[]>([]);
  const [pick, setPick] = useState("");
  const [island, setIsland] = useState("Santiago");
  const [optionId, setOptionId] = useState(""); // "" = custom
  const [customMethod, setCustomMethod] = useState<"pickup" | "delivery">("pickup");
  const [customPrice, setCustomPrice] = useState("0");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [paid, setPaid] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("transfer");
  const [notify, setNotify] = useState(true);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Order | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [p, s] = await Promise.all([fetch("/api/admin/products"), fetch("/api/admin/settings")]);
      if (!p.ok) throw new Error("Não foi possível carregar os produtos.");
      setProducts((await p.json()).products ?? []);
      if (s.ok) {
        const active = ((await s.json()).shipping as ShippingOption[]).filter((o) => o.active);
        setShipping(active);
        // Start on the first way of getting it to the default island.
        setOptionId(active.find((o) => o.island === "Santiago")?.id ?? "");
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const islandOptions = shipping.filter((o) => o.island === island);
  const option = islandOptions.find((o) => o.id === optionId) ?? null;
  const shippingPrice = option ? option.price : customPrice.trim() === "" ? null : Math.max(0, Math.round(Number(customPrice) || 0));
  const subtotal = lines.reduce((s, l) => s + l.qty * (Number(l.price) || 0), 0);

  const candidates = useMemo(() => {
    const needle = foldText(pick.trim());
    if (!needle) return [];
    const taken = new Set(lines.map((l) => l.productId));
    return products.filter((p) => !taken.has(p.id) && foldText(p.name).includes(needle)).slice(0, 8);
  }, [pick, products, lines]);

  function reset() {
    setName("");
    setPhone("");
    setEmail("");
    setClub("");
    setLines([]);
    setAddress("");
    setNotes("");
    setPaid(false);
    setCreated(null);
    setError("");
  }

  async function submit() {
    setError("");
    if (!name.trim()) return setError("Indique o nome do cliente.");
    if (!isValidCVPhone(phone)) return setError("Telefone inválido (número de Cabo Verde, 7 dígitos).");
    if (lines.length === 0) return setError("Adicione pelo menos um produto.");
    setSaving(true);
    try {
      const res = await fetch("/api/admin/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          phone,
          email,
          club,
          channel,
          items: lines.map((l) => ({ productId: l.productId, qty: l.qty, price: l.price })),
          island,
          shippingOptionId: optionId,
          shippingMethod: customMethod,
          shippingPrice: optionId ? undefined : shippingPrice,
          address,
          notes,
          paid,
          paymentMethod: paid ? method : null,
          notify: Boolean(email) && notify,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.error ?? "Não foi possível criar o pedido.");
      setCreated(data.order);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loading />;
  if (loadError) return <ErrorBox message={loadError} onRetry={load} />;

  if (created) {
    return (
      <div className="flex flex-col gap-5 max-w-xl">
        <PageHeader title="Pedido criado" />
        <Card>
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <span className="w-16 h-16 rounded-full bg-[#dcf5e3] grid place-items-center">
              <span className="material-symbols-outlined text-[36px] text-[#15803d]">check</span>
            </span>
            <div className="text-[13px] text-on-surface-variant">Código do pedido</div>
            <div className="text-[28px] font-extrabold tracking-wide text-primary">{created.code}</div>
            <div className="text-[14px] text-on-surface-variant">
              {created.paidAt ? "Registado como pago." : "À espera de pagamento — o stock fica reservado."}
              {created.email && notify ? " O cliente recebe o resumo por e-mail." : ""}
            </div>
            <div className="flex flex-wrap justify-center gap-2 mt-2">
              <Link href="/admin/pedidos" className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 bg-primary text-white font-semibold text-[14px]">
                Ver pedidos
              </Link>
              {hasReceipt(created) && (
                <Button icon="receipt_long" onClick={() => window.open(receiptHref(created.code), "_blank", "noopener")}>
                  Ver recibo
                </Button>
              )}
              <Button icon="add" onClick={reset}>
                Outro pedido
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Novo pedido" description="Para pedidos recebidos por telefone, WhatsApp ou ao balcão. O stock é reservado como num pedido do site." />

      <div className="grid lg:grid-cols-[1fr_320px] gap-5 items-start">
        <div className="flex flex-col gap-5">
          <Card title="Cliente">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Nome *">
                <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} autoComplete="off" />
              </Field>
              <Field label="Telefone *">
                <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={CV_PHONE_PLACEHOLDER} className={inputCls} />
              </Field>
              <Field label="E-mail (opcional)" hint="Sem e-mail, o cliente não recebe mensagens.">
                <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Clube (opcional)">
                <input value={club} onChange={(e) => setClub(e.target.value)} className={inputCls} />
              </Field>
            </div>
            <div className="mt-4">
              <div className="text-[13px] font-semibold mb-1.5">Como chegou o pedido</div>
              <Segmented
                label="Canal"
                value={channel}
                onChange={setChannel}
                options={ORDER_CHANNELS.filter((c) => c.value !== "site").map((c) => ({ value: c.value, label: c.label }))}
              />
            </div>
          </Card>

          <Card title="Produtos">
            <div className="flex flex-col gap-2">
              {lines.map((l, i) => {
                const p = byId.get(l.productId);
                const stock = p?.stockQty ?? null;
                return (
                  <div key={l.productId} className="flex flex-wrap sm:flex-nowrap items-center gap-2 border border-outline-variant/50 rounded-xl p-2.5">
                    <img src={p?.image || FALLBACK_IMAGE} alt="" className="w-10 h-10 rounded-lg object-cover" />
                    <div className="flex-1 min-w-[8rem]">
                      <div className="font-semibold text-[14px] truncate">{p?.name}</div>
                      <div className="flex gap-1.5 mt-0.5">
                        {stock === null ? (
                          <Badge>sem controlo de stock</Badge>
                        ) : stock === 0 ? (
                          <Badge tone="bad">esgotado</Badge>
                        ) : (
                          <Badge tone={stock < l.qty ? "warn" : "good"}>{stock} em stock</Badge>
                        )}
                        {!p?.active && <Badge>oculto na loja</Badge>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <IconButton icon="remove" label="Menos" onClick={() => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))} />
                      <input
                        inputMode="numeric"
                        value={l.qty}
                        onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : x)))}
                        aria-label="Quantidade"
                        className={inputCls + " w-16 text-center"}
                      />
                      <IconButton icon="add" label="Mais" onClick={() => setLines(lines.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))} />
                    </div>
                    <label className="flex items-center gap-1 text-[12px] text-on-surface-variant">
                      Preço
                      <input
                        inputMode="numeric"
                        value={l.price}
                        onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
                        className={cx(inputCls, "w-24", p && Number(l.price) !== p.price && "border-secondary-fixed-dim bg-secondary-fixed/30")}
                      />
                    </label>
                    <IconButton icon="close" label="Retirar" tone="danger" onClick={() => setLines(lines.filter((_, j) => j !== i))} />
                  </div>
                );
              })}
              <div className="relative">
                <input type="search" value={pick} onChange={(e) => setPick(e.target.value)} placeholder="Procurar produto…" className={inputCls} />
                {candidates.length > 0 && (
                  <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-outline-variant rounded-xl shadow-lg overflow-hidden">
                    {candidates.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setLines([...lines, { productId: p.id, qty: 1, price: String(p.price) }]);
                          setPick("");
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-surface-container-low"
                      >
                        <img src={p.image || FALLBACK_IMAGE} alt="" className="w-8 h-8 rounded object-cover" />
                        <span className="flex-1 truncate text-[14px]">{p.name}</span>
                        <span className="text-[12px] text-on-surface-variant">
                          {p.stockQty === null ? "" : p.stockQty + " em stock · "}
                          {money(p.price)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {lines.some((l) => byId.get(l.productId) && Number(l.price) !== byId.get(l.productId)!.price) && (
                <p className="text-[12px] text-on-surface-variant">Os preços a amarelo foram alterados neste pedido.</p>
              )}
            </div>
          </Card>

          <Card title="Entrega">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Ilha">
                <select
                  value={island}
                  onChange={(e) => {
                    setIsland(e.target.value);
                    setOptionId(shipping.find((o) => o.island === e.target.value)?.id ?? "");
                  }}
                  className={inputCls}
                >
                  {ISLANDS.map((i) => (
                    <option key={i}>{i}</option>
                  ))}
                </select>
              </Field>
              <Field label="Como">
                <select value={optionId} onChange={(e) => setOptionId(e.target.value)} className={inputCls}>
                  {islandOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label} — {o.price === null ? "a combinar" : money(o.price)}
                    </option>
                  ))}
                  <option value="">Outro (escrever o valor)</option>
                </select>
              </Field>
              {!optionId && (
                <>
                  <Field label="Tipo">
                    <select value={customMethod} onChange={(e) => setCustomMethod(e.target.value as "pickup" | "delivery")} className={inputCls}>
                      <option value="pickup">Levanta</option>
                      <option value="delivery">Entrega</option>
                    </select>
                  </Field>
                  <Field label="Portes (CVE)" hint="Vazio = a combinar.">
                    <input inputMode="numeric" value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} className={inputCls} />
                  </Field>
                </>
              )}
              <Field label="Morada (se for entrega)" className="sm:col-span-2">
                <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} className={inputCls + " resize-y"} />
              </Field>
              <Field label="Notas" className="sm:col-span-2">
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={inputCls + " resize-y"} />
              </Field>
            </div>
          </Card>
        </div>

        {/* Summary: beside the form on a computer, under it on a phone. */}
        <div className="lg:sticky lg:top-6 flex flex-col gap-4">
          <Card title="Pagamento">
            <label className="flex items-center gap-3 text-[14px] font-semibold cursor-pointer">
              <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="w-5 h-5 accent-primary" />
              Já pagou
            </label>
            {paid && (
              <div className="mt-3">
                <Segmented label="Forma de pagamento" value={method} onChange={setMethod} options={PAYMENT_METHODS.map((m) => ({ value: m.value, label: m.label }))} />
              </div>
            )}
            {!paid && <p className="text-[12px] text-on-surface-variant mt-2">Sem pagamento, o pedido tem 5 dias, como no site.</p>}
            {email && (
              <label className="flex items-center gap-3 text-[14px] mt-3 cursor-pointer">
                <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="w-5 h-5 accent-primary" />
                Enviar o resumo por e-mail
              </label>
            )}
          </Card>
          <Card>
            <div className="flex flex-col gap-1.5 text-[14px]">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Produtos</span>
                <span>{money(subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Portes</span>
                <span>{shippingPrice === null ? "a combinar" : money(shippingPrice)}</span>
              </div>
              <div className="flex justify-between text-[18px] font-extrabold pt-2 border-t border-outline-variant/50 mt-1">
                <span>Total</span>
                <span>{money(subtotal + (shippingPrice ?? 0))}</span>
              </div>
            </div>
            {error && <p className="text-error text-[13px] mt-3">{error}</p>}
            <Button variant="primary" icon="check" className="w-full mt-4" onClick={submit} disabled={saving}>
              {saving ? "A criar…" : "Criar pedido"}
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
