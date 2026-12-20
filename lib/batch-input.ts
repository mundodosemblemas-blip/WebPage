// Validates the body of the admin batch API. `full` = creating, where name and
// both dates are required; otherwise only the keys present are checked.

import type { BatchInput } from "./db/batches";
import { BATCH_STAGES, type BatchStage } from "./types";

type Parsed = { input: Partial<BatchInput> } | { error: string };

function isoOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseBatchInput(body: Record<string, unknown>, full: boolean): Parsed {
  const input: Partial<BatchInput> = {};

  if (full || body.name !== undefined) {
    const name = String(body.name ?? "").trim();
    if (!name) return { error: "Informe o nome da pré-venda." };
    input.name = name.slice(0, 120);
  }
  if (body.description !== undefined) {
    input.description = String(body.description ?? "").trim() || null;
  }
  if (full || body.opensAt !== undefined) {
    const opens = isoOrNull(body.opensAt);
    if (!opens) return { error: "Data de abertura inválida." };
    input.opensAt = opens;
  }
  if (full || body.closesAt !== undefined) {
    const closes = isoOrNull(body.closesAt);
    if (!closes) return { error: "Data de fecho inválida." };
    input.closesAt = closes;
  }
  if (input.opensAt && input.closesAt && input.closesAt <= input.opensAt) {
    return { error: "A pré-venda tem de fechar depois de abrir." };
  }
  if (body.expectedArrival !== undefined) {
    const v = String(body.expectedArrival ?? "").trim();
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: "Data de chegada inválida." };
    input.expectedArrival = v || null;
  }
  if (body.stage !== undefined) {
    if (!BATCH_STAGES.some((s) => s.value === body.stage)) return { error: "Fase inválida." };
    input.stage = body.stage as BatchStage;
  }
  if (body.products !== undefined) {
    if (!Array.isArray(body.products)) return { error: "Lista de produtos inválida." };
    const seen = new Set<string>();
    const products: { productId: string; maxQty: number | null }[] = [];
    for (const raw of body.products as Record<string, unknown>[]) {
      const productId = typeof raw?.productId === "string" ? raw.productId.trim() : "";
      if (!productId || seen.has(productId)) continue;
      seen.add(productId);
      const cap = raw.maxQty === null || raw.maxQty === undefined || raw.maxQty === "" ? null : Math.floor(Number(raw.maxQty));
      if (cap !== null && (!Number.isFinite(cap) || cap <= 0)) {
        return { error: "O limite de unidades tem de ser um número positivo (ou vazio)." };
      }
      products.push({ productId, maxQty: cap });
    }
    input.products = products.slice(0, 500);
  }
  return { input };
}
