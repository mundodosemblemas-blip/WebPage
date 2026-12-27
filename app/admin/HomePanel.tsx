"use client";

// The home page ("Montra"): the banner, and which rows of products follow it.
//
// Until a layout is saved the page arranges itself (pre-sale and sale rows when
// there is something in them, then a row per club and per top-level
// category). "Personalizar" starts from exactly that, to edit; "Voltar ao
// automático" goes back. Rows that would come out empty are hidden on the
// page, so a row for an empty category does no harm.

import { useCallback, useEffect, useMemo, useState } from "react";
import { compressImage } from "@/lib/image-compress";
import { buildTree, flattenTree } from "@/lib/catalog";
import { PageHeader } from "./ui";
import { DEFAULT_ANNOUNCEMENTS, MAX_ANNOUNCEMENTS, MAX_ANNOUNCEMENT_LENGTH } from "@/lib/marketing";
import {
  FALLBACK_IMAGE,
  HOME_SECTION_KINDS,
  MAX_HOME_SECTIONS,
  MAX_SECTION_ITEMS,
  foldText,
  type AdminProduct,
  type Category,
  type Club,
  type HomeSection,
  type HomeSettings,
} from "@/lib/types";

let nextId = 0;
const newId = () => "s" + Date.now().toString(36) + (nextId++).toString(36);

async function uploadImage(file: File): Promise<string> {
  const blob = await compressImage(file);
  const slot = await fetch("/api/admin/uploads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: blob.type }),
  });
  const data = await slot.json();
  if (!slot.ok) throw new Error(data.error ?? "Não foi possível preparar o envio.");
  const put = await fetch(data.signedUrl, { method: "PUT", headers: { "Content-Type": blob.type }, body: blob });
  if (!put.ok) throw new Error("O envio da imagem falhou.");
  return data.publicUrl as string;
}

