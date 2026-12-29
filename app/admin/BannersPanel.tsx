"use client";

// The slideshow at the top of the home page: add, replace, reorder, hide and
// remove banners, and choose where each one leads. Nothing changes in the shop
// until "Guardar banners".
//
// Until a list is saved, the shop shows the pictures that ship with the site
// (DEFAULT_BANNERS). Saving copies any of those still in use to Storage, so
// from then on the shop no longer depends on files in the repository.

import { useCallback, useEffect, useRef, useState } from "react";
import { clubHref } from "@/lib/catalog";
import { DEFAULT_BANNERS } from "@/lib/marketing";
import { MAX_BANNERS, helpHref, type BannerSlide, type Club } from "@/lib/types";
import { uploadImage } from "@/lib/upload-image";
import { Button, Card, EmptyState, ErrorBox, Field, IconButton, Loading, PageHeader, cx, inputCls } from "./ui";

const OTHER = "other";

export default function BannersPanel() {
  const [banners, setBanners] = useState<BannerSlide[]>([]);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<"" | "upload" | "save">("");
  // Banners whose address is being typed, even if it matches a listed page.
  const [typing, setTyping] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  // Every picture seen in this session; those unused after a save are dropped.
  const seen = useRef(new Set<string>());

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [s, c] = await Promise.all([fetch("/api/admin/settings"), fetch("/api/admin/clubs")]);
      const data = await s.json();
      if (!s.ok) return setLoadError(data.error ?? "Não foi possível carregar.");
      const list: BannerSlide[] = data.banners ?? DEFAULT_BANNERS;
      list.forEach((b) => seen.current.add(b.image));
      setBanners(list);
      if (c.ok) setClubs((await c.json()).clubs ?? []);
    } catch {
      setLoadError("Falha de ligação.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function change(next: (list: BannerSlide[]) => BannerSlide[]) {
    setBanners(next);
    setDirty(true);
    setMessage(null);
  }
  const update = (id: string, patch: Partial<BannerSlide>) =>
    change((list) => list.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  function move(i: number, delta: -1 | 1) {
    change((list) => {
      const next = list.slice();
      [next[i], next[i + delta]] = [next[i + delta], next[i]];
      return next;
    });
  }

  // With an id, replaces that banner's picture; without, adds a new banner.
  async function choose(file: File, id?: string) {
    setBusy("upload");
    setMessage(null);
    try {
      const image = await uploadImage(file);
      seen.current.add(image);
      if (id) update(id, { image });
      else change((list) => [...list, { id: crypto.randomUUID(), image, alt: "", href: "/produtos", active: true }]);
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Falha no envio da imagem.", bad: true });
    } finally {
      setBusy("");
    }
  }

  async function save() {
    const missing = banners.findIndex((b) => !b.alt.trim());
    if (missing >= 0) {
      return setMessage({ text: "Escreva a descrição do banner " + (missing + 1) + ".", bad: true });
    }
    setBusy("save");
    setMessage(null);
    try {
      const moved: BannerSlide[] = [];
      for (const b of banners) {
        if (!b.image.startsWith("/")) {
          moved.push(b);
          continue;
        }
        const res = await fetch(b.image);
        if (!res.ok) throw new Error("Não foi possível ler a imagem " + b.image + ". Troque-a e tente de novo.");
        const blob = await res.blob();
        const image = await uploadImage(new File([blob], "banner", { type: blob.type }));
        seen.current.add(image);
        moved.push({ ...b, image });
      }
      setBanners(moved); // if the save fails, the next try does not upload again

      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ banners: moved }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível guardar.");
      const saved: BannerSlide[] = data.banners ?? [];
      setBanners(saved);
      setDirty(false);
      setMessage({ text: "Guardado. A página inicial já mostra as alterações." });

      // The server only ever deletes files nothing refers to.
      const unused = [...seen.current].filter((u) => !saved.some((b) => b.image === u));
      seen.current = new Set(saved.map((b) => b.image));
      if (unused.length > 0) {
        fetch("/api/admin/uploads", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls: unused }),
        }).catch(() => {});
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Falha de ligação.", bad: true });
    } finally {
      setBusy("");
    }
  }

  if (loading) return <Loading />;
  if (loadError) return <ErrorBox message={loadError} onRetry={load} />;

  const targets = [
    { value: "", label: "Sem link" },
    { value: "/produtos", label: "Todos os produtos" },
    { value: "/pre-venda", label: "Pré-venda" },
    ...clubs.filter((c) => c.active).map((c) => ({ value: clubHref(c), label: c.name })),
    { value: helpHref("envios"), label: "Envios e entregas" },
    { value: helpHref("pagamentos"), label: "Pagamentos" },
  ];

  return (
    <div className="flex flex-col gap-4 pb-24">
      <PageHeader
        title="Banners"
        description="As imagens que passam no topo da página inicial, por esta ordem. Use o formato 21:9 (por exemplo, 1600 × 686); o que sair desse formato é cortado, como vê aqui."
      />

      {banners.length === 0 && (
        <Card>
          <EmptyState icon="view_carousel" title="Sem banners">
            A página inicial começa logo pelo destaque.
          </EmptyState>
        </Card>
      )}

      {banners.map((b, i) => {
        const known = !typing.includes(b.id) && targets.some((t) => t.value === (b.href ?? ""));
        return (
          <Card key={b.id}>
            <div className="flex flex-col md:flex-row gap-4">
              <div className="md:w-80 flex-none flex flex-col gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={b.image}
                  alt=""
                  className={cx("w-full aspect-[21/9] object-cover rounded-xl bg-surface-container", !b.active && "opacity-40")}
                />
                <FileButton icon="image" label="Trocar imagem" disabled={busy !== ""} onFile={(f) => choose(f, b.id)} />
              </div>

              <div className="flex-1 min-w-0 flex flex-col gap-3">
                <div className="flex items-center gap-1">
                  <span className="font-bold text-[14px] mr-auto">Banner {i + 1}</span>
                  <IconButton icon="arrow_upward" label="Subir" disabled={i === 0} onClick={() => move(i, -1)} />
                  <IconButton icon="arrow_downward" label="Descer" disabled={i === banners.length - 1} onClick={() => move(i, 1)} />
                  <IconButton icon="delete" label="Remover" tone="danger" onClick={() => change((list) => list.filter((x) => x.id !== b.id))} />
                </div>
                <Field label="Descrição *" hint="O texto da imagem, para quem não a consegue ver.">
                  <input value={b.alt} maxLength={200} onChange={(e) => update(b.id, { alt: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Ao clicar, abre">
                  <select
                    value={known ? (b.href ?? "") : OTHER}
                    onChange={(e) => {
                      const other = e.target.value === OTHER;
                      setTyping((ids) => (other ? [...ids, b.id] : ids.filter((id) => id !== b.id)));
                      update(b.id, { href: other ? "/" : e.target.value });
                    }}
                    className={inputCls}
                  >
                    {targets.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                    <option value={OTHER}>Outro endereço…</option>
                  </select>
                </Field>
                {!known && (
                  <Field label="Endereço" hint="Uma página da loja (/produtos/…) ou um link https://">
                    <input value={b.href ?? ""} maxLength={300} onChange={(e) => update(b.id, { href: e.target.value || "/" })} className={inputCls} />
                  </Field>
                )}
                <label className="flex items-center gap-2 text-[14px]">
                  <input
                    type="checkbox"
                    checked={b.active}
                    onChange={(e) => update(b.id, { active: e.target.checked })}
                    className="w-5 h-5 accent-primary"
                  />
                  Mostrar na loja
                </label>
              </div>
            </div>
          </Card>
        );
      })}

      {banners.length < MAX_BANNERS && (
        <FileButton
          icon="add_photo_alternate"
          label={busy === "upload" ? "A enviar…" : "Adicionar banner"}
          disabled={busy !== ""}
          onFile={(f) => choose(f)}
        />
      )}

      <div className="fixed bottom-0 right-0 left-0 lg:left-64 z-40 bg-white/95 backdrop-blur border-t border-outline-variant/50">
        <div className="max-w-6xl mx-auto w-full px-4 lg:px-8 py-3 pb-[max(12px,env(safe-area-inset-bottom))] flex items-center justify-end gap-3">
          <span role="status" className={cx("text-[13px]", message?.bad ? "text-error" : "text-on-surface-variant")}>
            {message?.text ?? (dirty ? "Alterações por guardar." : "")}
          </span>
          <a href="/" target="_blank" rel="noreferrer" className="text-[14px] font-semibold text-primary hover:underline flex-none">
            Ver a loja
          </a>
          <Button variant="primary" onClick={save} disabled={busy !== ""} className="flex-none">
            {busy === "save" ? "A guardar…" : "Guardar banners"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function FileButton({
  icon,
  label,
  disabled,
  onFile,
}: {
  icon: string;
  label: string;
  disabled: boolean;
  onFile: (file: File) => void;
}) {
  return (
    <label
      className={cx(
        "self-start inline-flex items-center gap-1.5 rounded-xl px-3 py-2 min-h-[42px] text-[14px] font-semibold text-primary border border-outline-variant bg-white focus-within:ring-2 focus-within:ring-primary/40",
        disabled ? "opacity-50" : "cursor-pointer hover:bg-surface-container-low"
      )}
    >
      <span className="material-symbols-outlined text-[20px]" aria-hidden>
        {icon}
      </span>
      {label}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </label>
  );
}
