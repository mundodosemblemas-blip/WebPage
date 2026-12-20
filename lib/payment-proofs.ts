import "server-only";

// Proofs of transfer in the PRIVATE "payment-proofs" bucket (migration 008).
// A proof can show account numbers and names, so nothing here is public: the
// customer uploads through a one-time signed URL issued for their own order,
// and the admin views it through a link that expires in minutes.

import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "./supabase-admin";

export const PROOF_BUCKET = "payment-proofs";

export const PROOF_TYPES: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/pdf": "pdf",
};

function bucket() {
  return supabaseAdmin().storage.from(PROOF_BUCKET);
}

// Every proof for an order lives under its own folder, so a path sent back by
// the browser can be checked to belong to that order.
export function proofFolder(code: string): string {
  return "orders/" + code.trim().toUpperCase() + "/";
}

export async function createProofUpload(
  code: string,
  contentType: string
): Promise<{ signedUrl: string; path: string }> {
  const ext = PROOF_TYPES[contentType];
  if (!ext) throw new Error("Unsupported proof type: " + contentType);
  const path = proofFolder(code) + randomUUID() + "." + ext;
  const { data, error } = await bucket().createSignedUploadUrl(path);
  if (error) throw error;
  return { signedUrl: data.signedUrl, path };
}

// True when the upload actually reached Storage.
export async function proofExists(path: string): Promise<boolean> {
  const slash = path.lastIndexOf("/");
  const { data, error } = await bucket().list(path.slice(0, slash), {
    search: path.slice(slash + 1),
    limit: 1,
  });
  if (error) throw error;
  return (data ?? []).some((f) => f.name === path.slice(slash + 1));
}

export async function signedProofUrl(path: string, seconds = 300): Promise<string> {
  const { data, error } = await bucket().createSignedUrl(path, seconds);
  if (error) throw error;
  return data.signedUrl;
}

// Every proof ever sent for an order, e.g. when the order is deleted: a proof
// can show bank details, so it should not outlive the order. Best effort.
export async function removeOrderProofs(code: string): Promise<void> {
  const folder = proofFolder(code).replace(/\/$/, "");
  const { data, error } = await bucket().list(folder, { limit: 100 });
  if (error) {
    console.error("[payment-proofs] could not list", folder, error);
    return;
  }
  const paths = (data ?? []).map((f) => folder + "/" + f.name);
  if (paths.length > 0) {
    const { error: removeError } = await bucket().remove(paths);
    if (removeError) console.error("[payment-proofs] could not remove", folder, removeError);
  }
}

// Best effort: a leftover file costs storage, never correctness.
export async function removeProof(path: string): Promise<void> {
  const { error } = await bucket().remove([path]);
  if (error) console.error("[payment-proofs] could not remove", path, error);
}
