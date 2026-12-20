-- Migration 005 — product photos in Supabase Storage, plus a per-product gallery.
--
-- Safe to run on the live database: additive only, and the existing
-- products.image column keeps working exactly as before. Idempotent.
--
-- Model:
--   products.image          -> the MAIN photo (unchanged: cards, cart, emails,
--                              social previews all keep reading it)
--   product_images          -> the EXTRA photos shown in the product page
--                              gallery, in sort_order
--   storage "product-images" -> where uploaded files live (public read)

-- ---------------------------------------------------------------------------
-- Gallery
-- ---------------------------------------------------------------------------
create table if not exists public.product_images (
  id          uuid primary key default gen_random_uuid(),
  -- Deleting a product removes its gallery rows. The files themselves are
  -- removed from Storage by the app (lib/storage-images.ts), since a foreign
  -- key cannot reach into Storage.
  product_id  text not null references public.products (id) on delete cascade,
  url         text not null,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists product_images_product_idx
  on public.product_images (product_id, sort_order);

alter table public.product_images enable row level security;
-- Deliberately no policies: read and written only by the server under the
-- service-role key, like every other table.

-- ---------------------------------------------------------------------------
-- Storage bucket
-- ---------------------------------------------------------------------------
-- Public so product photos load straight from Supabase's CDN with no auth.
-- Nobody can write to it from the browser: uploads need a short-lived signed
-- URL that only the admin API route issues, and deletes run server-side.
--
-- The limits are enforced by Supabase itself, not just by the admin UI:
--   5 MB per file (photos are resized to ~1600px WebP in the browser first,
--   so real uploads are usually well under 300 KB), images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
