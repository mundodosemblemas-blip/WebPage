"use client";

// Photo editor for one product: a main photo plus an ordered gallery.
//
// Uploading: each file is resized in the browser (lib/image-compress.ts), the
// admin API hands out a one-time signed URL, and the file goes straight to
// Supabase Storage. Nothing is written to the product until the form is saved.
//
// Every uploaded URL is reported through onUploaded so the parent can discard
// photos that were uploaded but never saved (see ProductsPanel).

import { useEffect, useRef, useState } from "react";
import { compressImage } from "@/lib/image-compress";
import { FALLBACK_IMAGE, MAX_GALLERY_IMAGES } from "@/lib/types";

export interface Photos {
  main: string; // "" when there is no main photo
  gallery: string[];
}

type Pending = { id: string; preview: string; target: "main" | "gallery" };

async function uploadPhoto(file: File): Promise<string> {
  const blob = await compressImage(file);

  const slot = await fetch("/api/admin/uploads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: blob.type }),
  });
  const data = await slot.json();
  if (!slot.ok) throw new Error(data.error ?? "Não foi possível preparar o envio.");

  // Same request shape as Supabase's own uploadToSignedUrl.
  const form = new FormData();
  form.append("cacheControl", "31536000");
  form.append("", blob);
  const put = await fetch(data.signedUrl, {
    method: "PUT",
    body: form,
    headers: { "x-upsert": "false" },
  });
  if (!put.ok) throw new Error("Falha ao enviar a imagem. Tente novamente.");

  return data.publicUrl as string;
}