export default function HomePanel() {
  const [home, setHome] = useState<HomeSettings>({});
  const [savedImage, setSavedImage] = useState<string | undefined>(undefined);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [pickFor, setPickFor] = useState<string | null>(null);
  const [pick, setPick] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, c, cat, p] = await Promise.all([
        fetch("/api/admin/settings"),
        fetch("/api/admin/clubs"),
        fetch("/api/admin/categories"),
        fetch("/api/admin/products"),
      ]);
      const data = await s.json();
      if (!s.ok) {
        setError(data.error ?? "Não foi possível carregar.");
        return;
      }
      setHome(data.home ?? {});
      setSavedImage(data.home?.heroImage);
      if (c.ok) setClubs((await c.json()).clubs ?? []);
      if (cat.ok) setCategories((await cat.json()).categories ?? []);
      if (p.ok) setProducts((await p.json()).products ?? []);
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
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const sections = home.sections;

  // The automatic layout, as a starting point to edit.
  function personalise() {
    const auto: HomeSection[] = [
      { id: newId(), kind: "preorder", limit: 12 },
      { id: newId(), kind: "sale", limit: 12 },
      ...clubs.filter((c) => c.active).map((c) => ({ id: newId(), kind: "club" as const, ref: c.id, limit: 12 })),
      ...buildTree(categories.filter((c) => c.active))
        .map((top) => ({ id: newId(), kind: "category" as const, ref: top.id, limit: 12 })),
    ];
    setHome({ ...home, sections: auto });
  }

  function setSections(next: HomeSection[] | undefined) {
    setHome({ ...home, sections: next });
  }

  function update(id: string, patch: Partial<HomeSection>) {
    setSections((sections ?? []).map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function move(id: string, delta: -1 | 1) {
    const list = (sections ?? []).slice();
    const i = list.findIndex((s) => s.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setSections(list);
  }

  async function chooseImage(file: File) {
    setUploading(true);
    setMessage("");
    try {
      setHome({ ...home, heroImage: await uploadImage(file) });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Falha no envio da imagem.");
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ home: { ...home, sections: home.sections ?? null } }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "Não foi possível guardar.");
        return;
      }
      // A replaced banner photo is now unused: let the server drop it (it
      // only ever deletes files nothing refers to).
      if (savedImage && savedImage !== data.home?.heroImage) {
        fetch("/api/admin/uploads", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls: [savedImage] }),
        }).catch(() => {});
      }
      setHome(data.home ?? {});
      setSavedImage(data.home?.heroImage);
      setMessage("Guardado. A página inicial já mostra as alterações.");
    } catch {
      setMessage("Falha de ligação.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-center text-on-surface-variant py-10">A carregar…</p>;
  if (error) {
    return (
      <div className="text-center py-10">
        <p className="text-error mb-3">{error}</p>
        <button onClick={load} className="bg-primary text-on-primary px-4 py-2 rounded-lg font-label-md text-label-md">
          Tentar novamente
        </button>
      </div>
    );
  }

  const candidates = (exclude: string[]) => {
    const needle = foldText(pick.trim());
    return products
      .filter((p) => p.active && !exclude.includes(p.id))
      .filter((p) => !needle || foldText(p.name).includes(needle))
      .slice(0, 8);
  };

  return (
    <div className="flex flex-col gap-5 pb-24">
      <PageHeader title="Montra" description="A página inicial da loja: o destaque e as secções de produtos." />
      <MessagesEditor
        messages={home.announcements ?? DEFAULT_ANNOUNCEMENTS}
        custom={home.announcements !== undefined}
        onChange={(announcements) => setHome({ ...home, announcements })}
      />

      <section className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-3">
        <div>
          <h2 className="font-headline-md text-headline-md text-on-surface">Destaque (topo da página)</h2>
          <p className="font-label-sm text-label-sm text-on-surface-variant">
            Vazio = o texto de sempre. Os botões de cada clube aparecem sozinhos.
          </p>
        </div>
        <Field label="Título">
          <input
            value={home.heroTitle ?? ""}
            onChange={(e) => setHome({ ...home, heroTitle: e.target.value })}
            placeholder="A sua loja de pins nacional"
            maxLength={120}
            className={inputCls}
          />
        </Field>
        <Field label="Texto">
          <textarea
            value={home.heroText ?? ""}
            onChange={(e) => setHome({ ...home, heroText: e.target.value })}
            placeholder="Chega de esperar anos por pins e emblemas…"
            maxLength={300}
            rows={2}
            className={inputCls + " resize-y"}
          />
        </Field>
        <div className="flex items-center gap-3">
          <div className="w-32 h-16 rounded-lg overflow-hidden bg-primary flex-none">
            {home.heroImage && <img src={home.heroImage} alt="" className="w-full h-full object-cover" />}
          </div>
          <div className="flex flex-col gap-1">
            <label className="flex items-center gap-1 text-primary font-label-md text-label-md cursor-pointer">
              <span className="material-symbols-outlined text-[18px]">{uploading ? "hourglass_top" : "image"}</span>
              {uploading ? "A enviar…" : home.heroImage ? "Trocar foto de fundo" : "Pôr uma foto de fundo"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) chooseImage(f);
                  e.target.value = "";
                }}
              />
            </label>
            {home.heroImage && (
              <button
                type="button"
                onClick={() => setHome({ ...home, heroImage: undefined })}
                className="self-start text-error font-label-sm text-label-sm hover:underline"
              >
                Tirar a foto
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-headline-md text-headline-md text-on-surface">Secções de produtos</h2>
            <p className="font-label-sm text-label-sm text-on-surface-variant">
              {sections
                ? "Pela ordem em que aparecem. Secções sem produtos não aparecem na loja."
                : "Automático: pré-venda e promoções (quando há), depois uma linha por clube e por categoria."}
            </p>
          </div>
          {sections ? (
            <button
              type="button"
              onClick={() => setSections(undefined)}
              className="text-on-surface-variant font-label-sm text-label-sm hover:underline flex-none"
            >
              Voltar ao automático
            </button>
          ) : (
            <button
              type="button"
              onClick={personalise}
              className="bg-primary text-on-primary font-label-md text-label-md px-3 py-2 rounded-xl flex-none"
            >
              Personalizar
            </button>
          )}
        </div>

        {sections?.map((s, i) => (
          <div key={s.id} className="border border-outline-variant/40 rounded-xl p-3 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={s.kind}
                onChange={(e) =>
                  update(s.id, { kind: e.target.value as HomeSection["kind"], ref: undefined, productIds: undefined })
                }
                aria-label="Tipo de secção"
                className={inputCls + " w-44"}
              >
                {HOME_SECTION_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
              {s.kind === "club" && (
                <select
                  value={s.ref ?? ""}
                  onChange={(e) => update(s.id, { ref: e.target.value })}
                  aria-label="Clube"
                  className={inputCls + " w-48"}
                >
                  <option value="">Escolha o clube…</option>
                  {clubs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              {s.kind === "category" && (
                <select
                  value={s.ref ?? ""}
                  onChange={(e) => update(s.id, { ref: e.target.value })}
                  aria-label="Categoria"
                  className={inputCls + " w-56"}
                >
                  <option value="">Escolha a categoria…</option>
                  {categoryRows.map(({ node, depth }) => (
                    <option key={node.id} value={node.id}>
                      {"\u00a0\u00a0\u00a0".repeat(depth) + node.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="ml-auto flex items-center">
                <IconButton icon="arrow_upward" label="Subir" disabled={i === 0} onClick={() => move(s.id, -1)} />
                <IconButton
                  icon="arrow_downward"
                  label="Descer"
                  disabled={i === sections.length - 1}
                  onClick={() => move(s.id, 1)}
                />
                <IconButton icon="close" label="Remover" tone="error" onClick={() => setSections(sections.filter((x) => x.id !== s.id))} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={s.title ?? ""}
                onChange={(e) => update(s.id, { title: e.target.value })}
                placeholder="Título (vazio = automático)"
                aria-label="Título da secção"
                maxLength={80}
                className={inputCls + " flex-1 min-w-[12rem]"}
              />
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant">
                Até
                <input
                  type="number"
                  min={1}
                  max={MAX_SECTION_ITEMS}
                  value={s.limit}
                  onChange={(e) => update(s.id, { limit: Number(e.target.value) || 1 })}
                  className={inputCls + " w-20"}
                />
                produtos
              </label>
            </div>

            {s.kind === "products" && (
              <div className="flex flex-col gap-1.5">
                {(s.productIds ?? []).map((id) => {
                  const p = productById.get(id);
                  return (
                    <div key={id} className="flex items-center gap-2">
                      <img src={p?.image || FALLBACK_IMAGE} alt="" className="w-8 h-8 rounded object-cover" />
                      <span className="flex-1 truncate font-body-md text-body-md">{p?.name ?? "Produto apagado"}</span>
                      <IconButton
                        icon="close"
                        label="Retirar"
                        tone="error"
                        onClick={() => update(s.id, { productIds: (s.productIds ?? []).filter((x) => x !== id) })}
                      />
                    </div>
                  );
                })}
                {pickFor === s.id ? (
                  <div className="flex flex-col gap-1">
                    <input
                      autoFocus
                      type="search"
                      value={pick}
                      onChange={(e) => setPick(e.target.value)}
                      placeholder="Procurar produto…"
                      className={inputCls}
                    />
                    {candidates(s.productIds ?? []).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => update(s.id, { productIds: [...(s.productIds ?? []), p.id] })}
                        className="flex items-center gap-2 text-left px-2 py-1 rounded-lg hover:bg-surface-container-low"
                      >
                        <span className="material-symbols-outlined text-[18px] text-primary">add</span>
                        <span className="truncate font-body-md text-body-md">{p.name}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPickFor(null);
                        setPick("");
                      }}
                      className="self-start font-label-sm text-label-sm text-on-surface-variant hover:underline"
                    >
                      Fechar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setPickFor(s.id);
                      setPick("");
                    }}
                    className="self-start flex items-center gap-1 text-primary font-label-sm text-label-sm hover:underline"
                  >
                    <span className="material-symbols-outlined text-[16px]">add</span>
                    Escolher produtos
                  </button>
                )}
              </div>
            )}
          </div>
        ))}

        {sections && sections.length < MAX_HOME_SECTIONS && (
          <button
            type="button"
            onClick={() => setSections([...sections, { id: newId(), kind: "new", limit: 12 }])}
            className="self-start flex items-center gap-1 text-primary font-label-md text-label-md hover:underline"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            Adicionar secção
          </button>
        )}
      </section>

      <div className="fixed bottom-0 right-0 left-0 lg:left-64 z-40 bg-white/95 backdrop-blur border-t border-outline-variant/50">
        <div className="max-w-6xl mx-auto w-full px-4 lg:px-8 py-3 pb-[max(12px,env(safe-area-inset-bottom))] flex items-center justify-end gap-3">
          {message && <span className="font-label-sm text-label-sm text-on-surface-variant">{message}</span>}
          <a href="/" target="_blank" rel="noreferrer" className="font-label-md text-label-md text-primary hover:underline">
            Ver a loja
          </a>
          <button
            onClick={save}
            disabled={saving || uploading}
            className="bg-primary text-on-primary font-label-md text-label-md px-5 py-2.5 rounded-xl disabled:opacity-50 active:scale-95 transition-transform"
          >
            {saving ? "A guardar…" : "Guardar montra"}
          </button>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  "min-h-[42px] rounded-xl border border-outline-variant bg-white px-3 py-2 text-[16px] sm:text-[14px] text-on-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-label-md text-label-md text-on-surface">{label}</span>
      {children}
    </label>
  );
}

function IconButton({
  icon,
  label,
  onClick,
  disabled,
  tone,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "error";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={
        "w-8 h-8 grid place-items-center rounded-full disabled:opacity-30 " +
        (tone === "error" ? "text-error hover:bg-error-container/40" : "text-on-surface-variant hover:bg-surface-container-low")
      }
    >
      <span className="material-symbols-outlined text-[18px]">{icon}</span>
    </button>
  );
}

// The scrolling messages in the blue strip at the top of every shop page.
// Until edited, the shop shows the default messages (and this list starts
// from them); "Repor" goes back to the defaults.
function MessagesEditor({
  messages,
  custom,
  onChange,
}: {
  messages: string[];
  custom: boolean;
  onChange: (next: string[] | undefined) => void;
}) {
  const set = (i: number, value: string) => onChange(messages.map((m, j) => (j === i ? value : m)));
  const move = (i: number, d: -1 | 1) => {
    const next = messages.slice();
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <section className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-headline-md text-headline-md text-on-surface">Mensagens no topo</h2>
          <p className="font-label-sm text-label-sm text-on-surface-variant">
            Passam a correr na faixa azul, no topo de todas as páginas da loja. Até {MAX_ANNOUNCEMENTS} mensagens.
          </p>
        </div>
        {custom && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="text-on-surface-variant font-label-sm text-label-sm hover:underline flex-none"
          >
            Repor predefinidas
          </button>
        )}
      </div>

      {messages.map((m, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            value={m}
            onChange={(e) => set(i, e.target.value)}
            maxLength={MAX_ANNOUNCEMENT_LENGTH}
            aria-label={"Mensagem " + (i + 1)}
            className={inputCls + " flex-1 min-w-0"}
          />
          <IconButton icon="arrow_upward" label="Subir" disabled={i === 0} onClick={() => move(i, -1)} />
          <IconButton icon="arrow_downward" label="Descer" disabled={i === messages.length - 1} onClick={() => move(i, 1)} />
          <IconButton icon="close" label="Retirar" tone="error" onClick={() => onChange(messages.filter((_, j) => j !== i))} />
        </div>
      ))}
      {messages.length === 0 && (
        <p className="font-label-sm text-label-sm text-on-surface-variant">Sem mensagens: a faixa fica só com o e-mail.</p>
      )}
      {messages.length < MAX_ANNOUNCEMENTS && (
        <button
          type="button"
          onClick={() => onChange([...messages, ""])}
          className="self-start flex items-center gap-1 text-primary font-label-md text-label-md hover:underline"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          Adicionar mensagem
        </button>
      )}
    </section>
  );
}
