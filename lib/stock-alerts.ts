import "server-only";

// The low-stock email, run by the daily cron. It writes only when something
// NEW has dropped to its alert level since the last email, so the admin gets
// one useful message per change rather than the same list every morning. The
// products already reported are remembered in store_settings ("alerts").

import { loadAdminData } from "./admin-data";
import { stockRows } from "./finance";
import { supabaseAdmin } from "./supabase-admin";
import { SITE_URL } from "./site";
import { sendAdminEmail } from "./email";

export async function checkLowStock(): Promise<{ low: number; newlyLow: number; emailed: boolean }> {
  const d = await loadAdminData();
  const low = stockRows(d.products, d.orders, d.purchases, d.inventory, d.weightOf).filter((r) => r.low);

  const { data } = await supabaseAdmin().from("store_settings").select("value").eq("key", "alerts").maybeSingle();
  const reported = new Set<string>(((data?.value as { lowStockIds?: string[] } | null)?.lowStockIds) ?? []);
  const newlyLow = low.filter((r) => !reported.has(r.productId));

  // Remember exactly what is low now: a product that recovered and drops again
  // is reported again.
  await supabaseAdmin()
    .from("store_settings")
    .upsert({ key: "alerts", value: { lowStockIds: low.map((r) => r.productId) }, updated_at: new Date().toISOString() }, { onConflict: "key" });

  if (newlyLow.length === 0) return { low: low.length, newlyLow: 0, emailed: false };

  const lines = low.map(
    (r) =>
      (newlyLow.includes(r) ? "NOVO · " : "") +
      r.name + ": " + (r.stock === 0 ? "esgotado" : r.stock + " em stock") +
      (r.onOrder ? " (" + r.onOrder + " a caminho)" : "") +
      (r.suggested ? " — comprar " + r.suggested : "")
  );
  const result = await sendAdminEmail(
    "Stock baixo: " + newlyLow.map((r) => r.name).slice(0, 3).join(", ") + (newlyLow.length > 3 ? "…" : ""),
    [
      newlyLow.length + (newlyLow.length === 1 ? " produto chegou" : " produtos chegaram") + " ao limite de alerta.",
      "",
      ...lines,
      "",
      "Lista de compras: " + SITE_URL + "/admin/stock",
    ]
  );
  return { low: low.length, newlyLow: newlyLow.length, emailed: result.ok };
}
