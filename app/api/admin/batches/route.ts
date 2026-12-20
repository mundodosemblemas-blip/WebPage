import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { BatchRuleError, createBatch, listBatches } from "@/lib/db/batches";
import { refreshStorefront } from "@/lib/db/catalog-index";
import { parseBatchInput } from "@/lib/batch-input";

// GET  /api/admin/batches — every pre-sale batch, with its products and how
//                           many units of each have been ordered
// POST /api/admin/batches — create one

export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  try {
    return NextResponse.json({ batches: await listBatches() });
  } catch (err) {
    console.error("[api/admin/batches] list failed", err);
    return NextResponse.json(
      { error: "Não foi possível carregar as pré-vendas." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }

  const parsed = parseBatchInput(body, true);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const batch = await createBatch(parsed.input as Parameters<typeof createBatch>[0]);
    refreshStorefront();
    return NextResponse.json({ batch }, { status: 201 });
  } catch (err) {
    if (err instanceof BatchRuleError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[api/admin/batches] create failed", err);
    return NextResponse.json(
      { error: "Não foi possível salvar a pré-venda." },
      { status: 500 }
    );
  }
}
