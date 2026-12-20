"use client";

// Purchases: what was ordered from suppliers and what it really cost.
//
// The editor works out each unit's LANDED cost as you type — unit price ×
// exchange rate + its share of shipping, customs and fees — next to today's
// sale price, so the margin of every product in the purchase is visible before
// committing. Saved purchases show how much they have earned back and what
// they will make if the rest sells at today's prices.
//
// "Receber" moves the units into stock. For a purchase that fills a pre-sale,
// the units customers already reserved are proposed to stay with them.

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { landedCosts, type PurchaseStats } from "@/lib/finance";
import {
  COST_ALLOCATIONS,
  FALLBACK_IMAGE,
  PURCHASE_STATUSES,
  foldText,
  formatDateTime,
  type AdminBatch,
  type AdminProduct,
  type CostAllocation,
  type Purchase,
  type PurchaseCurrency,
  type PurchaseStatus,
} from "@/lib/types";
import { RecoveryBar } from "./DashboardPanel";
import { DRAFT_PURCHASE_KEY } from "./StockPanel";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  IconButton,
  Loading,
  PageHeader,
  Sheet,
  cx,
  inputCls,
  money,
  percent,
} from "./ui";

const CURRENCIES: PurchaseCurrency[] = ["USD", "EUR", "CVE", "CNY"];
const COST_PRESETS = ["Frete", "Alfândega", "Despachante", "Taxas bancárias", "Transporte local"];

type LineDraft = { key: string; id?: string; productId: string | null; productName: string; qty: string; unitCost: string };
type CostDraft = { key: string; label: string; amountCve: string };
interface Draft {
  id?: string;
  reference: string;
  supplier: string;
  batchId: string;
  currency: PurchaseCurrency;
  exchangeRate: string;
  allocation: CostAllocation;
  status: Exclude<PurchaseStatus, "received">;
  orderedAt: string;
  notes: string;
  lines: LineDraft[];
  costs: CostDraft[];
  received: boolean;
}

let k = 0;
const key = () => "k" + k++;

const STATUS_TONE: Record<PurchaseStatus, "neutral" | "info" | "good" | "bad"> = {
  draft: "neutral",
  ordered: "info",
  received: "good",
  cancelled: "bad",
};

function emptyDraft(): Draft {
  return {
    reference: "",
    supplier: "",
    batchId: "",
    currency: "USD",
    exchangeRate: "",
    allocation: "value",
    status: "draft",
    orderedAt: new Date().toISOString().slice(0, 10),
    notes: "",
    lines: [],
    costs: [{ key: key(), label: "Frete", amountCve: "" }],
    received: false,
  };
}

function toDraft(p: Purchase): Draft {
  return {
    id: p.id,
    reference: p.reference,
    supplier: p.supplier ?? "",
    batchId: p.batchId ?? "",
    currency: p.currency,
    exchangeRate: String(p.exchangeRate),
    allocation: p.allocation,
    status: p.status === "received" ? "ordered" : p.status,
    orderedAt: p.orderedAt ?? "",
    notes: p.notes ?? "",
    lines: p.lines.map((l) => ({ key: key(), id: l.id, productId: l.productId, productName: l.productName, qty: String(l.qty), unitCost: String(l.unitCost) })),
    costs: p.costs.map((c) => ({ key: key(), label: c.label, amountCve: String(c.amountCve) })),
    received: p.status === "received",
  };
}

