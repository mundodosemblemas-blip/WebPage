// One-off: move product photos that live in /public into Supabase Storage.
//
//   node scripts/migrate-public-images.mjs           # dry run: shows the plan
//   node scripts/migrate-public-images.mjs --apply   # does it
//
// For each product whose main photo is a "/public" path, the file is uploaded
// to the product-images bucket and products.image is repointed at the new URL.
// Safe to re-run: products already on Storage (or on an external URL) are
// skipped. The files in /public are NOT deleted — remove them yourself once the
// live site is confirmed to be showing the Storage copies.
//
// Needs migration 005 (the bucket) and SUPABASE_SERVICE_ROLE_KEY in .env.

import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const APPLY = process.argv.includes("--apply");
const BUCKET = "product-images";
const TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

const env = Object.fromEntries(
  fs
    .readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()])
);
if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
  process.exit(1);
}

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const bucket = db.storage.from(BUCKET);

const { data: products, error } = await db.from("products").select("id, name, image").order("sort_order");
if (error) {
  console.error("Could not read products:", error.message);
  process.exit(1);
}

console.log(APPLY ? "APPLYING\n" : "DRY RUN (add --apply to make changes)\n");
let moved = 0;
let skipped = 0;

for (const p of products) {
  const label = p.name.padEnd(24);
  const image = p.image ?? "";

  if (!image.startsWith("/") || image.startsWith("//")) {
    console.log("  skip  " + label + (image ? "already not a /public path" : "no photo"));
    skipped++;
    continue;
  }

  const file = path.join("public", image.replace(/^\/+/, ""));
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!fs.existsSync(file) || !type) {
    console.log("  skip  " + label + (type ? "file not found: " + file : "unsupported type: " + file));
    skipped++;
    continue;
  }

  const objectPath = "products/" + randomUUID() + path.extname(file).toLowerCase().replace(".jpeg", ".jpg");
  const publicUrl = bucket.getPublicUrl(objectPath).data.publicUrl;
  const kb = Math.round(fs.statSync(file).size / 1024);

  if (!APPLY) {
    console.log("  move  " + label + image + " (" + kb + " KB) -> Storage");
    moved++;
    continue;
  }

  const up = await bucket.upload(objectPath, fs.readFileSync(file), {
    contentType: type,
    cacheControl: "31536000",
    upsert: false,
  });
  if (up.error) {
    console.log("  FAIL  " + label + "upload: " + up.error.message);
    continue;
  }

  // Only repoint the product if it still has the path we read, so a photo
  // changed in admin while this runs is never overwritten.
  const upd = await db
    .from("products")
    .update({ image: publicUrl, updated_at: new Date().toISOString() })
    .eq("id", p.id)
    .eq("image", image)
    .select("id");

  if (upd.error || !upd.data || upd.data.length === 0) {
    await bucket.remove([objectPath]); // don't leave an orphaned copy behind
    console.log("  FAIL  " + label + "database update " + (upd.error ? upd.error.message : "(photo changed meanwhile)"));
    continue;
  }

  console.log("  moved " + label + image + " -> " + publicUrl);
  moved++;
}

console.log("\n" + (APPLY ? "Moved " : "Would move ") + moved + ", skipped " + skipped + ".");
