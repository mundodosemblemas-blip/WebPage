"use client";

// The catalog tree: Especialidades > Estudo da natureza, and so on. The same
// tree serves every club — the storefront menu for a club shows only the
// categories that have products for it, so empty categories cost nothing.
//
// Renaming keeps a category's link (its slug) so shared URLs keep working.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ancestry, buildTree, descendantIds, flattenTree } from "@/lib/catalog";
import { PageHeader } from "./ui";
import type { AdminProduct, Category } from "@/lib/types";

export default function CategoriesPanel() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editParent, setEditParent] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [cRes, pRes] = await Promise.all([
        fetch("/api/admin/categories"),
        fetch("/api/admin/products"),
      ]);
      const cData = await cRes.json();
      if (!cRes.ok) {
        setError(cData.error ?? "Não foi possível carregar as categorias.");
        return;
      }
      setCategories(cData.categories);
      // Products only feed the counts; the tree still works without them.
      if (pRes.ok) setProducts((await pRes.json()).products ?? []);
    } catch {
      setError("Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => flattenTree(buildTree(categories)), [categories]);

  // Products filed directly in a category, and in it plus everything below.
  const counts = useMemo(() => {
    const direct = new Map<string, number>();
    for (const p of products) {
      if (p.categoryId) direct.set(p.categoryId, (direct.get(p.categoryId) ?? 0) + 1);
    }
    const total = new Map<string, number>();
    for (const c of categories) {
      total.set(
        c.id,
        descendantIds(categories, c.id).reduce((sum, id) => sum + (direct.get(id) ?? 0), 0)
      );
    }
    return { direct, total };
  }, [categories, products]);

  const uncategorised = products.filter((p) => !p.categoryId).length;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    setAddError("");
    try {
      const siblings = categories.filter((c) => (c.parentId ?? "") === parentId);
      const res = await fetch("/api/admin/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          parentId: parentId || null,
          sortOrder: siblings.reduce((m, c) => Math.max(m, c.sortOrder), 0) + 1,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAddError(data.error ?? "Não foi possível salvar a categoria.");
        return;
      }
      setCategories((list) => [...list, data.category as Category]);
      setName("");
    } catch {
      setAddError("Falha de ligação.");
    } finally {
      setAdding(false);
    }
  }

  async function patch(c: Category, body: Record<string, unknown>): Promise<boolean> {
    try {
      const res = await fetch("/api/admin/categories/" + c.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error ?? "Não foi possível atualizar a categoria.");
        return false;
      }
      setCategories((list) => list.map((x) => (x.id === c.id ? (data.category as Category) : x)));
      return true;
    } catch {
      alert("Falha de ligação.");
      return false;
    }
  }

  async function remove(c: Category) {
    const n = counts.direct.get(c.id) ?? 0;
    const message =
      'Apagar a categoria "' + c.name + '"?' +
      (n > 0 ? " Os " + n + " produtos nela não são apagados — ficam sem categoria." : "");
    if (!confirm(message)) return;
    setBusyId(c.id);
    try {
      const res = await fetch("/api/admin/categories/" + c.id, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        alert(data.error ?? "Não foi possível apagar a categoria.");
        return;
      }
      setCategories((list) => list.filter((x) => x.id !== c.id));
      setProducts((list) => list.map((p) => (p.categoryId === c.id ? { ...p, categoryId: null } : p)));
    } catch {
      alert("Falha de ligação.");
    } finally {
      setBusyId(null);
    }
  }

  // Moves a category one place up or down among its siblings. Siblings are
  // renumbered 1..n in the new order, so equal sort values never get stuck.
  async function move(c: Category, delta: -1 | 1) {
    const siblings = rows
      .map((r) => r.node)
      .filter((n) => (n.parentId ?? null) === (c.parentId ?? null));
    const from = siblings.findIndex((s) => s.id === c.id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= siblings.length) return;

    const order = siblings.slice();
    [order[from], order[to]] = [order[to], order[from]];
    setBusyId(c.id);
    for (let i = 0; i < order.length; i++) {
      if (order[i].sortOrder !== i + 1) {
        if (!(await patch(order[i], { sortOrder: i + 1 }))) break;
      }
    }
    setBusyId(null);
  }

  function startEdit(c: Category) {
    setEditingId(c.id);
    setEditName(c.name);
    setEditParent(c.parentId ?? "");
  }

  async function saveEdit(c: Category) {
    const trimmed = editName.trim();
    if (!trimmed) return;
    const body: Record<string, unknown> = {};
    if (trimmed !== c.name) body.name = trimmed;
    if (editParent !== (c.parentId ?? "")) {
      const siblings = categories.filter((x) => (x.parentId ?? "") === editParent);
      body.parentId = editParent || null;
      body.sortOrder = siblings.reduce((m, x) => Math.max(m, x.sortOrder), 0) + 1;
    }
    if (Object.keys(body).length === 0) return setEditingId(null);
    setBusyId(c.id);
    if (await patch(c, body)) setEditingId(null);
    setBusyId(null);
  }

  // Where a category may be moved: anywhere except itself and its own subtree.
  function parentOptions(excludeId?: string) {
    const blocked = excludeId ? new Set(descendantIds(categories, excludeId)) : new Set<string>();
    return rows.filter((r) => !blocked.has(r.node.id));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <PageHeader title="Categorias" description="A árvore do catálogo, a mesma para todos os clubes. Na loja só aparecem as que têm produtos." />
        <p className="font-label-sm text-label-sm text-on-surface-variant">
          A mesma árvore serve todos os clubes. Na loja só aparecem as categorias
          que têm produtos ativos para esse clube.
        </p>
      </div>

      <form
        onSubmit={add}
        className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-2"
      >
        <span className="font-label-md text-label-md">Nova categoria</span>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome, ex.: Arganéis 3D"
            aria-label="Nome da nova categoria"
            className={inputCls + " flex-1"}
          />
          <select
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            aria-label="Dentro de"
            className={inputCls + " sm:w-56"}
          >
            <option value="">— Categoria principal —</option>
            {rows.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {"  ".repeat(depth) + node.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={adding || !name.trim()}
            className="bg-primary text-on-primary font-label-md text-label-md px-4 py-2 rounded-xl disabled:opacity-50 active:scale-95 transition-transform flex-none"
          >
            {adding ? "A guardar…" : "Adicionar"}
          </button>
        </div>
        {addError && <p className="text-error font-label-sm text-label-sm">{addError}</p>}
      </form>

      {loading && (
        <p className="text-center text-on-surface-variant py-10">A carregar categorias…</p>
      )}

      {error && (
        <div className="text-center py-10">
          <p className="text-error mb-3">{error}</p>
          <button
            onClick={load}
            className="bg-primary text-on-primary px-4 py-2 rounded-lg font-label-md text-label-md"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {!loading && !error && uncategorised > 0 && (
        <p className="bg-secondary-container/40 text-on-surface rounded-xl px-3 py-2 font-label-sm text-label-sm">
          {uncategorised} {uncategorised === 1 ? "produto está" : "produtos estão"} sem
          categoria — aparecem em “Todos os produtos” e nas pesquisas, mas em nenhuma
          categoria do menu.
        </p>
      )}

      {!loading && !error && (
        <div className="bg-surface-container-lowest rounded-xl card-shadow divide-y divide-outline-variant/30">
          {rows.map(({ node: c, depth }) => {
            const path = ancestry(categories, c.id);
            const hiddenByParent = path.slice(0, -1).some((a) => !a.active);
            const total = counts.total.get(c.id) ?? 0;
            const siblings = categories.filter((x) => (x.parentId ?? null) === (c.parentId ?? null));
            const position = rows
              .map((r) => r.node)
              .filter((n) => (n.parentId ?? null) === (c.parentId ?? null))
              .findIndex((n) => n.id === c.id);

            return (
              <div
                key={c.id}
                className={
                  "p-2.5 flex items-center gap-2 " +
                  (c.active && !hiddenByParent ? "" : "opacity-60")
                }
                style={{ paddingLeft: 10 + depth * 22 }}
              >
                {editingId === c.id ? (
                  <div className="flex-1 min-w-0 flex flex-col sm:flex-row gap-2">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveEdit(c);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      autoFocus
                      aria-label="Nome"
                      className={inputCls + " flex-1"}
                    />
                    <select
                      value={editParent}
                      onChange={(e) => setEditParent(e.target.value)}
                      aria-label="Dentro de"
                      className={inputCls + " sm:w-52"}
                    >
                      <option value="">— Categoria principal —</option>
                      {parentOptions(c.id).map(({ node, depth: d }) => (
                        <option key={node.id} value={node.id}>
                          {"  ".repeat(d) + node.name}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-1 flex-none">
                      <button
                        onClick={() => saveEdit(c)}
                        disabled={busyId === c.id}
                        className="px-3 py-2 rounded-lg bg-primary text-on-primary font-label-sm text-label-sm disabled:opacity-50"
                      >
                        Guardar
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-3 py-2 rounded-lg bg-surface-container-high font-label-sm text-label-sm"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {depth > 0 && (
                      <span className="material-symbols-outlined text-[16px] text-outline -ml-1" aria-hidden>
                        subdirectory_arrow_right
                      </span>
                    )}
                    <div className="flex-1 min-w-0">
                      <div
                        className={
                          "text-on-surface truncate " +
                          (depth === 0
                            ? "font-body-md text-body-md font-semibold"
                            : "font-body-md text-body-md")
                        }
                      >
                        {c.name}
                      </div>
                      <div className="font-label-sm text-label-sm text-on-surface-variant truncate">
                        /{path.map((p) => p.slug).join("/")}
                        {" · "}
                        {total} {total === 1 ? "produto" : "produtos"}
                        {!c.active && " · oculta"}
                        {c.active && hiddenByParent && " · oculta pela categoria-mãe"}
                      </div>
                    </div>
                    <IconButton
                      icon="arrow_upward"
                      title="Subir"
                      disabled={busyId !== null || position <= 0}
                      onClick={() => move(c, -1)}
                    />
                    <IconButton
                      icon="arrow_downward"
                      title="Descer"
                      disabled={busyId !== null || position >= siblings.length - 1}
                      onClick={() => move(c, 1)}
                    />
                    <IconButton
                      icon={c.active ? "visibility" : "visibility_off"}
                      title={c.active ? "Ocultar" : "Mostrar"}
                      disabled={busyId !== null}
                      onClick={() => patch(c, { active: !c.active })}
                    />
                    <IconButton
                      icon="edit"
                      title="Renomear ou mover"
                      tone="primary"
                      disabled={busyId !== null}
                      onClick={() => startEdit(c)}
                    />
                    <IconButton
                      icon="delete"
                      title="Apagar"
                      tone="error"
                      disabled={busyId !== null}
                      onClick={() => remove(c)}
                    />
                  </>
                )}
              </div>
            );
          })}
          {rows.length === 0 && (
            <p className="text-center text-on-surface-variant py-8">
              Nenhuma categoria ainda. Adicione a primeira acima.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const inputCls =
  "w-full min-h-[42px] rounded-xl border border-outline-variant bg-white px-3 py-2 text-[16px] sm:text-[14px] text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

function IconButton({
  icon,
  title,
  onClick,
  disabled,
  tone = "neutral",
}: {
  icon: string;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "neutral" | "primary" | "error";
}) {
  const color =
    tone === "primary"
      ? "text-primary hover:bg-surface-container-low"
      : tone === "error"
        ? "text-error hover:bg-error-container/40"
        : "text-on-surface-variant hover:bg-surface-container-low";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={"w-8 h-8 grid place-items-center rounded-full flex-none disabled:opacity-30 " + color}
    >
      <span className="material-symbols-outlined text-[18px]">{icon}</span>
    </button>
  );
}
