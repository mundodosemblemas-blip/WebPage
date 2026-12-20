"use client";

// The admin home: what needs doing now, how the money is going, and what is
// selling. Numbers come from /api/admin/finance (lib/finance.ts):
//   - revenue counts orders once they are PAID;
//   - cost is each unit's landed cost from the purchase it came from;
//   - units sold before any purchase was recorded have no known cost and are
//     left out of the margin (and said so).

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { BestSeller, MonthPoint, Overview, PurchaseStats, StockRow } from "@/lib/finance";
import type { InventorySettings } from "@/lib/types";
import { Badge, Card, EmptyState, ErrorBox, Loading, PageHeader, Segmented, Stat, cx, money, percent } from "./ui";

type Period = "30" | "90" | "365" | "all";

interface Report {
  overview: Overview;
  months: MonthPoint[];
  bestSellers: BestSeller[];
  purchases: PurchaseStats[];
  stock: StockRow[];
  inventory: InventorySettings;
}

interface Summary {
  pendingOrders: number;
  awaitingPayment: number;
  proofsToCheck: number;
  toShip: number;
  lowStock: number;
}

interface PurchaseMeta {
  id: string;
  reference: string;
  status: string;
}

export default function DashboardPanel() {
  const [period, setPeriod] = useState<Period>("30");
  const [report, setReport] = useState<Report | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [meta, setMeta] = useState<Map<string, PurchaseMeta>>(new Map());
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (p: Period) => {
    setLoading(true);
    setError("");
    try {
      const [f, s, pu] = await Promise.all([
        fetch("/api/admin/finance?period=" + p),
        fetch("/api/admin/summary"),
        fetch("/api/admin/purchases"),
      ]);
      const data = await f.json();
      if (!f.ok) throw new Error(data.error ?? "Não foi possível calcular os números.");
      setReport(data);
      if (s.ok) setSummary(await s.json());
      if (pu.ok) {
        const list = ((await pu.json()).purchases ?? []) as PurchaseMeta[];
        setMeta(new Map(list.map((x) => [x.id, x])));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(period);
  }, [period, load]);

  const o = report?.overview;
  const low = report?.stock.filter((r) => r.low) ?? [];
  const activePurchases = (report?.purchases ?? []).filter((p) => meta.get(p.purchaseId)?.status !== "cancelled");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Painel"
        description="O que precisa de atenção, como vão as vendas e o que está a vender."
        actions={
          <Segmented
            label="Período"
            value={period}
            onChange={setPeriod}
            options={[
              { value: "30", label: "30 dias" },
              { value: "90", label: "90 dias" },
              { value: "365", label: "12 meses" },
              { value: "all", label: "Tudo" },
            ]}
          />
        }
      />

      {/* What needs doing now */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <TodoTile href="/admin/pedidos?f=pending" icon="pending_actions" count={summary.pendingOrders} label="por confirmar" />
          <TodoTile href="/admin/pedidos?f=proof" icon="receipt" count={summary.proofsToCheck} label="comprovativos por ver" />
          <TodoTile href="/admin/pedidos?f=toship" icon="local_shipping" count={summary.toShip} label="pagos, por enviar" />
          <TodoTile href="/admin/stock" icon="warning" count={summary.lowStock} label="com stock baixo" warn />
        </div>
      )}

      {error && <ErrorBox message={error} onRetry={() => load(period)} />}
      {loading && !report && <Loading />}

      {o && report && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <Stat icon="payments" label="Vendas pagas" value={money(o.revenue)} hint={o.paidOrders + (o.paidOrders === 1 ? " pedido" : " pedidos") + " · portes " + money(o.shippingRevenue)} />
            <Stat
              icon="trending_up"
              label="Lucro bruto"
              value={money(o.grossProfit)}
              tone={o.grossProfit >= 0 ? "good" : "bad"}
              hint={"Margem " + percent(o.margin)}
            />
            <Stat icon="inventory_2" label="Custo dos produtos" value={money(o.cogs)} hint="Custo real (com frete e alfândega)" />
            <Stat
              icon="hourglass_top"
              label="Por receber"
              value={money(o.awaitingPayment)}
              tone={o.awaitingPayment > 0 ? "warn" : undefined}
              hint={o.awaitingOrders + (o.awaitingOrders === 1 ? " pedido" : " pedidos") + " à espera de pagamento"}
            />
            <Stat
              icon="warehouse"
              label="Valor do stock"
              value={money(o.stockValueCve)}
              hint={o.stockUnits + " unidades" + (o.stockUnitsUncosted ? " · " + o.stockUnitsUncosted + " sem custo" : "")}
            />
            <Stat icon="shopping_bag" label="Valor médio por pedido" value={money(o.averageOrder)} hint={o.placedOrders + (o.placedOrders === 1 ? " pedido feito" : " pedidos feitos") + " no período"} />
          </div>

          {o.unknownCostUnits > 0 && (
            <p className="text-[13px] text-on-surface-variant bg-white border border-outline-variant/50 rounded-xl px-4 py-3 flex gap-2 items-start">
              <span className="material-symbols-outlined text-[18px] text-[#a16207]">info</span>
              <span>
                {o.unknownCostUnits} unidades vendidas ({money(o.unknownCostRevenue)}) não têm custo conhecido, porque
                foram vendidas antes de haver compras registadas. Ficam fora da margem. Para as incluir, registe a compra
                de onde vieram em <Link href="/admin/compras" className="text-primary underline">Compras</Link>.
              </span>
            </p>
          )}

          <Card title="Vendas e lucro por mês" description="Pela data do pagamento.">
            <MonthlyChart months={report.months} />
          </Card>

          <div className="grid lg:grid-cols-2 gap-5">
            <Card title="Mais vendidos" description="Unidades pedidas no período (pagas e reservadas)." padded={false}>
              {report.bestSellers.length === 0 ? (
                <EmptyState icon="leaderboard" title="Sem vendas neste período" />
              ) : (
                <ol className="divide-y divide-outline-variant/40">
                  {report.bestSellers.map((b, i) => (
                    <li key={b.productId} className="flex items-center gap-3 px-4 sm:px-5 py-2.5">
                      <span className="w-6 text-[13px] font-bold text-on-surface-variant">{i + 1}</span>
                      <span className="flex-1 min-w-0 truncate text-[14px] font-semibold">{b.name}</span>
                      <span className="text-[13px] text-on-surface-variant whitespace-nowrap">{money(b.revenue)}</span>
                      <span className="w-14 text-right text-[14px] font-bold">{b.units} un.</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>

            <Card
              title="Stock baixo"
              description={"No limite de alerta ou abaixo (padrão: " + report.inventory.lowStockDefault + ")."}
              actions={
                <Link href="/admin/stock" className="text-primary text-[13px] font-semibold hover:underline whitespace-nowrap">
                  Lista de compras →
                </Link>
              }
              padded={false}
            >
              {low.length === 0 ? (
                <EmptyState icon="check_circle" title="Nada abaixo do limite">
                  Os produtos com stock controlado estão todos acima do alerta.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-outline-variant/40">
                  {low.slice(0, 6).map((r) => (
                    <li key={r.productId} className="flex items-center gap-3 px-4 sm:px-5 py-2.5">
                      <span className="flex-1 min-w-0 truncate text-[14px] font-semibold">{r.name}</span>
                      {r.onOrder > 0 && <Badge tone="info">{r.onOrder} a caminho</Badge>}
                      <Badge tone={r.stock === 0 ? "bad" : "warn"}>{r.stock === 0 ? "Esgotado" : r.stock + " em stock"}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card
            title="Rentabilidade das compras"
            description="Quanto cada compra já rendeu e quanto vai render se vender tudo ao preço atual."
            actions={
              <Link href="/admin/compras" className="text-primary text-[13px] font-semibold hover:underline whitespace-nowrap">
                Ver compras →
              </Link>
            }
            padded={false}
          >
            {activePurchases.length === 0 ? (
              <EmptyState icon="local_shipping" title="Ainda sem compras registadas">
                Registe as encomendas ao fornecedor em <Link href="/admin/compras" className="text-primary underline">Compras</Link>,
                com o frete e a alfândega, para ver o custo real e o lucro de cada uma.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-outline-variant/40">
                {activePurchases.slice(0, 6).map((p) => (
                  <li key={p.purchaseId} className="px-4 sm:px-5 py-3 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 truncate text-[14px] font-semibold">
                        {meta.get(p.purchaseId)?.reference ?? "Compra"}
                      </span>
                      <span className="text-[13px] text-on-surface-variant">custo {money(p.costCve)}</span>
                    </div>
                    <RecoveryBar stats={p} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function TodoTile({ href, icon, count, label, warn }: { href: string; icon: string; count: number; label: string; warn?: boolean }) {
  const active = count > 0;
  return (
    <Link
      href={href}
      className={cx(
        "rounded-2xl border p-4 flex items-center gap-3 transition hover:shadow-md",
        active
          ? warn
            ? "bg-secondary-fixed/60 border-secondary-fixed-dim/60"
            : "bg-primary-container/60 border-primary/20"
          : "bg-white border-outline-variant/50"
      )}
    >
      <span className="material-symbols-outlined text-[24px] text-on-surface-variant">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[22px] font-extrabold leading-none text-on-surface">{count}</span>
        <span className="block text-[12px] text-on-surface-variant mt-1 leading-tight">{label}</span>
      </span>
    </Link>
  );
}

// How far a purchase has paid for itself: sold revenue against its cost, with
// the projected profit if the rest sells at today's prices.
export function RecoveryBar({ stats: p }: { stats: PurchaseStats }) {
  const pct = Math.min(1, p.recovered);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="h-2.5 rounded-full bg-surface-container-high overflow-hidden" aria-hidden>
        <div className={cx("h-full rounded-full", p.recovered >= 1 ? "bg-[#16a34a]" : "bg-primary")} style={{ width: pct * 100 + "%" }} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-on-surface-variant">
        <span>
          Recuperado <strong className="text-on-surface">{percent(p.recovered)}</strong> ({money(p.soldRevenue)})
        </span>
        <span>
          Lucro realizado{" "}
          <strong className={p.realizedProfit >= 0 ? "text-[#15803d]" : "text-error"}>{money(p.realizedProfit)}</strong>
        </span>
        <span>
          Projeção{" "}
          <strong className={p.projectedProfit >= 0 ? "text-[#15803d]" : "text-error"}>{money(p.projectedProfit)}</strong>
          {p.projectedMargin !== null && " (" + percent(p.projectedMargin) + ")"}
        </span>
        <span>{p.remainingQty} un. por vender</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Monthly chart: two series (revenue, profit) in CVE on one axis, grouped
// bars, a tooltip per month, a legend, and a table view for exact numbers.
// Colors validated (dataviz validator): #2a5cb8 / #d99a00 on white; the gold
// is under 3:1 contrast, hence the always-available table view.
// ---------------------------------------------------------------------------

const C_REVENUE = "#2a5cb8";
const C_PROFIT = "#d99a00";
const MONTHS_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function monthLabel(key: string, withYear = false): string {
  const [y, m] = key.split("-");
  return MONTHS_PT[Number(m) - 1] + (withYear ? " " + y : "");
}

function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return (n / 1_000_000).toLocaleString("pt-PT", { maximumFractionDigits: 1 }) + " M";
  if (a >= 1000) return (n / 1000).toLocaleString("pt-PT", { maximumFractionDigits: 1 }) + " mil";
  return String(Math.round(n));
}

function niceMax(v: number): number {
  if (v <= 0) return 1000;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function MonthlyChart({ months: all }: { months: MonthPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  // On a phone, twelve months of bars would shrink the labels to nothing:
  // show the last six there (the table keeps all twelve).
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const months = narrow ? all.slice(-6) : all;

  const hasData = months.some((m) => m.revenue !== 0 || m.profit !== 0);
  const top = niceMax(Math.max(...months.map((m) => Math.max(m.revenue, m.profit)), 0));
  const bottom = Math.min(0, ...months.map((m) => m.profit));
  const floor = bottom < 0 ? -niceMax(-bottom) : 0;

  // The drawing is sized close to how wide it shows, so text stays ~12px.
  const W = narrow ? 360 : 720;
  const H = narrow ? 220 : 240;
  const pad = { l: narrow ? 44 : 52, r: 8, t: 12, b: 28 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const y = (v: number) => pad.t + ((top - v) / (top - floor)) * plotH;
  const slot = plotW / months.length;
  const barW = Math.max(4, Math.min(18, (slot - 10) / 2));
  const ticks = [floor, ...[0.25, 0.5, 0.75, 1].map((f) => floor + (top - floor) * f)].filter((v, i, a) => a.indexOf(v) === i);

  // A bar from the zero line, its far end rounded (4px), the base square.
  const bar = (x: number, v: number, color: string) => {
    const y0 = y(0);
    const y1 = y(v);
    const h = Math.abs(y1 - y0);
    if (h < 0.5) return null;
    const r = Math.min(4, h, barW / 2);
    const top = Math.min(y0, y1);
    const d =
      v >= 0
        ? `M${x},${y0} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${y0} Z`
        : `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 - r} V${y0} Z`;
    return <path d={d} fill={color} />;
  };

  const h = hover !== null ? months[hover] : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4 text-[13px]">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm" style={{ background: C_REVENUE }} aria-hidden /> Vendas
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm" style={{ background: C_PROFIT }} aria-hidden /> Lucro bruto
        </span>
        <button type="button" onClick={() => setTable((t) => !t)} className="ml-auto text-primary font-semibold hover:underline">
          {table ? "Ver gráfico" : "Ver tabela"}
        </button>
      </div>

      {!hasData && !table ? (
        <EmptyState icon="bar_chart" title="Ainda sem vendas pagas">
          O gráfico enche-se à medida que os pedidos são marcados como pagos.
        </EmptyState>
      ) : table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-on-surface-variant">
                <th className="py-2 pr-3 font-semibold">Mês</th>
                <th className="py-2 pr-3 font-semibold text-right">Vendas</th>
                <th className="py-2 pr-3 font-semibold text-right">Custo</th>
                <th className="py-2 font-semibold text-right">Lucro bruto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/40">
              {all.map((m) => (
                <tr key={m.month}>
                  <td className="py-2 pr-3">{monthLabel(m.month, true)}</td>
                  <td className="py-2 pr-3 text-right">{money(m.revenue)}</td>
                  <td className="py-2 pr-3 text-right">{money(m.cogs)}</td>
                  <td className={cx("py-2 text-right font-semibold", m.profit < 0 && "text-error")}>{money(m.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto"
            role="img"
            aria-label={"Vendas e lucro bruto por mês nos últimos " + months.length + " meses"}
            onMouseLeave={() => setHover(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#9aa0aa" : "#e4e6eb"} strokeWidth={1} />
                <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#5f6368">
                  {compact(t)}
                </text>
              </g>
            ))}
            {months.map((m, i) => {
              const x0 = pad.l + i * slot + (slot - (barW * 2 + 2)) / 2;
              return (
                <g key={m.month}>
                  {hover === i && <rect x={pad.l + i * slot} y={pad.t} width={slot} height={plotH} fill="#002D72" opacity={0.05} />}
                  {bar(x0, m.revenue, C_REVENUE)}
                  {bar(x0 + barW + 2, m.profit, C_PROFIT)}
                  <text x={pad.l + i * slot + slot / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="#5f6368">
                    {monthLabel(m.month)}
                  </text>
                  {/* Hit target: the whole month column, bigger than the bars. */}
                  <rect
                    x={pad.l + i * slot}
                    y={pad.t}
                    width={slot}
                    height={plotH + pad.b}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onClick={() => setHover(i)}
                  />
                </g>
              );
            })}
          </svg>
          {h && hover !== null && (
            <div
              className="absolute top-2 pointer-events-none bg-white border border-outline-variant/60 shadow-lg rounded-xl px-3 py-2 text-[12px] min-w-[150px]"
              style={{
                left: `clamp(0px, calc(${((pad.l + hover * slot + slot / 2) / W) * 100}% - 75px), calc(100% - 160px))`,
              }}
            >
              <div className="font-bold text-on-surface mb-1">{monthLabel(h.month, true)}</div>
              <div className="flex justify-between gap-3">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm" style={{ background: C_REVENUE }} /> Vendas
                </span>
                <strong>{money(h.revenue)}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm" style={{ background: C_PROFIT }} /> Lucro
                </span>
                <strong>{money(h.profit)}</strong>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
