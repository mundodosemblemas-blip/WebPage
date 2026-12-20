"use client";

// Admin product catalog. All writes go through /api/admin/products, which
// checks the session cookie.
//
// This screen is the only place supplier cost and packing weight are shown or
// edited — those fields are stripped from every public query, so they never
// reach the storefront.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ImageManager, { type Photos } from "./ImageManager";
import { Badge, Button, Card, EmptyState, ErrorBox, Field, IconButton, Loading, PageHeader, Sheet, inputCls, money } from "./ui";
import { ancestry, buildTree, descendantIds, flattenTree } from "@/lib/catalog";
import {
  BADGE_SUGGESTIONS,
  FALLBACK_IMAGE,
  MAX_BADGE_LENGTH,
  foldText,
  type AdminProduct,
  type Category,
  type Club,
} from "@/lib/types";

interface FormState {
  name: string;
  slug: string;
  description: string;
  categoryId: string;
  clubIds: string[];
  size: string;
  finish: string;
  price: string;
  compareAtPrice: string;
  badge: string;
  stockQty: string;
  costUsd50: string;
  costUsd100: string;
  pkgWeightG: string;
  photos: Photos;
  active: boolean;
  sortOrder: string;
}

function emptyForm(): FormState {
  return {
    name: "",
    slug: "",
    description: "",
    categoryId: "",
    clubIds: [],
    size: "",
    finish: "",
    price: "",
    compareAtPrice: "",
    badge: "",
    stockQty: "",
    costUsd50: "",
    costUsd100: "",
    pkgWeightG: "",
    photos: { main: "", gallery: [] },
    active: true,
    sortOrder: "0",
  };
}

function numToField(n: number | null): string {
  return n === null || n === undefined ? "" : String(n);
}

function toForm(p: AdminProduct): FormState {
  return {
    name: p.name,
    slug: p.slug ?? "",
    description: p.description ?? "",
    categoryId: p.categoryId ?? "",
    clubIds: p.clubIds,
    size: p.size ?? "",
    finish: p.finish ?? "",
    price: String(p.price),
    compareAtPrice: numToField(p.compareAtPrice),
    badge: p.badge ?? "",
    stockQty: numToField(p.stockQty),
    costUsd50: numToField(p.costUsd50),
    costUsd100: numToField(p.costUsd100),
    pkgWeightG: numToField(p.pkgWeightG),
    photos: { main: p.image ?? "", gallery: p.gallery },
    active: p.active,
    sortOrder: String(p.sortOrder),
  };
}

