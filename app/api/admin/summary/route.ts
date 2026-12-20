import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { adminSummary } from "@/lib/admin-data";

// GET /api/admin/summary — the counters on the admin navigation (orders to
// confirm, proofs to check, paid orders to ship, products low on stock).

export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  try {
    return NextResponse.json(await adminSummary());
  } catch (err) {
    console.error("[api/admin/summary] failed", err);
    return NextResponse.json({ error: "Não foi possível carregar." }, { status: 500 });
  }
}
