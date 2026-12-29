import "server-only";

// Product photos in Supabase Storage.
//
// Uploads never pass through our server: the admin API asks for a short-lived
// signed upload URL and the browser sends the file straight to Supabase. That
// keeps uploads clear of Vercel's 4.5 MB request limit and off our function
// time. Signed URLs are single-use and cannot overwrite an existing file.
//
// The database stores full public URLs (products.image, product_images.url).
// Anything that is not one of our Storage URLs — a legacy "/public" path or an
// external link — is left strictly alone by the delete logic below.

import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "./supabase-admin";

export const IMAGE_BUCKET = "product-images";

export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

function bucket() {
  return supabaseAdmin().storage.from(IMAGE_BUCKET);
}

// ".../storage/v1/object/public/product-images/" — derived from the client
// rather than hand-built, so it always matches the URLs Supabase hands out.
function publicPrefix(): string {
  const probe = bucket().getPublicUrl("x").data.publicUrl;
  return probe.slice(0, -1);
}

export function publicUrlFor(path: string): string {
  return bucket().getPublicUrl(path).data.publicUrl;
}

// The Storage object path behind one of our public URLs, or null if the URL
// is not ours. Query strings (cache busters) are ignored.
export function storagePathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const prefix = publicPrefix();
  if (!url.startsWith(prefix)) return null;
  const path = decodeURIComponent(url.slice(prefix.length).split("?")[0]);
  return path || null;
}

// Issue a one-time upload slot for a new photo. The path is random so two
// uploads can never collide or overwrite each other.
export async function createImageUpload(contentType: string): Promise<{
  signedUrl: string;
  publicUrl: string;
}> {
  const ext = ALLOWED_IMAGE_TYPES[contentType];
  if (!ext) throw new Error("Unsupported image type: " + contentType);

  const path = "products/" + randomUUID() + "." + ext;
  const { data, error } = await bucket().createSignedUploadUrl(path);
  if (error) throw error;

  return { signedUrl: data.signedUrl, publicUrl: publicUrlFor(path) };
}

// THE ONLY WAY FILES GET DELETED. Given candidate URLs, removes from Storage
// just those that are (a) ours and (b) no longer referenced by any product's
// main photo or gallery, nor by the home page (its background photo and banners). Safe to call with anything: shared, legacy or
// still-used photos are skipped. Returns how many files were removed.
//
// Called after a product save (to drop photos that were replaced or removed),
// after a product delete, and when the admin abandons an edit (to drop photos
// uploaded but never saved).
export async function removeUnreferencedImages(urls: string[]): Promise<number> {
  const ours = Array.from(new Set(urls)).filter((u) => storagePathFromUrl(u));
  if (ours.length === 0) return 0;

  const db = supabaseAdmin();
  const [mains, gallery, home] = await Promise.all([
    db.from("products").select("image").in("image", ours),
    db.from("product_images").select("url").in("url", ours),
    // The home page photo (Montra) and the banners live in the same bucket.
    db.from("store_settings").select("key, value").in("key", ["home", "banners"]),
  ]);
  if (mains.error) throw mains.error;
  if (gallery.error) throw gallery.error;
  if (home.error) throw home.error;

  const settings = new Map((home.data as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
  const heroImage = (settings.get("home") as { heroImage?: string } | undefined)?.heroImage;
  const banners = (settings.get("banners") as { image: string }[] | undefined) ?? [];
  const stillUsed = new Set<string>([
    ...(mains.data as { image: string }[]).map((r) => r.image),
    ...(gallery.data as { url: string }[]).map((r) => r.url),
    ...(heroImage ? [heroImage] : []),
    ...banners.map((b) => b.image),
  ]);

  const paths = ours
    .filter((u) => !stillUsed.has(u))
    .map((u) => storagePathFromUrl(u) as string);
  if (paths.length === 0) return 0;

  const { data, error } = await bucket().remove(paths);
  if (error) throw error;
  return data?.length ?? 0;
}