export default function ProductsPanel() {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterText, setFilterText] = useState("");
  const [filterCategory, setFilterCategory] = useState("");

  // null = closed, "new" = create, otherwise a product id
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [photosBusy, setPhotosBusy] = useState(false);

  // Photos uploaded while this form is open. Uploads go to Storage before the
  // product is saved, so if the edit is abandoned — or a photo is uploaded and
  // then removed again — those files would be left behind. On close they are
  // handed to the server, which deletes only the ones no product references.
  const sessionUploads = useRef<string[]>([]);

  const discardUnusedUploads = useCallback(() => {
    const urls = sessionUploads.current;
    sessionUploads.current = [];
    if (urls.length === 0) return;
    fetch("/api/admin/uploads", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ urls }),
    }).catch(() => {
      // Best effort: a leftover file costs storage, never correctness.
    });
  }, []);

  function closeForm() {
    discardUnusedUploads();
    setEditingId(null);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      // Clubs and categories are needed for the pickers, so all load together.
      const [pRes, cRes, catRes] = await Promise.all([
        fetch("/api/admin/products"),
        fetch("/api/admin/clubs"),
        fetch("/api/admin/categories"),
      ]);
      const pData = await pRes.json();
      if (!pRes.ok) {
        setError(pData.error ?? "Não foi possível carregar os produtos.");
        return;
      }
      setProducts(pData.products);
      if (cRes.ok) setClubs((await cRes.json()).clubs ?? []);
      if (catRes.ok) setCategories((await catRes.json()).categories ?? []);
    } catch {
      setError("Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const categoryRows = useMemo(() => flattenTree(buildTree(categories)), [categories]);

  function categoryLabel(id: string | null): string {
    if (!id) return "Sem categoria";
    const path = ancestry(categories, id);
    return path.length ? path.map((c) => c.name).join(" › ") : "Categoria apagada";
  }

  // The list filter: by name, and by category (its subcategories included).
  const shown = useMemo(() => {
    const needle = foldText(filterText.trim());
    const inCategory =
      filterCategory === "none"
        ? null
        : filterCategory
          ? new Set(descendantIds(categories, filterCategory))
          : undefined;
    return products.filter((p) => {
      if (inCategory === null && p.categoryId) return false;
      if (inCategory && !(p.categoryId && inCategory.has(p.categoryId))) return false;
      return !needle || foldText(p.name).includes(needle);
    });
  }, [products, categories, filterText, filterCategory]);

  function openNew() {
    discardUnusedUploads();
    setForm(emptyForm());
    setFormError("");
    setEditingId("new");
  }

  function openEdit(p: AdminProduct) {
    discardUnusedUploads();
    setForm(toForm(p));
    setFormError("");
    setEditingId(p.id);
  }

  async function saveForm(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (photosBusy) return setFormError("Aguarde o fim do envio das fotos.");

    const name = form.name.trim();
    const price = Number(form.price);
    if (!name) return setFormError("Informe o nome.");
    if (!Number.isFinite(price) || price < 0)
      return setFormError("Preço de venda inválido.");
    const was = form.compareAtPrice.trim() === "" ? null : Number(form.compareAtPrice);
    if (was !== null && (!Number.isFinite(was) || was <= price))
      return setFormError("O preço antigo tem de ser maior que o preço de venda (ou ficar vazio).");

    // Empty strings are sent through as-is: the server reads them as "clear
    // this column", which is how a cost is removed once entered.
    const payload = {
      name,
      slug: form.slug.trim(),
      description: form.description.trim(),
      categoryId: form.categoryId,
      clubIds: form.clubIds,
      compareAtPrice: form.compareAtPrice.trim(),
      badge: form.badge.trim(),
      stockQty: form.stockQty.trim(),
      size: form.size.trim(),
      finish: form.finish.trim(),
      price: Math.round(price),
      costUsd50: form.costUsd50.trim(),
      costUsd100: form.costUsd100.trim(),
      pkgWeightG: form.pkgWeightG.trim(),
      image: form.photos.main,
      gallery: form.photos.gallery,
      active: form.active,
      sortOrder: Number(form.sortOrder) || 0,
    };

    setSaving(true);
    setFormError("");
    try {
      const creating = editingId === "new";
      const res = await fetch(
        creating ? "/api/admin/products" : "/api/admin/products/" + editingId,
        {
          method: creating ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error ?? "Não foi possível salvar.");
        return;
      }
      const product = data.product as AdminProduct;
      setProducts((list) =>
        creating
          ? [...list, product]
          : list.map((p) => (p.id === product.id ? product : p))
      );
      // Saved photos are now referenced and survive; any uploaded-then-removed
      // ones are not, and get deleted.
      closeForm();
    } catch {
      setFormError("Falha de ligação. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  async function patch(p: AdminProduct, body: Record<string, unknown>) {
    try {
      const res = await fetch("/api/admin/products/" + p.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error ?? "Não foi possível atualizar o produto.");
        return;
      }
      setProducts((list) =>
        list.map((x) => (x.id === p.id ? (data.product as AdminProduct) : x))
      );
    } catch {
      alert("Falha de ligação.");
    }
  }

  async function remove(p: AdminProduct) {
    if (
      !confirm(
        'Apagar "' +
          p.name +
          '"? Os pedidos antigos mantêm o registo, mas o produto deixa de existir. Para apenas o esconder, use o botão de mostrar/ocultar.'
      )
    )
      return;
    try {
      const res = await fetch("/api/admin/products/" + p.id, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        alert(data.error ?? "Não foi possível apagar o produto.");
        return;
      }
      setProducts((list) => list.filter((x) => x.id !== p.id));
    } catch {
      alert("Falha de ligação.");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Produtos"
        description="O catálogo: preços, fotos, categorias, clubes e stock. Custos de fornecedor e peso nunca aparecem na loja."
        actions={
          <Button variant="primary" icon="add" onClick={openNew}>
            Novo produto
          </Button>
        }
      />

      <Sheet
        open={Boolean(editingId)}
        wide
        title={editingId === "new" ? "Novo produto" : form.name || "Editar produto"}
        onClose={closeForm}
        footer={
          <>
            {formError && <span className="text-error text-[13px] mr-auto">{formError}</span>}
            <Button onClick={closeForm}>Cancelar</Button>
            <Button variant="primary" type="submit" form="product-form" disabled={saving || photosBusy}>
              {saving ? "A guardar…" : photosBusy ? "A enviar fotos…" : "Guardar"}
            </Button>
          </>
        }
      >
        <form id="product-form" onSubmit={saveForm} className="flex flex-col gap-4">
          <Field label="Nome">
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={inputCls}
              autoFocus
            />
          </Field>

          <Field label="Categoria">
            <select
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              className={inputCls}
            >
              <option value="">— Sem categoria —</option>
              {categoryRows.map(({ node, depth }) => (
                <option key={node.id} value={node.id}>
                  {"\u00a0\u00a0\u00a0".repeat(depth) + node.name}
                  {node.active ? "" : " (oculta)"}
                </option>
              ))}
            </select>
          </Field>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="font-label-md text-label-md text-on-surface mb-1">
              Clubes{" "}
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                (pode escolher vários)
              </span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {clubs.map((c) => {
                const checked = form.clubIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={
                      "flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer font-body-md text-body-md transition-colors " +
                      (checked
                        ? "border-primary bg-primary-container/40 text-on-surface"
                        : "border-outline-variant/50 text-on-surface-variant")
                    }
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          clubIds: e.target.checked
                            ? [...form.clubIds, c.id]
                            : form.clubIds.filter((id) => id !== c.id),
                        })
                      }
                      className="w-4 h-4 accent-primary"
                    />
                    {c.name}
                    {c.active ? "" : " (oculto)"}
                  </label>
                );
              })}
            </div>
            {form.clubIds.length === 0 && (
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                Sem clube, o produto só aparece em “Todos os produtos” e nas pesquisas.
              </span>
            )}
          </fieldset>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Tamanho" className="flex-1">
              <input
                value={form.size}
                onChange={(e) => setForm({ ...form, size: e.target.value })}
                placeholder="25 mm"
                className={inputCls}
              />
            </Field>
            <Field label="Esmalte / acabamento" className="flex-1">
              <input
                value={form.finish}
                onChange={(e) => setForm({ ...form, finish: e.target.value })}
                placeholder="Soft enamel, dourado"
                className={inputCls}
              />
            </Field>
          </div>

          {/* Internal figures. Never shown in the storefront. */}
          <fieldset className="border border-outline-variant/40 rounded-xl p-3 flex flex-col gap-3">
            <legend className="px-1 font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
              Interno — não aparece na loja
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Custo 50 un. (USD)" className="flex-1">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={0}
                  value={form.costUsd50}
                  onChange={(e) => setForm({ ...form, costUsd50: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Custo 100 un. (USD)" className="flex-1">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={0}
                  value={form.costUsd100}
                  onChange={(e) => setForm({ ...form, costUsd100: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Peso (g)" className="w-28">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={form.pkgWeightG}
                  onChange={(e) => setForm({ ...form, pkgWeightG: e.target.value })}
                  className={inputCls}
                />
              </Field>
            </div>
          </fieldset>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Preço de venda (CVE)" className="flex-1">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Preço antigo (riscado)" className="flex-1">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={form.compareAtPrice}
                onChange={(e) => setForm({ ...form, compareAtPrice: e.target.value })}
                placeholder="vazio = sem promoção"
                className={inputCls}
              />
            </Field>
          </div>

          <Field label="Stock disponível para venda">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={form.stockQty}
              onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
              placeholder="vazio = não controlar stock"
              className={inputCls}
            />
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              Já descontados os pedidos em aberto — cada pedido tira daqui e
              devolve se for cancelado ou expirar. Com 0 e sem pré-venda aberta, o
              produto aparece como esgotado.
            </span>
          </Field>

          <Field label="Etiqueta no cartão (opcional)">
            <input
              value={form.badge}
              onChange={(e) => setForm({ ...form, badge: e.target.value })}
              list="badge-suggestions"
              maxLength={MAX_BADGE_LENGTH}
              placeholder="Mais vendido, Novo…"
              className={inputCls}
            />
            <datalist id="badge-suggestions">
              {BADGE_SUGGESTIONS.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </Field>

          <Field label="Descrição (aparece na página do produto)">
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={3}
              className={inputCls + " resize-y"}
            />
          </Field>

          <fieldset className="border border-outline-variant/40 rounded-xl p-3">
            <legend className="px-1 font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
              Fotos
            </legend>
            <ImageManager
              value={form.photos}
              onChange={(photos) => setForm((f) => ({ ...f, photos }))}
              onUploaded={(url) => sessionUploads.current.push(url)}
              onBusyChange={setPhotosBusy}
            />
          </fieldset>

          <Field label="Link (deixe vazio para gerar a partir do nome)">
            <input
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              placeholder="passarinhos"
              className={inputCls}
            />
          </Field>

          <div className="flex items-center gap-4">
            <Field label="Ordem" className="w-28">
              <input
                type="number"
                inputMode="numeric"
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
                className={inputCls}
              />
            </Field>
            <label className="flex items-center gap-2 mt-5 font-body-md text-body-md text-on-surface">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
                className="w-5 h-5 accent-primary"
              />
              Ativo (visível na loja)
            </label>
          </div>

        </form>
      </Sheet>

      {loading && <Loading />}
      {error && <ErrorBox message={error} onRetry={load} />}

      {!loading && !error && products.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]">search</span>
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Procurar por nome…"
              aria-label="Procurar produtos"
              className={inputCls + " pl-10"}
            />
          </div>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            aria-label="Filtrar por categoria"
            className={inputCls + " sm:w-64"}
          >
            <option value="">Todas as categorias</option>
            <option value="none">Sem categoria</option>
            {categoryRows.map(({ node, depth }) => (
              <option key={node.id} value={node.id}>
                {"\u00a0\u00a0\u00a0".repeat(depth) + node.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {!loading && !error && shown.length !== products.length && (
        <p className="text-[13px] text-on-surface-variant">
          {shown.length} de {products.length} produtos
        </p>
      )}

      {!loading && !error && shown.length > 0 && (
        <Card padded={false}>
          {/* Computer: table */}
          <div className="hidden md:block">
            <table className="w-full text-[14px]">
              <thead>
                <tr className="text-left text-[12px] text-on-surface-variant uppercase tracking-wide border-b border-outline-variant/50">
                  <th className="pl-5 py-3 font-semibold">Produto</th>
                  <th className="py-3 pr-3 font-semibold">Categoria · clubes</th>
                  <th className="py-3 pr-3 font-semibold text-right">Preço</th>
                  <th className="py-3 pr-3 font-semibold text-right">Stock</th>
                  <th className="py-3 pr-5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40">
                {shown.map((p) => (
                  <tr key={p.id} className={p.active ? "" : "opacity-60"}>
                    <td className="pl-5 py-2.5">
                      <button type="button" onClick={() => openEdit(p)} className="flex items-center gap-3 text-left min-w-0">
                        <img src={p.image || FALLBACK_IMAGE} alt="" className="w-11 h-11 rounded-lg object-cover flex-none bg-surface-container-low" />
                        <span className="min-w-0">
                          <span className="block font-semibold hover:text-primary truncate">{p.name}</span>
                          <span className="flex gap-1 mt-0.5">
                            {!p.active && <Badge>oculto</Badge>}
                            {p.badge && <Badge tone="info">{p.badge}</Badge>}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="py-2.5 pr-3 text-[13px] text-on-surface-variant max-w-[240px]">
                      <div className="truncate">{categoryLabel(p.categoryId)}</div>
                      <div className="truncate">
                        {p.clubIds.length ? clubs.filter((c) => p.clubIds.includes(c.id)).map((c) => c.name).join(", ") : "sem clube"}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right whitespace-nowrap">
                      <div className="font-semibold">{money(p.price)}</div>
                      {p.compareAtPrice !== null && p.compareAtPrice > p.price && (
                        <s className="text-[12px] text-on-surface-variant">{money(p.compareAtPrice)}</s>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {p.stockQty === null ? <Badge>sem controlo</Badge> : <Badge tone={p.stockQty === 0 ? "bad" : "good"}>{p.stockQty}</Badge>}
                    </td>
                    <td className="py-2.5 pr-5">
                      <div className="flex justify-end">
                        <IconButton icon={p.active ? "visibility" : "visibility_off"} label={p.active ? "Ocultar na loja" : "Mostrar na loja"} onClick={() => patch(p, { active: !p.active })} />
                        <IconButton icon="edit" label="Editar" tone="primary" onClick={() => openEdit(p)} />
                        <IconButton icon="delete" label="Apagar" tone="danger" onClick={() => remove(p)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: cards */}
          <ul className="md:hidden divide-y divide-outline-variant/40">
            {shown.map((p) => (
              <li key={p.id} className={"p-3 flex items-center gap-3 " + (p.active ? "" : "opacity-60")}>
                <button type="button" onClick={() => openEdit(p)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                  <img src={p.image || FALLBACK_IMAGE} alt="" className="w-14 h-14 rounded-xl object-cover flex-none bg-surface-container-low" />
                  <span className="min-w-0 flex flex-col gap-1">
                    <span className="font-semibold text-[15px] leading-snug">{p.name}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[13px]">
                      <strong>{money(p.price)}</strong>
                      {p.stockQty === null ? <Badge>sem controlo</Badge> : <Badge tone={p.stockQty === 0 ? "bad" : "good"}>{p.stockQty} em stock</Badge>}
                      {!p.active && <Badge>oculto</Badge>}
                    </span>
                  </span>
                </button>
                <IconButton icon={p.active ? "visibility" : "visibility_off"} label={p.active ? "Ocultar na loja" : "Mostrar na loja"} onClick={() => patch(p, { active: !p.active })} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!loading && !error && products.length === 0 && (
        <Card>
          <EmptyState icon="inventory_2" title="Ainda sem produtos">
            Use “Novo produto” para criar o primeiro.
          </EmptyState>
        </Card>
      )}
    </div>
  );
}


