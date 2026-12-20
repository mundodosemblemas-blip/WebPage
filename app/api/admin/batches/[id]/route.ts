import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { BatchRuleError, deleteBatch, updateBatch } from "@/lib/db/batches";
import { refreshStorefront } from "@/lib/db/catalog-index";
import { parseBatchInput } from "@/lib/batch-input";

// PATCH  /api/admin/batches/<id> — edit dates, stage, products (partial)
// DELETE /api/admin/batches/<id> — only while nobody has ordered from it

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const { id } = await params;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }

  const parsed = parseBatchInput(body, false);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const batch = await updateBatch(id, parsed.input);
    if (!batch) {
      return NextResponse.json({ error: "Pré-venda não encontrada." }, { status: 404 });
    }
    refreshStorefront();
    return NextResponse.json({ batch });
  } catch (err) {
    if (err instanceof BatchRuleError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[api/admin/batches/id] update failed", err);
    return NextResponse.json(
      { error: "Não foi possível salvar a pré-venda." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const { id } = await params;

  try {
    await deleteBatch(id);
    refreshStorefront();
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof BatchRuleError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[api/admin/batches/id] delete failed", err);
    return NextResponse.json(
      { error: "Não foi possível apagar a pré-venda." },
      { status: 500 }
    );
  }
}