export default function ImageManager({
  value,
  onChange,
  onUploaded,
  onBusyChange,
}: {
  value: Photos;
  onChange: (next: Photos) => void;
  onUploaded: (url: string) => void;
  /** True while any upload is in flight, so the parent can hold off saving. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const mainInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

  const busy = pending.length > 0;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  // Uploads finish after the admin may have reordered or removed photos, so
  // results are merged into the latest value rather than the one at start.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  const { main, gallery } = value;
  const galleryPending = pending.filter((p) => p.target === "gallery").length;
  const slotsLeft = MAX_GALLERY_IMAGES - gallery.length - galleryPending;

  async function handleFiles(files: FileList | null, target: "main" | "gallery") {
    if (!files || files.length === 0) return;
    setError("");

    let chosen = Array.from(files);
    if (target === "main") chosen = chosen.slice(0, 1);
    if (target === "gallery" && chosen.length > slotsLeft) {
      setError(
        "Máximo de " + MAX_GALLERY_IMAGES + " fotos na galeria. " +
          (slotsLeft > 0 ? "Só as primeiras " + slotsLeft + " serão enviadas." : "")
      );
      chosen = chosen.slice(0, Math.max(0, slotsLeft));
    }
    if (chosen.length === 0) return;

    const jobs = chosen.map((file) => ({
      id: Math.random().toString(36).slice(2),
      preview: URL.createObjectURL(file),
      target,
      file,
    }));
    setPending((p) => [...p, ...jobs.map(({ id, preview }) => ({ id, preview, target }))]);

    const results = await Promise.allSettled(
      jobs.map(async (job) => {
        try {
          const url = await uploadPhoto(job.file);
          onUploaded(url);
          return url;
        } finally {
          URL.revokeObjectURL(job.preview);
          setPending((p) => p.filter((x) => x.id !== job.id));
        }
      })
    );

    const uploaded = results
      .filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled")
      .map((r) => r.value);
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) {
      setError(failed.reason instanceof Error ? failed.reason.message : "Falha ao enviar.");
    }
    if (uploaded.length === 0) return;

    const now = latest.current;
    onChange(
      target === "main"
        ? { main: uploaded[0], gallery: now.gallery }
        : { main: now.main, gallery: [...now.gallery, ...uploaded] }
    );
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= gallery.length || from === to) return;
    const next = gallery.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange({ main, gallery: next });
  }

  function removeFromGallery(i: number) {
    onChange({ main, gallery: gallery.filter((_, j) => j !== i) });
  }

  // Promote a gallery photo to main; the old main takes its place.
  function makeMain(i: number) {
    const next = gallery.slice();
    const [promoted] = next.splice(i, 1);
    if (main) next.splice(i, 0, main);
    onChange({ main: promoted, gallery: next });
  }

  const mainPending = pending.find((p) => p.target === "main");

  return (
    <div className="flex flex-col gap-4">
      {/* Main photo */}
      <div className="flex flex-col gap-2">
        <span className="font-label-md text-label-md text-on-surface">Foto principal</span>
        <div className="flex items-center gap-3">
          <div className="relative w-28 h-28 rounded-lg overflow-hidden bg-surface-container-low border border-outline-variant/40 flex-none">
            {mainPending ? (
              <PendingTile preview={mainPending.preview} />
            ) : main ? (
              <img
                src={main}
                alt="Foto principal"
                className="w-full h-full object-cover"
                onError={(e) => {
                  if (e.currentTarget.src !== FALLBACK_IMAGE) e.currentTarget.src = FALLBACK_IMAGE;
                }}
              />
            ) : (
              <div className="w-full h-full grid place-items-center text-outline">
                <span className="material-symbols-outlined text-[32px]">image</span>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => mainInput.current?.click()}
              disabled={Boolean(mainPending)}
              className="flex items-center gap-1 bg-primary text-on-primary font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">upload</span>
              {main ? "Trocar foto" : "Carregar foto"}
            </button>
            {main && !mainPending && (
              <button
                type="button"
                onClick={() => onChange({ main: "", gallery })}
                className="flex items-center gap-1 text-error font-label-sm text-label-sm px-3 py-1.5 rounded-xl hover:bg-error-container/40"
              >
                <span className="material-symbols-outlined text-[16px]">delete</span>
                Remover
              </button>
            )}
          </div>
          <input
            ref={mainInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files, "main");
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Gallery */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-label-md text-label-md text-on-surface">
            Galeria{" "}
            <span className="text-on-surface-variant font-label-sm text-label-sm">
              ({gallery.length}/{MAX_GALLERY_IMAGES})
            </span>
          </span>
          <button
            type="button"
            onClick={() => galleryInput.current?.click()}
            disabled={slotsLeft <= 0}
            className="flex items-center gap-1 bg-surface-container-high text-on-surface font-label-md text-label-md px-3 py-2 rounded-xl disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">add_photo_alternate</span>
            Adicionar fotos
          </button>
          <input
            ref={galleryInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files, "gallery");
              e.target.value = "";
            }}
          />
        </div>

        {gallery.length === 0 && galleryPending === 0 ? (
          <p className="font-label-sm text-label-sm text-on-surface-variant">
            Sem fotos extra. Aparecem na página do produto, por baixo da foto principal.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {gallery.map((url, i) => (
                <div
                  key={url}
                  draggable
                  onDragStart={() => setDragIndex(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null) move(dragIndex, i);
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  className={
                    "relative aspect-square rounded-lg overflow-hidden bg-surface-container-low border cursor-grab active:cursor-grabbing " +
                    (dragIndex === i ? "border-primary opacity-50" : "border-outline-variant/40")
                  }
                >
                  <img
                    src={url}
                    alt={"Foto " + (i + 1)}
                    className="w-full h-full object-cover pointer-events-none"
                    onError={(e) => {
                      if (e.currentTarget.src !== FALLBACK_IMAGE) e.currentTarget.src = FALLBACK_IMAGE;
                    }}
                  />
                  <span className="absolute top-1 left-1 min-w-[20px] h-5 px-1 rounded-full bg-black/60 text-white font-label-sm text-[11px] grid place-items-center">
                    {i + 1}
                  </span>
                  {/* Buttons, not just drag, so reordering works on phones. */}
                  <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/55 text-white">
                    <TileButton label="Mover para a esquerda" icon="chevron_left" disabled={i === 0} onClick={() => move(i, i - 1)} />
                    <TileButton label="Usar como foto principal" icon="star" onClick={() => makeMain(i)} />
                    <TileButton label="Remover foto" icon="delete" onClick={() => removeFromGallery(i)} />
                    <TileButton label="Mover para a direita" icon="chevron_right" disabled={i === gallery.length - 1} onClick={() => move(i, i + 1)} />
                  </div>
                </div>
              ))}
              {pending
                .filter((p) => p.target === "gallery")
                .map((p) => (
                  <div key={p.id} className="relative aspect-square rounded-lg overflow-hidden bg-surface-container-low">
                    <PendingTile preview={p.preview} />
                  </div>
                ))}
            </div>
            {gallery.length > 1 && (
              <p className="font-label-sm text-label-sm text-on-surface-variant">
                Arraste para reordenar, ou use as setas. A estrela torna a foto principal.
              </p>
            )}
          </>
        )}
      </div>

      {error && <p className="text-error font-label-sm text-label-sm">{error}</p>}
    </div>
  );
}

function PendingTile({ preview }: { preview: string }) {
  return (
    <>
      <img src={preview} alt="" className="w-full h-full object-cover opacity-40" />
      <div className="absolute inset-0 grid place-items-center">
        <span className="material-symbols-outlined text-primary animate-spin">progress_activity</span>
      </div>
    </>
  );
}

function TileButton({
  label,
  icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex-1 h-7 grid place-items-center hover:bg-white/20 disabled:opacity-30"
    >
      <span className="material-symbols-outlined text-[16px]">{icon}</span>
    </button>
  );
}
