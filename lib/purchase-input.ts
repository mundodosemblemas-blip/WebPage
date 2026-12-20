// Validates a purchase sent by the admin screen.

import type { PurchaseInput } from "./db/purchases";

const CURRENCIES = ["USD", "EUR", "CVE", "CNY"];
const ALLOCATIONS = ["value", "quantity", "weight"];
const STATUSES = ["draft", "ordered", "cancelled"];

function num(v: unknown): number {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

export function parsePurchase(body: Record<string, unknown>): { value: PurchaseInput } | { error: string } {
  const reference = String(body.reference ?? "").trim().slice(0, 120);
  if (!reference) return { error: "Dê um nome à compra (ex.: Encomenda de março)." };

  const currency = String(body.currency ?? "USD");
  if (!CURRENCIES.includes(currency)) return { error: "Moeda inválida." };
  const exchangeRate = currency === "CVE" ? 1 : num(body.exchangeRate);
  if (!(exchangeRate > 0)) return { error: "Indique a taxa de câmbio (quantos CVE vale 1 " + currency + ")." };

  const allocation = String(body.allocation ?? "value");
  if (!ALLOCATIONS.includes(allocation)) return { error: "Forma de repartir os custos inválida." };
  const status = String(body.status ?? "draft");
  if (!STATUSES.includes(status)) return { error: "Estado inválido." };

  const orderedAt = String(body.orderedAt ?? "").trim();
  if (orderedAt && !/^\d{4}-\d{2}-\d{2}$/.test(orderedAt)) return { error: "Data inválida." };

  const rawLines = Array.isArray(body.lines) ? (body.lines as Record<string, unknown>[]) : [];
  const lines: PurchaseInput["lines"] = [];
  for (const l of rawLines.slice(0, 300)) {
    const qty = Math.floor(num(l.qty));
    const unitCost = num(l.unitCost);
    const productName = String(l.productName ?? "").trim().slice(0, 160);
    if (!productName) return { error: "Cada linha precisa de um produto." };
    if (!(qty > 0)) return { error: "Quantidade inválida em " + productName + "." };
    if (!(unitCost >= 0)) return { error: "Custo inválido em " + productName + "." };
    lines.push({
      id: typeof l.id === "string" && l.id ? l.id : undefined,
      productId: typeof l.productId === "string" && l.productId ? l.productId : null,
      productName,
      qty,
      unitCost: Math.round(unitCost * 10000) / 10000,
    });
  }
  if (lines.length === 0) return { error: "Adicione pelo menos um produto." };

  const rawCosts = Array.isArray(body.costs) ? (body.costs as Record<string, unknown>[]) : [];
  const costs: PurchaseInput["costs"] = [];
  for (const c of rawCosts.slice(0, 50)) {
    const label = String(c.label ?? "").trim().slice(0, 80);
    const amount = num(c.amountCve);
    if (!label && !String(c.amountCve ?? "").trim()) continue; // an empty row
    if (!label) return { error: "Dê um nome a cada custo extra (ex.: Frete)." };
    if (!(amount >= 0)) return { error: "Valor inválido em " + label + "." };
    costs.push({ label, amountCve: Math.round(amount * 100) / 100 });
  }

  return {
    value: {
      reference,
      supplier: String(body.supplier ?? "").trim().slice(0, 120) || null,
      batchId: typeof body.batchId === "string" && body.batchId ? body.batchId : null,
      currency: currency as PurchaseInput["currency"],
      exchangeRate,
      allocation: allocation as PurchaseInput["allocation"],
      status: status as PurchaseInput["status"],
      orderedAt: orderedAt || null,
      notes: String(body.notes ?? "").trim().slice(0, 1000) || null,
      lines,
      costs,
    },
  };
}
