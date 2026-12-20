import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { refreshStorefront } from "@/lib/db/catalog-index";
import { CategoryRuleError, createCategory, listCategories } from "@/lib/db/categories";

// GET  /api/admin/categories — the whole tree, hidden categories included
// POST /api/admin/categories — create one { name, parentId?, slug?, sortOrder? }

export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  try {
    return NextResponse.json({ categories: await listCategories() });
  } catch (err) {
    console.error("[api/admin/categories] list failed", err);
    return NextResponse.json(
      { error: "Não foi possível carregar as categorias." },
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

  const name = String(body.name ?? "").trim();
  if (!name) {
    return NextResponse.json({ error: "Informe o nome da categoria." }, { status: 400 });
  }

  try {
    const category = await createCategory({
      name,
      parentId: String(body.parentId ?? "").trim() || null,
      slug: String(body.slug ?? "").trim() || null,
      active: body.active !== false,
      sortOrder: Number(body.sortOrder) || 0,
    });
    refreshStorefront();
    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    if (err instanceof CategoryRuleError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[api/admin/categories] create failed", err);
    return NextResponse.json(
      { error: "Não foi possível salvar a categoria." },
      { status: 500 }
    );
  }
}
