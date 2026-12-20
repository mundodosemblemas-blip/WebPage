import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import {
  deleteProduct,
  updateProduct,
  type ProductInput,
} from "@/lib/db/products";
import { refreshStorefront } from "@/lib/db/catalog-index";
import { parseBadge, parseIdList } from "@/lib/product-input";
import { MAX_GALLERY_IMAGES, parseGallery } from "@/lib/types";

// PATCH  /api/admin/products/<id> — edit a product (partial)
// DELETE /api/admin/products/<id> — remove it from the catalog
//
// Only the keys present in the body are changed, so the hide/show toggle can
// send just { active } without resending the whole product. A key sent as an
// empty string clears that column.

type Ctx = { params: Promise<{ id: string }> };

function optionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function optionalText(value: unknown): string | null {
  const s = String(value ?? "").trim();
  return s || null;
}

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

  const patch: Partial<ProductInput> = {};

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) return NextResponse.json({ error: "Informe o nome." }, { status: 400 });
    patch.name = name;
  }
  if (body.price !== undefined) {
    const price = Math.round(Number(body.price));
    if (!Number.isFinite(price) || price < 0) {
      return NextResponse.json({ error: "Preço de venda inválido." }, { status: 400 });
    }
    patch.price = price;
  }
  if (body.compareAtPrice !== undefined) {
    const was = optionalNumber(body.compareAtPrice);
    patch.compareAtPrice = was === null ? null : Math.round(was);
  }
  if (body.badge !== undefined) patch.badge = parseBadge(body.badge);
  if (body.stockQty !== undefined) {
    const stock = optionalNumber(body.stockQty);
    patch.stockQty = stock === null ? null : Math.round(stock);
    patch.stockNote = optionalText(body.stockNote);
  }
  if (body.lowStockThreshold !== undefined) {
    const t = optionalNumber(body.lowStockThreshold);
    patch.lowStockThreshold = t === null ? null : Math.round(t);
  }
  if (body.categoryId !== undefined) patch.categoryId = optionalText(body.categoryId);
  if (body.clubIds !== undefined) patch.clubIds = parseIdList(body.clubIds);
  if (body.slug !== undefined) patch.slug = optionalText(body.slug);
  if (body.description !== undefined) patch.description = optionalText(body.description);
  if (body.image !== undefined) patch.image = optionalText(body.image);
  if (body.size !== undefined) patch.size = optionalText(body.size);
  if (body.finish !== undefined) patch.finish = optionalText(body.finish);
  if (body.costUsd50 !== undefined) patch.costUsd50 = optionalNumber(body.costUsd50);
  if (body.costUsd100 !== undefined) patch.costUsd100 = optionalNumber(body.costUsd100);
  if (body.pkgWeightG !== undefined) {
    const w = optionalNumber(body.pkgWeightG);
    patch.pkgWeightG = w === null ? null : Math.round(w);
  }
  if (body.gallery !== undefined) {
    const gallery = parseGallery(body.gallery);
    if (gallery === null) {
      return NextResponse.json(
        { error: "Galeria inválida (máximo " + MAX_GALLERY_IMAGES + " fotos)." },
        { status: 400 }
      );
    }
    patch.gallery = gallery;
  }
  if (body.active !== undefined) patch.active = Boolean(body.active);
  if (body.sortOrder !== undefined) patch.sortOrder = Number(body.sortOrder) || 0;

  try {
    const product = await updateProduct(id, patch);
    if (!product) {
      return NextResponse.json({ error: "Produto não encontrado." }, { status: 404 });
    }
    refreshStorefront();
    return NextResponse.json({ product });
  } catch (err) {
    console.error("[api/admin/products/id] update failed", err);
    return NextResponse.json(
      { error: "Não foi possível salvar o produto." },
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
    await deleteProduct(id);
    refreshStorefront();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[api/admin/products/id] delete failed", err);
    return NextResponse.json(
      { error: "Não foi possível apagar o produto." },
      { status: 500 }
    );
  }
}