const num = (s: string) => {
  const n = Number(String(s).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

function Panel() {
  const params = useSearchParams();
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [stats, setStats] = useState<Map<string, PurchaseStats>>(new Map());
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [batches, setBatches] = useState<AdminBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [receiving, setReceiving] = useState<Purchase | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [pu, fi, pr, ba] = await Promise.all([
        fetch("/api/admin/purchases"),
        fetch("/api/admin/finance?period=all"),
        fetch("/api/admin/products"),
        fetch("/api/admin/batches"),
      ]);
      const data = await pu.json();
      if (!pu.ok) throw new Error(data.error ?? "Não foi possível carregar as compras.");
      setPurchases(data.purchases);
      if (fi.ok) setStats(new Map(((await fi.json()).purchases as PurchaseStats[]).map((s) => [s.purchaseId, s])));
      if (pr.ok) setProducts((await pr.json()).products ?? []);
      if (ba.ok) setBatches((await ba.json()).batches ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Arriving from the buy list: open a new purchase with its lines.
  useEffect(() => {
    if (params.get("nova") !== "1") return;
    const d = emptyDraft();
    try {
      const raw = sessionStorage.getItem(DRAFT_PURCHASE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { lines: { productId: string; productName: string; qty: number; unitCost: number }[]; currency?: PurchaseCurrency };
        d.lines = saved.lines.map((l) => ({ key: key(), productId: l.productId, productName: l.productName, qty: String(l.qty), unitCost: l.unitCost ? String(l.unitCost) : "" }));
        if (saved.currency && CURRENCIES.includes(saved.currency)) d.currency = saved.currency;
        d.reference = "Reposição " + new Date().toLocaleDateString("pt-PT", { month: "long", year: "numeric" });
        sessionStorage.removeItem(DRAFT_PURCHASE_KEY);
      }
    } catch {
      // start empty
    }
    setDraft(d);
  }, [params]);

  const byProduct = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Compras"
        description="Encomendas aos fornecedores, com frete e alfândega: o custo real de cada unidade e quanto cada compra rende."
        actions={
          <Button variant="primary" icon="add" onClick={() => setDraft(emptyDraft())}>
            Nova compra
          </Button>
        }
      />

      {error && <ErrorBox message={error} onRetry={load} />}
      {loading && purchases.length === 0 && <Loading />}

      {!loading && purchases.length === 0 && !error && (
        <Card>
          <EmptyState icon="local_shipping" title="Ainda sem compras">
            Registe cada encomenda ao fornecedor: produtos, quantidades e preços, e os custos extra (frete, alfândega,
            taxas). Ao receber, o stock entra e cada venda passa a ter o seu custo real.
          </EmptyState>
        </Card>
      )}

      <div className="grid gap-4">
        {purchases.map((p) => {
          const s = stats.get(p.id);
          const status = PURCHASE_STATUSES.find((x) => x.value === p.status)?.label ?? p.status;
          return (
            <Card key={p.id}>
              <div className="flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-[16px] font-bold truncate">{p.reference}</h2>
                      <Badge tone={STATUS_TONE[p.status]}>{status}</Badge>
                      {p.batchId && <Badge tone="warn" icon="schedule">pré-venda</Badge>}
                    </div>
                    <div className="text-[13px] text-on-surface-variant mt-0.5">
                      {[p.supplier, p.orderedAt && "encomendada " + p.orderedAt.split("-").reverse().join("/"), p.receivedAt && "recebida " + formatDateTime(p.receivedAt)]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className="text-right flex-none">
                    <div className="text-[18px] font-extrabold">{money(s?.costCve)}</div>
                    <div className="text-[12px] text-on-surface-variant">{s?.units ?? 0} unidades</div>
                  </div>
                </div>
                {s && p.status !== "draft" && p.status !== "cancelled" && <RecoveryBar stats={s} />}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" icon="edit" onClick={() => setDraft(toDraft(p))}>
                    {p.status === "received" ? "Ver e corrigir custos" : "Abrir"}
                  </Button>
                  {(p.status === "ordered" || p.status === "draft") && (
                    <Button size="sm" variant="primary" icon="inventory" onClick={() => setReceiving(p)}>
                      Receber
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {draft && (
        <Editor
          draft={draft}
          setDraft={setDraft}
          products={products}
          byProduct={byProduct}
          batches={batches}
          stats={draft.id ? stats.get(draft.id) : undefined}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            load();
          }}
        />
      )}
      {receiving && (
        <ReceiveSheet
          purchase={receiving}
          batch={batches.find((b) => b.id === receiving.batchId) ?? null}
          onClose={() => setReceiving(null)}
          onDone={() => {
            setReceiving(null);
            load();
          }}
        />
      )}
    </div>
  );
}

export default function PurchasesPanel() {
  return (
    <Suspense fallback={<Loading />}>
      <Panel />
    </Suspense>
  );
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

function Editor({
  draft,
  setDraft,
  products,
  byProduct,
  batches,
  stats,
  onClose,
  onSaved,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  products: AdminProduct[];
  byProduct: Map<string, AdminProduct>;
  batches: AdminBatch[];
  stats?: PurchaseStats;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [pick, setPick] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const d = draft;
  const set = (patch: Partial<Draft>) => setDraft({ ...d, ...patch });
  const rate = d.currency === "CVE" ? 1 : num(d.exchangeRate);

  // Live landed costs, with the same formula the reports use.
  const calc = useMemo(() => {
    const lines = d.lines.map((l) => ({
      id: l.key,
      productId: l.productId,
      productName: l.productName,
      qty: Math.max(0, Math.floor(num(l.qty))),
      unitCost: num(l.unitCost),
      qtyToStock: null,
    }));
    const valid = lines.filter((l) => l.qty > 0);
    const costs = landedCosts(
      {
        id: "", reference: "", supplier: null, batchId: null, currency: d.currency, exchangeRate: rate || 0,
        allocation: d.allocation, status: "draft", orderedAt: null, receivedAt: null, notes: null, createdAt: "",
        lines: valid,
        costs: d.costs.map((c) => ({ id: c.key, label: c.label, amountCve: num(c.amountCve) })),
      },
      (id) => (id ? byProduct.get(id)?.pkgWeightG ?? null : null)
    );
    const byKey = new Map(costs.map((c) => [c.lineId, c]));
    const goods = costs.reduce((s, c) => s + c.baseCve, 0);
    const extras = d.costs.reduce((s, c) => s + num(c.amountCve), 0);
    const units = valid.reduce((s, l) => s + l.qty, 0);
    const projected = valid.reduce((s, l) => s + l.qty * (l.productId ? byProduct.get(l.productId)?.price ?? 0 : 0), 0);
    return { byKey, goods, extras, total: goods + extras, units, projected };
  }, [d, rate, byProduct]);

  const candidates = useMemo(() => {
    const taken = new Set(d.lines.map((l) => l.productId));
    const needle = foldText(pick.trim());
    if (!needle) return [];
    return products.filter((p) => !taken.has(p.id) && foldText(p.name).includes(needle)).slice(0, 8);
  }, [pick, products, d.lines]);

  function addProduct(p: AdminProduct) {
    // Prefill the price from the product's recorded supplier cost when the
    // purchase is in dollars.
    const guess = d.currency === "USD" ? p.costUsd100 ?? p.costUsd50 : null;
    set({ lines: [...d.lines, { key: key(), productId: p.id, productName: p.name, qty: "", unitCost: guess ? String(guess) : "" }] });
    setPick("");
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const body = {
        reference: d.reference,
        supplier: d.supplier,
        batchId: d.batchId || null,
        currency: d.currency,
        exchangeRate: d.currency === "CVE" ? 1 : d.exchangeRate,
        allocation: d.allocation,
        status: d.status,
        orderedAt: d.orderedAt,
        notes: d.notes,
        lines: d.lines.map((l) => ({ id: l.id, productId: l.productId, productName: l.productName, qty: l.qty, unitCost: l.unitCost })),
        costs: d.costs.map((c) => ({ label: c.label, amountCve: c.amountCve })),
      };
      const res = await fetch(d.id ? "/api/admin/purchases/" + d.id : "/api/admin/purchases", {
        method: d.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível guardar.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!d.id || !confirm("Apagar esta compra?")) return;
    const res = await fetch("/api/admin/purchases/" + d.id, { method: "DELETE" });
    if (!res.ok) return setError((await res.json()).error ?? "Não foi possível apagar.");
    onSaved();
  }

  const lineStats = new Map((stats?.lines ?? []).map((l) => [l.lineId, l]));

  return (
    <Sheet
      open
      wide
      title={d.id ? d.reference || "Compra" : "Nova compra"}
      onClose={onClose}
      footer={
        <>
          {error && <span className="text-error text-[13px] mr-auto">{error}</span>}
          {d.id && !d.received && (
            <Button variant="danger" icon="delete" onClick={remove}>
              Apagar
            </Button>
          )}
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? "A guardar…" : "Guardar"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {d.received && (
          <p className="bg-[#dcf5e3] text-[#14532d] rounded-xl px-3 py-2 text-[13px]">
            Recebida: o stock já entrou. Pode corrigir preços, câmbio e custos extra (ex.: a fatura da alfândega
            chegou depois); produtos e quantidades ficam fixos.
          </p>
        )}

        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Nome da compra">
            <input value={d.reference} onChange={(e) => set({ reference: e.target.value })} placeholder="Encomenda de março" className={inputCls} />
          </Field>
          <Field label="Fornecedor">
            <input value={d.supplier} onChange={(e) => set({ supplier: e.target.value })} placeholder="Nome do fornecedor" className={inputCls} />
          </Field>
          {!d.received && (
            <Field label="Estado">
              <select value={d.status} onChange={(e) => set({ status: e.target.value as Draft["status"] })} className={inputCls}>
                {PURCHASE_STATUSES.filter((s) => s.value !== "received").map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Data da encomenda">
            <input type="date" value={d.orderedAt} onChange={(e) => set({ orderedAt: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Pré-venda que esta compra serve (opcional)" hint="As unidades já reservadas pelos clientes ficam com eles ao receber." className="sm:col-span-2">
            <select value={d.batchId} onChange={(e) => set({ batchId: e.target.value })} className={inputCls} disabled={d.received}>
              <option value="">— Nenhuma (compra para stock) —</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Card title="Moeda e câmbio" className="shadow-none">
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Moeda do fornecedor">
              <select value={d.currency} onChange={(e) => set({ currency: e.target.value as PurchaseCurrency })} className={inputCls}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            {d.currency !== "CVE" && (
              <Field label={"1 " + d.currency + " = ? CVE"} hint="A taxa que pagou nesta compra.">
                <input inputMode="decimal" value={d.exchangeRate} onChange={(e) => set({ exchangeRate: e.target.value })} placeholder={d.currency === "EUR" ? "110.265" : "100"} className={inputCls} />
              </Field>
            )}
            <Field label="Repartir os custos extra" hint={COST_ALLOCATIONS.find((a) => a.value === d.allocation)?.hint}>
              <select value={d.allocation} onChange={(e) => set({ allocation: e.target.value as CostAllocation })} className={inputCls}>
                {COST_ALLOCATIONS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </Card>

        <div className="flex flex-col gap-2">
          <h3 className="text-[15px] font-bold">Produtos</h3>
          {d.lines.length === 0 && <p className="text-[13px] text-on-surface-variant">Procure abaixo para adicionar.</p>}
          {d.lines.map((l, i) => {
            const c = calc.byKey.get(l.key);
            const product = l.productId ? byProduct.get(l.productId) : undefined;
            const margin = c && product ? (product.price - c.landedUnitCve) / product.price : null;
            const ls = l.id ? lineStats.get(l.id) : undefined;
            return (
              <div key={l.key} className="border border-outline-variant/50 rounded-xl p-3 bg-white flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <img src={product?.image || FALLBACK_IMAGE} alt="" className="w-9 h-9 rounded-lg object-cover" />
                  <span className="flex-1 min-w-0 font-semibold text-[14px] truncate">{l.productName}</span>
                  {!d.received && (
                    <IconButton icon="close" label="Retirar" tone="danger" onClick={() => set({ lines: d.lines.filter((x) => x.key !== l.key) })} />
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                  <Field label="Quantidade">
                    <input inputMode="numeric" value={l.qty} disabled={d.received} onChange={(e) => { const lines = d.lines.slice(); lines[i] = { ...l, qty: e.target.value }; set({ lines }); }} className={inputCls} />
                  </Field>
                  <Field label={"Preço un. (" + d.currency + ")"}>
                    <input inputMode="decimal" value={l.unitCost} onChange={(e) => { const lines = d.lines.slice(); lines[i] = { ...l, unitCost: e.target.value }; set({ lines }); }} className={inputCls} />
                  </Field>
                  <div className="text-[13px]">
                    <div className="text-on-surface-variant">Custo real / un.</div>
                    <div className="font-bold text-[15px]">{c ? money(c.landedUnitCve) : "—"}</div>
                  </div>
                  <div className="text-[13px]">
                    <div className="text-on-surface-variant">Venda · margem</div>
                    <div className="font-bold text-[15px]">
                      {product ? money(product.price) : "—"}{" "}
                      {margin !== null && (
                        <span className={cx("text-[13px]", margin < 0.2 ? "text-error" : "text-[#15803d]")}>{percent(margin)}</span>
                      )}
                    </div>
                  </div>
                </div>
                {ls && (
                  <div className="text-[12px] text-on-surface-variant flex flex-wrap gap-x-3">
                    <span>vendidas {ls.soldQty}</span>
                    <span>reservadas {ls.reservedQty}</span>
                    <span>por vender {ls.remainingQty}</span>
                  </div>
                )}
              </div>
            );
          })}
          {!d.received && (
            <div className="relative">
              <input type="search" value={pick} onChange={(e) => setPick(e.target.value)} placeholder="Procurar produto para adicionar…" className={inputCls} />
              {candidates.length > 0 && (
                <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-outline-variant rounded-xl shadow-lg overflow-hidden">
                  {candidates.map((p) => (
                    <button key={p.id} type="button" onClick={() => addProduct(p)} className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-surface-container-low">
                      <img src={p.image || FALLBACK_IMAGE} alt="" className="w-8 h-8 rounded object-cover" />
                      <span className="flex-1 truncate text-[14px]">{p.name}</span>
                      <span className="text-[12px] text-on-surface-variant">{money(p.price)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-[15px] font-bold">Custos extra (CVE)</h3>
          {d.costs.map((c, i) => (
            <div key={c.key} className="flex gap-2">
              <input value={c.label} onChange={(e) => { const costs = d.costs.slice(); costs[i] = { ...c, label: e.target.value }; set({ costs }); }} placeholder="Frete" aria-label="Custo" className={inputCls + " flex-1"} />
              <input inputMode="decimal" value={c.amountCve} onChange={(e) => { const costs = d.costs.slice(); costs[i] = { ...c, amountCve: e.target.value }; set({ costs }); }} placeholder="0" aria-label="Valor em CVE" className={inputCls + " w-32"} />
              <IconButton icon="close" label="Retirar custo" tone="danger" onClick={() => set({ costs: d.costs.filter((x) => x.key !== c.key) })} />
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            {COST_PRESETS.filter((p) => !d.costs.some((c) => c.label === p)).map((p) => (
              <button key={p} type="button" onClick={() => set({ costs: [...d.costs, { key: key(), label: p, amountCve: "" }] })} className="px-2.5 py-1 rounded-full border border-outline-variant text-[12px] font-semibold text-on-surface-variant hover:bg-surface-container-low">
                + {p}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white border border-outline-variant/50 rounded-2xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[13px]">
          <Total label="Mercadoria" value={money(calc.goods)} />
          <Total label="Custos extra" value={money(calc.extras)} />
          <Total label="Custo total" value={money(calc.total)} strong />
          <Total label="Unidades" value={String(calc.units)} />
          <Total label="Venda prevista" value={money(calc.projected)} hint="tudo ao preço atual" />
          <Total
            label="Lucro previsto"
            value={money(calc.projected - calc.total)}
            strong
            tone={calc.projected - calc.total >= 0 ? "good" : "bad"}
            hint={calc.projected > 0 ? "margem " + percent((calc.projected - calc.total) / calc.projected) : undefined}
          />
          <Total label="Extra por unidade" value={calc.units ? money(calc.extras / calc.units) : "—"} />
        </div>

        <Field label="Notas">
          <textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} className={inputCls + " resize-y"} />
        </Field>
      </div>
    </Sheet>
  );
}

function Total({ label, value, hint, strong, tone }: { label: string; value: string; hint?: string; strong?: boolean; tone?: "good" | "bad" }) {
  return (
    <div>
      <div className="text-on-surface-variant">{label}</div>
      <div className={cx(strong ? "text-[17px] font-extrabold" : "text-[15px] font-semibold", tone === "good" && "text-[#15803d]", tone === "bad" && "text-error")}>{value}</div>
      {hint && <div className="text-[11px] text-on-surface-variant">{hint}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Receiving
// ---------------------------------------------------------------------------

function ReceiveSheet({
  purchase,
  batch,
  onClose,
  onDone,
}: {
  purchase: Purchase;
  batch: AdminBatch | null;
  onClose: () => void;
  onDone: () => void;
}) {
  // Units customers already reserved in the linked pre-sale stay with them.
  const reserved = (productId: string | null) =>
    productId && batch ? batch.products.find((p) => p.productId === productId)?.reservedQty ?? 0 : 0;
  const [toStock, setToStock] = useState<Record<string, string>>(() =>
    Object.fromEntries(purchase.lines.map((l) => [l.id, String(Math.max(0, l.qty - reserved(l.productId)))]))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function confirmReceive() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/purchases/" + purchase.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ receive: purchase.lines.map((l) => ({ lineId: l.id, toStock: Number(toStock[l.id]) || 0 })) }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Não foi possível receber.");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      title={"Receber: " + purchase.reference}
      onClose={onClose}
      footer={
        <>
          {error && <span className="text-error text-[13px] mr-auto">{error}</span>}
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" icon="inventory" onClick={confirmReceive} disabled={saving}>
            {saving ? "A receber…" : "Confirmar receção"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-on-surface-variant">
          Confirme quantas unidades de cada produto entram no stock à venda.
          {batch && " As unidades já reservadas na pré-venda “" + batch.name + "” ficam para os clientes que as pediram."}
        </p>
        <ul className="flex flex-col gap-2">
          {purchase.lines.map((l) => {
            const r = reserved(l.productId);
            return (
              <li key={l.id} className="bg-white border border-outline-variant/50 rounded-xl p-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[14px] truncate">{l.productName}</div>
                  <div className="text-[12px] text-on-surface-variant">
                    {l.qty} recebidas{r > 0 ? " · " + r + " já reservadas" : ""}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[13px]">
                  Para stock
                  <input
                    type="number"
                    min={0}
                    max={l.qty}
                    value={toStock[l.id]}
                    onChange={(e) => setToStock({ ...toStock, [l.id]: e.target.value })}
                    className={inputCls + " w-20"}
                  />
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </Sheet>
  );
}
