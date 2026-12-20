import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { financeReport, parsePeriod } from "@/lib/admin-data";

// GET /api/admin/finance?period=30|90|365|all — the dashboard: money in the
// period, month by month, best sellers, every purchase's profitability, and
// the stock rows (low stock, buy list). Supplier costs: admin only.

export async function GET(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  try {
    const period = parsePeriod(new URL(request.url).searchParams.get("period"));
    return NextResponse.json(await financeReport(period));
  } catch (err) {
    console.error("[api/admin/finance] failed", err);
    return NextResponse.json({ error: "Não foi possível calcular os números." }, { status: 500 });
  }
}
