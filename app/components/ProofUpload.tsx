"use client";

// "Enviar comprovativo": the customer attaches a photo or PDF of the transfer.
// Photos are shrunk in the browser first (lib/image-compress.ts) — a phone
// photo of a receipt does not need to be 4 MB — then go straight to private
// storage with a one-time link; the server only records it.

import { useRef, useState } from "react";
import { compressImage } from "@/lib/image-compress";
import { formatDateTime, type Order } from "@/lib/types";

const MAX_BYTES = 5 * 1024 * 1024;

export default function ProofUpload({
  order,
  token,
  onUploaded,
}: {
  order: Order;
  token: string;
  onUploaded: (order: Order) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(file: File) {
    setBusy(true);
    setError("");
    try {
      const body: Blob = file.type === "application/pdf" ? file : await compressImage(file);
      if (body.size > MAX_BYTES) throw new Error("Ficheiro demasiado grande (máx. 5 MB).");

      const call = (payload: Record<string, unknown>) =>
        fetch("/api/orders/" + encodeURIComponent(order.code) + "/proof", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, ...payload }),
        }).then(async (r) => ({ ok: r.ok, data: await r.json() }));

      const slot = await call({ step: "start", contentType: body.type });
      if (!slot.ok) throw new Error(slot.data.error ?? "Não foi possível preparar o envio.");

      const put = await fetch(slot.data.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": body.type },
        body,
      });
      if (!put.ok) throw new Error("O envio do ficheiro falhou. Tente novamente.");

      const done = await call({ step: "done", path: slot.data.path });
      if (!done.ok) throw new Error(done.data.error ?? "Não foi possível registar o comprovativo.");
      onUploaded(done.data.order as Order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de ligação. Tente novamente.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section className="bg-surface-container-lowest rounded-xl card-shadow p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined text-primary">receipt</span>
        <div className="flex-1 min-w-0">
          <h2 className="font-label-md text-label-md text-on-surface">Comprovativo de transferência</h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            {order.proofUploadedAt
              ? "Recebemos o seu comprovativo em " +
                formatDateTime(order.proofUploadedAt) +
                ". Vamos confirmar o pagamento em breve."
              : "Depois de transferir, envie aqui uma foto ou o PDF do comprovativo. Assim confirmamos mais depressa."}
          </p>
        </div>
      </div>

      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) send(file);
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className={
          "self-start flex items-center gap-2 px-4 py-2.5 rounded-xl font-label-md text-label-md disabled:opacity-50 active:scale-95 transition-transform " +
          (order.proofUploadedAt
            ? "bg-surface-container-high text-on-surface"
            : "bg-primary text-on-primary")
        }
      >
        <span className="material-symbols-outlined text-[20px]">{busy ? "hourglass_top" : "upload"}</span>
        {busy ? "A enviar…" : order.proofUploadedAt ? "Substituir comprovativo" : "Enviar comprovativo"}
      </button>
      {error && <p className="text-error font-label-sm text-label-sm">{error}</p>}
    </section>
  );
}
