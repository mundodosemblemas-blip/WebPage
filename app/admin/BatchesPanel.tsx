"use client";

// Pre-sale batches. Each batch is a window in which customers can order
// products that are out of stock; the "pedidos" column is how many units have
// been ordered so far — the quantity to order from the supplier.
//
// A product enters pre-sale only when its stock runs out (or is not tracked):
// customers buy from stock first. Products already ordered in a batch cannot be
// taken out of it, and a batch with orders cannot be deleted, only cancelled.

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "./ui";
import {
  BATCH_STAGES,
  FALLBACK_IMAGE,
  foldText,
  formatDateTime,
  isBatchOpen,
  type AdminBatch,
  type AdminProduct,
  type BatchStage,
} from "@/lib/types";

interface FormState {
  name: string;
  description: string;
  opensAt: string; // datetime-local value, browser time
  closesAt: string;
  expectedArrival: string; // YYYY-MM-DD
  stage: BatchStage;
  products: { productId: string; maxQty: string; reservedQty: number }[];
}

// <input type="datetime-local"> works in the browser's own time zone, which
// for the admin is Cabo Verde.
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
    "T" + pad(d.getHours()) + ":" + pad(d.getMinutes())
  );
}

function fromLocalInput(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

function emptyForm(): FormState {
  const now = new Date();
  const inTwoWeeks = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  inTwoWeeks.setHours(23, 59, 0, 0);
  return {
    name: "",
    description: "",
    opensAt: toLocalInput(now.toISOString()),
    closesAt: toLocalInput(inTwoWeeks.toISOString()),
    expectedArrival: "",
    stage: "collecting",
    products: [],
  };
}

function toForm(b: AdminBatch): FormState {
  return {
    name: b.name,
    description: b.description ?? "",
    opensAt: toLocalInput(b.opensAt),
    closesAt: toLocalInput(b.closesAt),
    expectedArrival: b.expectedArrival ?? "",
    stage: b.stage,
    products: b.products.map((p) => ({
      productId: p.productId,
      maxQty: p.maxQty === null ? "" : String(p.maxQty),
      reservedQty: p.reservedQty,
    })),
  };
}

// What the storefront would say about the batch right now.
function statusOf(b: AdminBatch): { label: string; cls: string } {
  if (b.stage === "cancelled") return { label: "Cancelada", cls: "bg-error-container text-on-error-container" };
  if (b.stage === "arrived") return { label: "Chegou", cls: "bg-primary-container text-on-primary-container" };
  if (b.stage === "ordered") return { label: "Encomendada", cls: "bg-primary-container text-on-primary-container" };
  if (isBatchOpen(b)) return { label: "Aberta", cls: "bg-secondary-container text-on-secondary-container" };
  if (new Date(b.opensAt).getTime() > Date.now())
    return { label: "Agendada", cls: "bg-surface-container-high text-on-surface" };
  return { label: "Fechada", cls: "bg-surface-container-high text-on-surface-variant" };
}

export default function BatchesPanel() {
  const [batches, setBatches] = useState<AdminBatch[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null); // "new" or an id
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [pick, setPick] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [bRes, pRes] = await Promise.all([fetch("/api/admin/batches"), fetch("/api/admin/products")]);
      const bData = await bRes.json();
      if (!bRes.ok) {
        setError(bData.error ?? "Não foi possível carregar as pré-vendas.");
        return;
      }
      setBatches(bData.batches);
      if (pRes.ok) setProducts((await pRes.json()).products ?? []);
    } catch {
      setError("Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  // Products that can still be added, filtered by what is typed.
  const candidates = useMemo(() => {
    const taken = new Set(form.products.map((p) => p.productId));
    const needle = foldText(pick.trim());
    return products
      .filter((p) => !taken.has(p.id))
      .filter((p) => !needle || foldText(p.name).includes(needle))
      .slice(0, 8);
  }, [products, form.products, pick]);

  function openNew() {
    setForm(emptyForm());
    setFormError("");
    setPick("");
    setEditingId("new");
  }

  function openEdit(b: AdminBatch) {
    setForm(toForm(b));
    setFormError("");
    setPick("");
    setEditingId(b.id);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const opensAt = fromLocalInput(form.opensAt);
    const closesAt = fromLocalInput(form.closesAt);
    if (!form.name.trim()) return setFormError("Informe o nome.");
    if (!opensAt || !closesAt) return setFormError("Indique as datas de abertura e de fecho.");
    if (closesAt <= opensAt) return setFormError("A pré-venda tem de fechar depois de abrir.");

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      opensAt,
      closesAt,
      expectedArrival: form.expectedArrival,
      stage: form.stage,
      products: form.products.map((p) => ({
        productId: p.productId,
        maxQty: p.maxQty.trim() === "" ? null : Number(p.maxQty),
      })),
    };

    setSaving(true);
    setFormError("");
    try {
      const creating = editingId === "new";
      const res = await fetch(creating ? "/api/admin/batches" : "/api/admin/batches/" + editingId, {
        method: creating ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error ?? "Não foi possível salvar.");
        return;
      }
      const batch = data.batch as AdminBatch;
      setBatches((list) => (creating ? [batch, ...list] : list.map((b) => (b.id === batch.id ? batch : b))));
      setEditingId(null);
    } catch {
      setFormError("Falha de ligação. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(b: AdminBatch) {
    if (!confirm('Apagar a pré-venda "' + b.name + '"?')) return;
    try {
      const res = await fetch("/api/admin/batches/" + b.id, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        alert(data.error ?? "Não foi possível apagar a pré-venda.");
        return;
      }
      setBatches((list) => list.filter((x) => x.id !== b.id));
      if (editingId === b.id) setEditingId(null);
    } catch {
      alert("Falha de ligação.");
    }
  }

  // "Nome — 12" per line, for pasting into a message to the supplier.
  async function copyList(b: AdminBatch) {
    const text = b.products
      .filter((p) => p.reservedQty > 0)
      .map((p) => (byId.get(p.productId)?.name ?? p.productId) + " — " + p.reservedQty)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text || "(sem pedidos)");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert(text || "(sem pedidos)");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <PageHeader title="Pré-vendas" description="Janelas para encomendar o que não está em stock. Mostra quantas unidades pedir ao fornecedor." />
          <p className="font-label-sm text-label-sm text-on-surface-variant">
            Um produto entra em pré-venda quando o stock acaba (ou não é
            controlado) e está numa pré-venda aberta.
          </p>
        </div>
        <button
          onClick={openNew}
          className="flex items-center gap-1 bg-primary text-on-primary font-label-md text-label-md px-3 py-2 rounded-xl active:scale-95 transition-transform flex-none"
        >
          <span className="material-symbols-outlined text-[20px]">add</span>
          Nova
        </button>
      </div>

      {editingId && (
        <form onSubmit={save} className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-headline-md text-headline-md text-on-surface">
              {editingId === "new" ? "Nova pré-venda" : "Editar pré-venda"}
            </h3>
            <button
              type="button"
              onClick={() => setEditingId(null)}
              aria-label="Fechar"
              className="w-8 h-8 grid place-items-center rounded-full hover:bg-surface-container-low"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>

          <Field label="Nome (aparece na loja)">
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Encomenda de março"
              className={inputCls}
              autoFocus
            />
          </Field>

          <Field label="Descrição (opcional)">
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={2}
              className={inputCls + " resize-y"}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Abre">
              <input
                type="datetime-local"
                value={form.opensAt}
                onChange={(e) => setForm({ ...form, opensAt: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Fecha">
              <input
                type="datetime-local"
                value={form.closesAt}
                onChange={(e) => setForm({ ...form, closesAt: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Chegada prevista (aproximada)">
              <input
                type="date"
                value={form.expectedArrival}
                onChange={(e) => setForm({ ...form, expectedArrival: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Fase">
              <select
                value={form.stage}
                onChange={(e) => setForm({ ...form, stage: e.target.value as BatchStage })}
                className={inputCls}
              >
                {BATCH_STAGES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="font-label-sm text-label-sm text-on-surface-variant -mt-1">
            Só aceita pedidos na fase “A receber pedidos” e entre as datas de
            abertura e de fecho.
          </p>

          <fieldset className="border border-outline-variant/40 rounded-xl p-3 flex flex-col gap-2">
            <legend className="px-1 font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
              Produtos
            </legend>

            {form.products.length === 0 && (
              <p className="font-body-md text-body-md text-on-surface-variant">
                Ainda sem produtos. Procure abaixo para adicionar.
              </p>
            )}

            {form.products.map((line, i) => {
              const p = byId.get(line.productId);
              return (
                <div key={line.productId} className="flex items-center gap-2">
                  <img
                    src={p?.image || FALLBACK_IMAGE}
                    alt=""
                    className="w-10 h-10 rounded-lg object-cover bg-surface-container-low flex-none"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-body-md text-body-md text-on-surface truncate">
                      {p?.name ?? line.productId}
                    </div>
                    <div className="font-label-sm text-label-sm text-on-surface-variant">
                      {line.reservedQty} {line.reservedQty === 1 ? "unidade pedida" : "unidades pedidas"}
                      {p && p.stockQty !== null ? " · stock " + p.stockQty : ""}
                    </div>
                  </div>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={Math.max(1, line.reservedQty)}
                    value={line.maxQty}
                    onChange={(e) => {
                      const products = form.products.slice();
                      products[i] = { ...line, maxQty: e.target.value };
                      setForm({ ...form, products });
                    }}
                    placeholder="sem limite"
                    aria-label={"Limite de unidades para " + (p?.name ?? "produto")}
                    className={inputCls + " w-28 flex-none"}
                  />
                  <button
                    type="button"
                    disabled={line.reservedQty > 0}
                    title={line.reservedQty > 0 ? "Já tem pedidos — não pode ser retirado" : "Retirar"}
                    onClick={() =>
                      setForm({ ...form, products: form.products.filter((x) => x.productId !== line.productId) })
                    }
                    className="w-8 h-8 grid place-items-center rounded-full text-error hover:bg-error-container/40 disabled:opacity-30 flex-none"
                  >
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
                </div>
              );
            })}

            <div className="flex flex-col gap-1 pt-2 border-t border-outline-variant/30">
              <input
                type="search"
                value={pick}
                onChange={(e) => setPick(e.target.value)}
                placeholder="Procurar produto para adicionar…"
                aria-label="Procurar produto para adicionar"
                className={inputCls}
              />
              {(pick.trim() || form.products.length === 0) &&
                candidates.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setForm({
                        ...form,
                        products: [...form.products, { productId: p.id, maxQty: "", reservedQty: 0 }],
                      });
                      setPick("");
                    }}
                    className="flex items-center gap-2 text-left px-2 py-1.5 rounded-lg hover:bg-surface-container-low"
                  >
                    <span className="material-symbols-outlined text-[18px] text-primary">add</span>
                    <span className="font-body-md text-body-md text-on-surface truncate">{p.name}</span>
                    {!p.active && (
                      <span className="font-label-sm text-label-sm text-on-surface-variant">(oculto)</span>
                    )}
                  </button>
                ))}
            </div>
          </fieldset>

          {formError && <p className="text-error font-label-sm text-label-sm">{formError}</p>}

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="px-4 py-2 rounded-xl font-label-md text-label-md bg-surface-container-high text-on-surface"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl font-label-md text-label-md bg-primary text-on-primary disabled:opacity-50 active:scale-95 transition-transform"
            >
              {saving ? "A guardar…" : "Guardar"}
            </button>
          </div>
        </form>
      )}

      {loading && <p className="text-center text-on-surface-variant py-10">A carregar pré-vendas…</p>}

      {error && (
        <div className="text-center py-10">
          <p className="text-error mb-3">{error}</p>
          <button onClick={load} className="bg-primary text-on-primary px-4 py-2 rounded-lg font-label-md text-label-md">
            Tentar novamente
          </button>
        </div>
      )}

      {!loading && !error && batches.length === 0 && !editingId && (
        <p className="text-center text-on-surface-variant py-8">
          Nenhuma pré-venda ainda. Use “Nova” para abrir a primeira.
        </p>
      )}

      {!loading &&
        !error &&
        batches.map((b) => {
          const status = statusOf(b);
          const units = b.products.reduce((sum, p) => sum + p.reservedQty, 0);
          return (
            <div key={b.id} className="bg-surface-container-lowest rounded-xl card-shadow p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-body-md text-body-md font-semibold text-on-surface">{b.name}</span>
                    <span className={"px-2 py-0.5 rounded-full font-label-sm text-[10px] uppercase tracking-wide " + status.cls}>
                      {status.label}
                    </span>
                  </div>
                  <div className="font-label-sm text-label-sm text-on-surface-variant">
                    {formatDateTime(b.opensAt)} → {formatDateTime(b.closesAt)}
                    {b.expectedArrival ? " · chega ~" + b.expectedArrival : ""}
                  </div>
                  <div className="font-label-sm text-label-sm text-on-surface-variant">
                    {b.products.length} {b.products.length === 1 ? "produto" : "produtos"} · {units}{" "}
                    {units === 1 ? "unidade pedida" : "unidades pedidas"}
                  </div>
                </div>
                <button
                  onClick={() => openEdit(b)}
                  title="Editar"
                  aria-label="Editar"
                  className="w-9 h-9 grid place-items-center rounded-full hover:bg-surface-container-low text-primary flex-none"
                >
                  <span className="material-symbols-outlined text-[20px]">edit</span>
                </button>
                <button
                  onClick={() => remove(b)}
                  title="Apagar"
                  aria-label="Apagar"
                  className="w-9 h-9 grid place-items-center rounded-full hover:bg-error-container/40 text-error flex-none"
                >
                  <span className="material-symbols-outlined text-[20px]">delete</span>
                </button>
              </div>

              {units > 0 && (
                <div className="border-t border-outline-variant/30 pt-2 flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
                      A encomendar ao fornecedor
                    </span>
                    <button
                      onClick={() => copyList(b)}
                      className="flex items-center gap-1 text-primary font-label-sm text-label-sm hover:underline"
                    >
                      <span className="material-symbols-outlined text-[16px]">content_copy</span>
                      {copied ? "Copiado" : "Copiar lista"}
                    </button>
                  </div>
                  {b.products
                    .filter((p) => p.reservedQty > 0)
                    .map((p) => (
                      <div key={p.productId} className="flex justify-between font-body-md text-body-md">
                        <span className="text-on-surface truncate">{byId.get(p.productId)?.name ?? p.productId}</span>
                        <span className="text-on-surface font-semibold">
                          {p.reservedQty}
                          {p.maxQty !== null && <span className="text-on-surface-variant font-normal"> / {p.maxQty}</span>}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}

const inputCls =
  "w-full min-h-[42px] rounded-xl border border-outline-variant bg-white px-3 py-2 text-[16px] sm:text-[14px] text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-label-md text-label-md text-on-surface">{label}</span>
      {children}
    </label>
  );
}
