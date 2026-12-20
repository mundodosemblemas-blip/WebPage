"use client";

// Stock and alerts: every product whose stock is tracked, what is low, what to
// buy, and hand corrections (breakage, gifts, a stock-take) with their history.
//
// The buy list suggests enough to keep selling for the chosen number of days
// at the pace of the last 90, plus the alert level, minus what is in stock and
// what is already on its way. Ticked rows become a draft purchase.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { StockRow } from "@/lib/finance";
import { FALLBACK_IMAGE, formatDateTime, type InventorySettings, type StockMovement } from "@/lib/types";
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
  Segmented,
  Sheet,
  cx,
  inputCls,
  money,
} from "./ui";

type View = "low" | "buy" | "all";

export const DRAFT_PURCHASE_KEY = "mde-draft-purchase";

export default function StockPanel() {
  const router = useRouter();
  const [rows, setRows] = useState<StockRow[]>([]);
  const [inventory, setInventory] = useState<InventorySettings>({ lowStockDefault: 5, coverDays: 60 });
  const [view, setView] = useState<View>("low");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Record<string, number>>({}); // productId -> qty to buy
  const [editing, setEditing] = useState<StockRow | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/finance?period=30");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível carregar o stock.");
      setRows(data.stock);
      setInventory(data.inventory);
      // Preselect everything the buy list suggests.
      setPicked(Object.fromEntries((data.stock as StockRow[]).filter((r) => r.suggested > 0).map((r) => [r.productId, r.suggested])));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const low = rows.filter((r) => r.low);
  const buy = rows.filter((r) => r.suggested > 0);
  const shown = view === "low" ? low : view === "buy" ? buy : rows;
  const pickedCount = Object.values(picked).filter((q) => q > 0).length;

  function createPurchase() {
    const lines = rows
      .filter((r) => (picked[r.productId] ?? 0) > 0)
      .map((r) => ({
        productId: r.productId,
        productName: r.name,
        qty: picked[r.productId],
        unitCost: r.lastUnitCost ?? 0,
      }));
    try {
      sessionStorage.setItem(DRAFT_PURCHASE_KEY, JSON.stringify({ lines, currency: rows.find((r) => r.lastCurrency)?.lastCurrency ?? "USD" }));
    } catch {
      // private mode: the purchase screen opens empty instead
    }
    router.push("/admin/compras?nova=1");
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Stock e alertas"
        description={
          <>
            Alerta quando o stock chega a {inventory.lowStockDefault} unidades (ou ao limite de cada produto). A lista de
            compras cobre {inventory.coverDays} dias de vendas.
          </>
        }
        actions={
          <Button icon="tune" onClick={() => setSettingsOpen(true)}>
            Regras
          </Button>
        }
      />

      <Segmented
        label="Mostrar"
        value={view}
        onChange={setView}
        options={[
          { value: "low", label: "Stock baixo", count: low.length },
          { value: "buy", label: "Lista de compras", count: buy.length },
          { value: "all", label: "Todos", count: rows.length },
        ]}
      />

      {error && <ErrorBox message={error} onRetry={load} />}
      {loading && rows.length === 0 && <Loading />}

      {!loading && rows.length === 0 && !error && (
        <Card>
          <EmptyState icon="inventory" title="Nenhum produto com stock controlado">
            Os alertas e a lista de compras funcionam para produtos com stock. Defina o stock no produto, ou receba uma
            compra: ao receber, o stock passa a ser contado.
          </EmptyState>
        </Card>
      )}

      {view === "buy" && buy.length > 0 && (
        <div className="bg-primary-container/50 border border-primary/20 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="flex-1 text-[14px] text-on-surface">
            Ajuste as quantidades e crie a compra. Fica como <strong>rascunho</strong>: pode acrescentar custos e
            fornecedor antes de encomendar.
          </p>
          <Button variant="primary" icon="add_shopping_cart" disabled={pickedCount === 0} onClick={createPurchase}>
            Criar compra ({pickedCount})
          </Button>
        </div>
      )}

      {shown.length === 0 && rows.length > 0 && (
        <Card>
          <EmptyState icon="check_circle" title={view === "low" ? "Nada com stock baixo" : "Nada a comprar agora"}>
            {view === "low" ? "Todos os produtos estão acima do alerta." : "O stock e o que vem a caminho cobrem as vendas previstas."}
          </EmptyState>
        </Card>
      )}

      {shown.length > 0 && (
        <Card padded={false}>
          {/* Computer: table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead>
                <tr className="text-left text-[12px] text-on-surface-variant uppercase tracking-wide border-b border-outline-variant/50">
                  {view === "buy" && <th className="pl-5 py-3 w-8" />}
                  <th className={cx("py-3 pr-3 font-semibold", view !== "buy" && "pl-5")}>Produto</th>
                  <th className="py-3 pr-3 font-semibold text-right">Stock</th>
                  <th className="py-3 pr-3 font-semibold text-right">Vende/mês</th>
                  <th className="py-3 pr-3 font-semibold text-right">Dura</th>
                  <th className="py-3 pr-3 font-semibold text-right">A caminho</th>
                  <th className="py-3 pr-3 font-semibold text-right">{view === "buy" ? "Comprar" : "Sugerido"}</th>
                  <th className="py-3 pr-3 font-semibold text-right">Último custo</th>
                  <th className="py-3 pr-5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40">
                {shown.map((r) => (
                  <tr key={r.productId} className="align-middle">
                    {view === "buy" && (
                      <td className="pl-5">
                        <input
                          type="checkbox"
                          aria-label={"Incluir " + r.name}
                          checked={(picked[r.productId] ?? 0) > 0}
                          onChange={(e) => setPicked({ ...picked, [r.productId]: e.target.checked ? Math.max(1, r.suggested) : 0 })}
                          className="w-5 h-5 accent-primary"
                        />
                      </td>
                    )}
                    <td className={cx("py-2.5 pr-3", view !== "buy" && "pl-5")}>
                      <div className="flex items-center gap-3 min-w-0">
                        <img src={r.image || FALLBACK_IMAGE} alt="" className="w-10 h-10 rounded-lg object-cover flex-none" />
                        <span className="font-semibold truncate">{r.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      <StockBadge row={r} />
                    </td>
                    <td className="py-2.5 pr-3 text-right">{r.soldPerMonth}</td>
                    <td className="py-2.5 pr-3 text-right">{daysText(r.daysLeft)}</td>
                    <td className="py-2.5 pr-3 text-right">{r.onOrder || "—"}</td>
                    <td className="py-2.5 pr-3 text-right">
                      {view === "buy" ? (
                        <input
                          type="number"
                          min={0}
                          value={picked[r.productId] ?? 0}
                          onChange={(e) => setPicked({ ...picked, [r.productId]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                          aria-label={"Quantidade a comprar de " + r.name}
                          className={inputCls + " w-24 text-right"}
                        />
                      ) : (
                        <strong>{r.suggested || "—"}</strong>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-on-surface-variant">{money(r.lastUnitCostCve)}</td>
                    <td className="py-2.5 pr-5 text-right">
                      <Button size="sm" icon="edit" onClick={() => setEditing(r)}>
                        Ajustar
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: cards */}
          <ul className="md:hidden divide-y divide-outline-variant/40">
            {shown.map((r) => (
              <li key={r.productId} className="p-4 flex gap-3">
                {view === "buy" && (
                  <input
                    type="checkbox"
                    aria-label={"Incluir " + r.name}
                    checked={(picked[r.productId] ?? 0) > 0}
                    onChange={(e) => setPicked({ ...picked, [r.productId]: e.target.checked ? Math.max(1, r.suggested) : 0 })}
                    className="w-5 h-5 mt-3 accent-primary flex-none"
                  />
                )}
                <img src={r.image || FALLBACK_IMAGE} alt="" className="w-12 h-12 rounded-lg object-cover flex-none" />
                <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                  <div className="flex items-start gap-2">
                    <span className="flex-1 font-semibold text-[15px] leading-snug">{r.name}</span>
                    <StockBadge row={r} />
                  </div>
                  <div className="text-[13px] text-on-surface-variant flex flex-wrap gap-x-3">
                    <span>{r.soldPerMonth}/mês</span>
                    <span>dura {daysText(r.daysLeft)}</span>
                    {r.onOrder > 0 && <span>{r.onOrder} a caminho</span>}
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    {view === "buy" ? (
                      <label className="flex items-center gap-2 text-[13px]">
                        Comprar
                        <input
                          type="number"
                          min={0}
                          value={picked[r.productId] ?? 0}
                          onChange={(e) => setPicked({ ...picked, [r.productId]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                          className={inputCls + " w-24"}
                        />
                      </label>
                    ) : (
                      r.suggested > 0 && <Badge tone="info">sugerido: {r.suggested}</Badge>
                    )}
                    <Button size="sm" icon="edit" className="ml-auto" onClick={() => setEditing(r)}>
                      Ajustar
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {editing && (
        <AdjustSheet
          row={editing}
          defaultThreshold={inventory.lowStockDefault}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {settingsOpen && (
        <RulesSheet
          inventory={inventory}
          onClose={() => setSettingsOpen(false)}
          onSaved={() => {
            setSettingsOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function daysText(d: number | null): string {
  if (d === null) return "—";
  if (d > 365) return "+1 ano";
  return d + " dias";
}

function StockBadge({ row }: { row: StockRow }) {
  if (row.stock === 0) return <Badge tone="bad">Esgotado</Badge>;
  if (row.low) return <Badge tone="warn">{row.stock}</Badge>;
  return <Badge tone="good">{row.stock}</Badge>;
}

// Add/remove units with a reason, or set the exact count; the product's own
// alert level; and the history of changes.
function AdjustSheet({
  row,
  defaultThreshold,
  onClose,
  onSaved,
}: {
  row: StockRow;
  defaultThreshold: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [mode, setMode] = useState<"in" | "out" | "count">("in");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [threshold, setThreshold] = useState(row.threshold === defaultThreshold ? "" : String(row.threshold));
  const [history, setHistory] = useState<StockMovement[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/admin/stock?productId=" + encodeURIComponent(row.productId))
      .then((r) => r.json())
      .then((d) => setHistory(d.movements ?? []))
      .catch(() => setHistory([]));
  }, [row.productId]);

  const preview = useMemo(() => {
    const n = Math.floor(Number(qty));
    if (!qty || !Number.isFinite(n) || n < 0) return null;
    return mode === "count" ? n : mode === "in" ? row.stock + n : row.stock - n;
  }, [qty, mode, row.stock]);

  async function save() {
    setError("");
    const n = Math.floor(Number(qty));
    const changingStock = qty.trim() !== "";
    if (changingStock && (!Number.isFinite(n) || n < 0 || (mode !== "count" && n === 0))) {
      return setError("Indique uma quantidade válida.");
    }
    if (changingStock && mode !== "count" && !note.trim()) return setError("Escreva o motivo.");
    if (changingStock && preview !== null && preview < 0) return setError("Só há " + row.stock + " em stock.");
    setSaving(true);
    try {
      if (changingStock) {
        const res = await fetch("/api/admin/stock", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            mode === "count"
              ? { productId: row.productId, set: n, note: note.trim() || "Contagem" }
              : { productId: row.productId, delta: mode === "in" ? n : -n, note: note.trim() }
          ),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Não foi possível mudar o stock.");
      }
      const wanted = threshold.trim() === "" ? null : Math.max(0, Math.floor(Number(threshold)));
      const current = row.threshold === defaultThreshold ? null : row.threshold;
      if (wanted !== current) {
        const res = await fetch("/api/admin/products/" + row.productId, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lowStockThreshold: wanted === null ? "" : wanted }),
        });
        if (!res.ok) throw new Error((await res.json()).error ?? "Não foi possível guardar o alerta.");
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      title={row.name}
      onClose={onClose}
      footer={
        <>
          {error && <span className="text-error text-[13px] mr-auto">{error}</span>}
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? "A guardar…" : "Guardar"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <img src={row.image || FALLBACK_IMAGE} alt="" className="w-14 h-14 rounded-xl object-cover" />
          <div>
            <div className="text-[13px] text-on-surface-variant">Em stock agora</div>
            <div className="text-[26px] font-extrabold leading-none">{row.stock}</div>
          </div>
          {preview !== null && (
            <div className="ml-auto text-right">
              <div className="text-[13px] text-on-surface-variant">Fica com</div>
              <div className={cx("text-[26px] font-extrabold leading-none", preview < 0 && "text-error")}>{preview}</div>
            </div>
          )}
        </div>

        <Segmented
          label="Tipo de alteração"
          value={mode}
          onChange={setMode}
          options={[
            { value: "in", label: "Entrada" },
            { value: "out", label: "Saída" },
            { value: "count", label: "Contagem" },
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label={mode === "count" ? "Quantidade contada" : "Unidades"}>
            <input type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value)} className={inputCls} />
          </Field>
          <Field label={mode === "count" ? "Nota (opcional)" : "Motivo"}>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={mode === "out" ? "Partido, oferta…" : mode === "in" ? "Encontrado, devolução…" : "Inventário"}
              className={inputCls}
            />
          </Field>
        </div>
        <p className="text-[12px] text-on-surface-variant -mt-3">
          Para mercadoria comprada, use <strong>Compras → Receber</strong>: assim fica com o custo certo.
        </p>

        <Field label="Alerta de stock baixo" hint={"Vazio = o padrão da loja (" + defaultThreshold + ")."}>
          <input type="number" min={0} value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder={String(defaultThreshold)} className={inputCls} />
        </Field>

        <div className="flex flex-col gap-2">
          <h3 className="text-[14px] font-bold">Histórico</h3>
          {history === null ? (
            <Loading />
          ) : history.length === 0 ? (
            <p className="text-[13px] text-on-surface-variant">Sem alterações registadas. As vendas aparecem nos pedidos.</p>
          ) : (
            <ul className="divide-y divide-outline-variant/40 border border-outline-variant/40 rounded-xl">
              {history.map((m) => (
                <li key={m.id} className="px-3 py-2 flex items-center gap-3 text-[13px]">
                  <span className={cx("w-12 font-bold", m.delta > 0 ? "text-[#15803d]" : "text-error")}>
                    {m.delta > 0 ? "+" + m.delta : m.delta}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate">
                      {m.reason === "receipt" ? "Compra recebida" : m.reason === "count" ? "Contagem" : "Ajuste"}
                      {m.note ? " · " + m.note : ""}
                    </span>
                    <span className="text-on-surface-variant">{formatDateTime(m.createdAt)}</span>
                  </span>
                  <span className="text-on-surface-variant">→ {m.stockAfter ?? "—"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Sheet>
  );
}

function RulesSheet({ inventory, onClose, onSaved }: { inventory: InventorySettings; onClose: () => void; onSaved: () => void }) {
  const [low, setLow] = useState(String(inventory.lowStockDefault));
  const [cover, setCover] = useState(String(inventory.coverDays));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inventory: { lowStockDefault: Number(low), coverDays: Number(cover) } }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Não foi possível guardar.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      title="Regras de stock"
      onClose={onClose}
      footer={
        <>
          {error && <span className="text-error text-[13px] mr-auto">{error}</span>}
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Alerta de stock baixo (padrão)" hint="Cada produto pode ter o seu, em Ajustar.">
          <input type="number" min={0} value={low} onChange={(e) => setLow(e.target.value)} className={inputCls} />
        </Field>
        <Field label="A lista de compras cobre (dias)" hint="Entre 7 e 365. Calculado com as vendas dos últimos 90 dias.">
          <input type="number" min={7} max={365} value={cover} onChange={(e) => setCover(e.target.value)} className={inputCls} />
        </Field>
      </div>
    </Sheet>
  );
}
