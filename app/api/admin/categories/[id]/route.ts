import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { refreshStorefront } from "@/lib/db/catalog-index";
import {
  CategoryRuleError,
  deleteCategory,
  updateCategory,
  type CategoryInput,
} from "@/lib/db/categories";

// PATCH  /api/admin/categories/<id> — rename, move, reorder, hide or show
// DELETE /api/admin/categories/<id> — remove it (refused while it has
//                                     subcategories; its products are kept,
//                                     just left without a category)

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

  const patch: Partial<CategoryInput> = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) {
      return NextResponse.json({ error: "Informe o nome da categoria." }, { status: 400 });
    }
    patch.name = name;
  }
  if (body.parentId !== undefined) patch.parentId = String(body.parentId ?? "").trim() || null;
  if (body.slug !== undefined) patch.slug = String(body.slug).trim() || null;
  if (body.active !== undefined) patch.active = Boolean(body.active);
  if (body.sortOrder !== undefined) patch.sortOrder = Number(body.sortOrder) || 0;

  try {
    const category = await updateCategory(id, patch);
    if (!category) {
      return NextResponse.json({ error: "Categoria não encontrada." }, { status: 404 });
    }
    refreshStorefront();
    return NextResponse.json({ category });
  } catch (err) {
    if (err instanceof CategoryRuleError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[api/admin/categories/id] update failed", err);
    return NextResponse.json(
      { error: "Não foi possível salvar a categoria." },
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
    await deleteCategory(id);
    refreshStorefront();
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof CategoryRuleError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[api/admin/categories/id] delete failed", err);
    return NextResponse.json(
      { error: "Não foi possível apagar a categoria." },
      { status: 500 }
    );
  }
}
