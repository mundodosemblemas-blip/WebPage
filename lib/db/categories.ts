import "server-only";

// The catalog tree. Read by the storefront (menu, category pages) and managed
// from /admin.

import { ancestry } from "../catalog";
import { supabaseAdmin } from "../supabase-admin";
import { slugify, type Category } from "../types";

const TABLE = "categories";
const COLUMNS = "id, parent_id, name, slug, active, sort_order";

interface CategoryRow {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string;
  active: boolean;
  sort_order: number;
}

function rowToCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    parentId: row.parent_id ?? null,
    name: row.name,
    slug: row.slug,
    active: row.active,
    sortOrder: row.sort_order ?? 0,
  };
}

export async function listCategories(
  opts: { activeOnly?: boolean } = {}
): Promise<Category[]> {
  let query = supabaseAdmin()
    .from(TABLE)
    .select(COLUMNS)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (opts.activeOnly) query = query.eq("active", true);

  const { data, error } = await query;
  if (error) throw error;
  return (data as CategoryRow[]).map(rowToCategory);
}

// Thrown for a change the tree cannot accept. Route handlers turn it into a 400.
export class CategoryRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CategoryRuleError";
  }
}

// Slugs only need to be unique among siblings, since URLs walk the tree.
async function uniqueSlug(
  desired: string,
  parentId: string | null,
  excludeId?: string
): Promise<string> {
  const base = slugify(desired) || "categoria";
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? base : base + "-" + n;
    let query = supabaseAdmin().from(TABLE).select("id").eq("slug", candidate);
    query = parentId ? query.eq("parent_id", parentId) : query.is("parent_id", null);
    const { data, error } = await query.limit(1).maybeSingle();
    if (error) throw error;
    const taken = data as { id: string } | null;
    if (!taken || taken.id === excludeId) return candidate;
  }
  return base + "-" + Date.now().toString(36);
}

// A category may not be moved under itself or one of its own descendants.
async function assertValidParent(id: string, parentId: string | null): Promise<void> {
  if (!parentId) return;
  if (parentId === id) throw new CategoryRuleError("Uma categoria não pode estar dentro de si mesma.");
  const all = await listCategories();
  if (!all.some((c) => c.id === parentId)) {
    throw new CategoryRuleError("A categoria-mãe não existe.");
  }
  if (ancestry(all, parentId).some((c) => c.id === id)) {
    throw new CategoryRuleError("Não pode mover uma categoria para dentro de uma subcategoria sua.");
  }
}

export type CategoryInput = {
  name: string;
  parentId?: string | null;
  slug?: string | null;
  active?: boolean;
  sortOrder?: number;
};

export async function createCategory(data: CategoryInput): Promise<Category> {
  const parentId = data.parentId ?? null;
  if (parentId) {
    const all = await listCategories();
    if (!all.some((c) => c.id === parentId)) {
      throw new CategoryRuleError("A categoria-mãe não existe.");
    }
  }
  const slug = await uniqueSlug(data.slug || data.name, parentId);
  const { data: row, error } = await supabaseAdmin()
    .from(TABLE)
    .insert({
      name: data.name,
      parent_id: parentId,
      slug,
      active: data.active ?? true,
      sort_order: data.sortOrder ?? 0,
    })
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return rowToCategory(row as CategoryRow);
}

export async function updateCategory(
  id: string,
  patch: Partial<CategoryInput>
): Promise<Category | null> {
  const { data: currentRow, error: readError } = await supabaseAdmin()
    .from(TABLE)
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (readError) throw readError;
  if (!currentRow) return null;
  const current = rowToCategory(currentRow as CategoryRow);

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const parentId = patch.parentId !== undefined ? patch.parentId ?? null : current.parentId;

  if (patch.parentId !== undefined) {
    await assertValidParent(id, parentId);
    update.parent_id = parentId;
  }
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.active !== undefined) update.active = patch.active;
  if (patch.sortOrder !== undefined) update.sort_order = patch.sortOrder;

  // Renaming keeps the slug, so existing links keep working. The slug is
  // re-checked when the category moves, since its new siblings may already use
  // it, or when it is set explicitly.
  if (patch.slug !== undefined || patch.parentId !== undefined) {
    update.slug = await uniqueSlug(patch.slug || current.slug, parentId, id);
  }

  const { data: row, error } = await supabaseAdmin()
    .from(TABLE)
    .update(update)
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw error;
  return row ? rowToCategory(row as CategoryRow) : null;
}

// Products in the category are kept, just uncategorised (on delete set null).
// A category that still has subcategories is refused rather than cascading.
export async function deleteCategory(id: string): Promise<void> {
  const { count, error: countError } = await supabaseAdmin()
    .from(TABLE)
    .select("id", { count: "exact", head: true })
    .eq("parent_id", id);
  if (countError) throw countError;
  if ((count ?? 0) > 0) {
    throw new CategoryRuleError("Apague ou mova primeiro as subcategorias.");
  }

  const { error } = await supabaseAdmin().from(TABLE).delete().eq("id", id);
  if (error) throw error;
}
