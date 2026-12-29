// Browser-side: resize a photo and send it straight to Storage through a
// one-time URL from the admin API. Returns its public address.

import { compressImage } from "./image-compress";

export async function uploadImage(file: File): Promise<string> {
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
