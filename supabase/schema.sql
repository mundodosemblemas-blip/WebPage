-- Mundo dos Emblemas — full database schema.
-- Run this once on a NEW Supabase project (Dashboard -> SQL Editor -> New query).
-- For an existing database created from an earlier version, run the files in
-- supabase/migrations/ instead — this file is the end state, not an upgrade.
-- It matches migrations 001–005 applied in order; keep the two in step.
--
-- Access model: the browser (anon role) can read nothing but the active club
-- list. Every write, and every read of products and orders, goes through a
-- Next.js route handler or server component using SUPABASE_SERVICE_ROLE_KEY,
-- which bypasses RLS and never leaves the server.

create extension if not exists "pgcrypto"; -- for gen_random_uuid()

-- ===========================================================================
-- ORDERS
-- ===========================================================================
create table if not exists public.orders (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,            -- human-friendly, e.g. MDE-7F3A
  name         text,                            -- optional person label
  club         text,                            -- optional club label
  email        text not null,                   -- as entered (for display)
  phone        text not null,                   -- as entered (for display)
  email_key    text not null,                   -- normalized lookup key (lowercased)
  phone_key    text not null,                   -- normalized lookup key (7-digit national)
  items        jsonb not null default '[]',     -- [{ pinId, name, price, qty }, ...]
  -- Lifecycle. 'pending' is the only status the customer can still edit in.
  status       text not null default 'pending'
                 check (status in ('pending', 'confirmed', 'cancelled')),
  confirmed_at timestamptz,                     -- set when the admin confirms
  -- Secret included in the confirmation email link, so an order can be opened
  -- directly without typing the email/phone again.
  edit_token   uuid not null default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Lookup by the contact details typed on the "find my order" screen.
create index if not exists orders_identity_idx on public.orders (email_key, phone_key);
-- Admin list: newest first, filtered by status.
create index if not exists orders_status_idx   on public.orders (status, created_at desc);

alter table public.orders enable row level security;
-- Deliberately no policies: the anon role can see nothing. Order reads and
-- writes happen server-side under the service-role key, which bypasses RLS.

-- ===========================================================================
-- CLUBS — the club types (Desbravadores, Aventureiros, Embaixadores).
-- Products point at one; customers browse the catalog by club.
-- ===========================================================================
create table if not exists public.clubs (
  id          text primary key default gen_random_uuid()::text,
  name        text not null,
  slug        text,                          -- URL segment for filtering
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists clubs_slug_key
  on public.clubs (slug) where slug is not null;
create index if not exists clubs_active_idx on public.clubs (active, sort_order);

alter table public.clubs enable row level security;

drop policy if exists "anon can read active clubs" on public.clubs;
create policy "anon can read active clubs"
  on public.clubs for select to anon
  using (active = true);

insert into public.clubs (name, slug, sort_order) values
  ('Desbravadores', 'desbravadores', 1),
  ('Aventureiros',  'aventureiros',  2),
  ('Embaixadores',  'embaixadores',  3)
on conflict do nothing;

-- ===========================================================================
-- PRODUCTS — the catalog shown in the storefront.
-- Managed from /admin so items can be added, edited or hidden without a deploy.
-- ===========================================================================
create table if not exists public.products (
  id           text primary key default gen_random_uuid()::text,
  name         text not null,
  slug         text,                          -- URL segment for /produtos/<slug>
  description  text,                          -- shown on the product detail page
  type         text not null default 'pin'
                 check (type in ('pin', 'emblema', 'cinto', 'insignia', 'outro')),
  price        integer not null default 0,    -- whole CVE (Cape Verdean escudo)
  image        text,                          -- MAIN photo: Storage URL, /public path or full URL
  club_id      text references public.clubs (id) on delete set null,
  size         text,                          -- e.g. "25 mm" (public)
  finish       text,                          -- e.g. "Soft enamel, gold" (public)
  -- ADMIN ONLY. Never selected by the public queries in lib/db/products.ts.
  cost_usd_50  numeric(10, 2),                -- supplier unit cost at 50 pcs, USD
  cost_usd_100 numeric(10, 2),                -- supplier unit cost at 100 pcs, USD
  pkg_weight_g integer,                       -- packed weight, grams
  active       boolean not null default true, -- hide from the storefront without deleting
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint products_costs_non_negative check (
    (cost_usd_50  is null or cost_usd_50  >= 0) and
    (cost_usd_100 is null or cost_usd_100 >= 0) and
    (pkg_weight_g is null or pkg_weight_g >= 0)
  )
);

create index if not exists products_active_idx on public.products (active, sort_order);
create index if not exists products_club_idx   on public.products (club_id);
create unique index if not exists products_slug_key
  on public.products (slug) where slug is not null;

-- Seed the original pins (text ids match items stored on existing orders).
insert into public.products (id, name, slug, type, price, image, sort_order) values
  ('p01', 'Passarinhos',     'passarinhos',     'pin', 230, '/passarinhos.jpg',           1),
  ('p02', 'Ovelhinha',       'ovelhinha',       'pin', 230, '/ovelhinha.jpg',             2),
  ('p03', 'Edificadores',    'edificadores',    'pin', 230, '/edificadores.png',          3),
  ('p04', 'Luminares',       'luminares',       'pin', 230, '/luminares.png',             4),
  ('p05', 'Mãos ajudadoras', 'maos-ajudadoras', 'pin', 230, '/maos-ajudadoras.png',       5),
  ('p06', 'Abelhinhas',      'abelhinhas',      'pin', 230, '/abelhinhas-laboriosas.png', 6)
on conflict (id) do nothing;

alter table public.products enable row level security;
-- Deliberately no anon policy: the row includes supplier costs, and the app
-- reads the catalog server-side only. If the browser ever needs to query it
-- directly, expose the public columns through a view rather than the table.

-- ===========================================================================
-- PRODUCT IMAGES — extra gallery photos, in display order (main photo excluded).
-- ===========================================================================
create table if not exists public.product_images (
  id          uuid primary key default gen_random_uuid(),
  -- Deleting a product removes its gallery rows. The files themselves are
  -- removed from Storage by the app (lib/storage-images.ts).
  product_id  text not null references public.products (id) on delete cascade,
  url         text not null,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists product_images_product_idx
  on public.product_images (product_id, sort_order);

alter table public.product_images enable row level security;
-- Deliberately no policies: server-only, like every other table.

-- ===========================================================================
-- STORAGE — uploaded product photos (public read, server-issued uploads only).
-- 5 MB per file; photos are resized to ~1600px WebP in the browser first.
-- ===========================================================================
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
