-- Mundo dos Emblemas — full database schema.
-- Run this once on a NEW Supabase project (Dashboard -> SQL Editor -> New query).
-- For an existing database created from an earlier version, run the files in
-- supabase/migrations/ instead — this file is the end state, not an upgrade.
-- It matches migrations 001–006 applied in order; keep the two in step.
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
-- The top of the storefront menu; products link to them via product_clubs.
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
-- CATEGORIES — the catalog tree. URLs walk it by slug, so a slug only has to
-- be unique among its siblings: /desbravadores/especialidades/estudo-da-natureza
-- ===========================================================================
create table if not exists public.categories (
  id          text primary key default gen_random_uuid()::text,
  -- A category with children cannot be deleted; move or delete them first.
  parent_id   text references public.categories (id) on delete restrict,
  name        text not null,
  slug        text not null,
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint categories_not_own_parent check (parent_id is distinct from id)
);

create unique index if not exists categories_sibling_slug_key
  on public.categories (coalesce(parent_id, ''), slug);
create index if not exists categories_parent_idx on public.categories (parent_id, sort_order);

alter table public.categories enable row level security;
-- Deliberately no policies: read and written only by the server.

-- Starting tree, modelled on the way clubs actually shop. Empty categories are
-- never shown in the storefront menu, so seeding them costs nothing: they
-- appear by themselves once a product is put in them. Readable ids make the
-- type backfill below simple; categories created in admin get uuids.
insert into public.categories (id, parent_id, name, slug, sort_order) values
  ('classes',                 null,                'Classes',                               'classes',                 1),

  ('tiras-e-insignias',       null,                'Tiras e Insígnias',                     'tiras-e-insignias',       2),
  ('tiras-nome',              'tiras-e-insignias', 'Tiras de nome',                         'tiras-de-nome',           1),
  ('tiras-clube',             'tiras-e-insignias', 'Tiras de clube',                        'tiras-de-clube',          2),
  ('tiras-cargo',             'tiras-e-insignias', 'Tiras de cargo',                        'tiras-de-cargo',          3),
  ('tiras-emblemas',          'tiras-e-insignias', 'Emblemas',                              'emblemas',                4),
  ('tiras-insignias',         'tiras-e-insignias', 'Insígnias',                             'insignias',               5),

  ('especialidades',          null,                'Especialidades',                        'especialidades',          3),
  ('esp-artes-manuais',       'especialidades',    'Artes manuais',                         'artes-manuais',           1),
  ('esp-recreativas',         'especialidades',    'Atividades recreativas',                'atividades-recreativas',  2),
  ('esp-natureza',            'especialidades',    'Estudo da natureza',                    'estudo-da-natureza',      3),
  ('esp-ciencia-saude',       'especialidades',    'Ciência e saúde',                       'ciencia-e-saude',         4),
  ('esp-missionarias',        'especialidades',    'Atividades missionárias e comunitárias', 'missionarias-e-comunitarias', 5),
  ('esp-domesticas',          'especialidades',    'Habilidades domésticas',                'habilidades-domesticas',  6),
  ('esp-espirituais',         'especialidades',    'Atividades espirituais',                'atividades-espirituais',  7),
  ('esp-profissionais',       'especialidades',    'Atividades profissionais',              'atividades-profissionais', 8),
  ('esp-agricolas',           'especialidades',    'Atividades agrícolas',                  'atividades-agricolas',    9),
  ('esp-adra',                'especialidades',    'ADRA',                                  'adra',                   10),
  ('esp-mestrados',           'especialidades',    'Mestrados',                             'mestrados',              11),

  ('clube',                   null,                'Clube',                                 'clube',                   4),
  ('clube-bandeiras',         'clube',             'Bandeiras',                             'bandeiras',               1),
  ('clube-bandeirins',        'clube',             'Bandeirins',                            'bandeirins',              2),
  ('clube-lencos',            'clube',             'Lenços e prendedores',                  'lencos-e-prendedores',    3),
  ('clube-torcal',            'clube',             'Torçal e apito',                        'torcal-e-apito',          4),

  ('variedades',              null,                'Variedades',                            'variedades',              5),
  ('var-pins',                'variedades',        'Pins',                                  'pins',                    1),
  ('var-arganeis',            'variedades',        'Arganéis e prendedores',                'arganeis-e-prendedores',  2),
  ('var-bones-bolsas',        'variedades',        'Bonés e bolsas',                        'bones-e-bolsas',          3),
  ('var-acessorios',          'variedades',        'Acessórios',                            'acessorios',              4),
  ('var-outros',              'variedades',        'Outros',                                'outros',                  5),

  ('uniforme',                null,                'Uniforme',                              'uniforme',                6),
  ('uni-cintos',              'uniforme',          'Cintos e fivelas',                      'cintos-e-fivelas',        1),
  ('uni-roupa',               'uniforme',          'Camisas, calças e saias',               'camisas-calcas-e-saias',  2),
  ('uni-coletes',             'uniforme',          'Coletes',                               'coletes',                 3),
  ('uni-bones-gala',          'uniforme',          'Bonés de gala',                         'bones-de-gala',           4),

  ('colecionaveis',           null,                'Colecionáveis',                         'colecionaveis',           7)
on conflict (id) do nothing;

-- ===========================================================================
-- PRODUCTS — the catalog shown in the storefront.
-- Managed from /admin so items can be added, edited or hidden without a deploy.
-- ===========================================================================
create table if not exists public.products (
  id           text primary key default gen_random_uuid()::text,
  name         text not null,
  slug         text,                          -- URL segment for /produtos/<slug>
  description  text,                          -- shown on the product detail page
  category_id  text references public.categories (id) on delete set null,
  price        integer not null default 0,    -- whole CVE (Cape Verdean escudo)
  compare_at_price integer check (compare_at_price is null or compare_at_price >= 0), -- "was" price
  badge        text,                          -- card label, e.g. "Mais vendido"
  image        text,                          -- MAIN photo: Storage URL, /public path or full URL
  -- LEGACY, superseded by category_id and product_clubs (migration 006). Kept
  -- until a later migration drops them; the app no longer reads either.
  type         text not null default 'pin'
                 check (type in ('pin', 'emblema', 'cinto', 'insignia', 'outro')),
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
  -- Lowercased, unaccented name + description for search.
  search_text  text generated always as (
    translate(
      lower(name || ' ' || coalesce(description, '')),
      'áàâãäéèêëíìîïóòôõöúùûüç',
      'aaaaaeeeeiiiiooooouuuuc'
    )
  ) stored,
  constraint products_costs_non_negative check (
    (cost_usd_50  is null or cost_usd_50  >= 0) and
    (cost_usd_100 is null or cost_usd_100 >= 0) and
    (pkg_weight_g is null or pkg_weight_g >= 0)
  )
);

create index if not exists products_active_idx on public.products (active, sort_order);
create index if not exists products_club_idx   on public.products (club_id);
create index if not exists products_category_idx on public.products (category_id);
create unique index if not exists products_slug_key
  on public.products (slug) where slug is not null;

-- Seed the original pins (text ids match items stored on existing orders).
insert into public.products (id, name, slug, category_id, price, image, sort_order) values
  ('p01', 'Passarinhos',     'passarinhos',     'classes', 230, '/passarinhos.jpg',           1),
  ('p02', 'Ovelhinha',       'ovelhinha',       'classes', 230, '/ovelhinha.jpg',             2),
  ('p03', 'Edificadores',    'edificadores',    'classes', 230, '/edificadores.png',          3),
  ('p04', 'Luminares',       'luminares',       'classes', 230, '/luminares.png',             4),
  ('p05', 'Mãos ajudadoras', 'maos-ajudadoras', 'classes', 230, '/maos-ajudadoras.png',       5),
  ('p06', 'Abelhinhas',      'abelhinhas',      'classes', 230, '/abelhinhas-laboriosas.png', 6)
on conflict (id) do nothing;

alter table public.products enable row level security;
-- Deliberately no anon policy: the row includes supplier costs, and the app
-- reads the catalog server-side only. If the browser ever needs to query it
-- directly, expose the public columns through a view rather than the table.

-- ===========================================================================
-- PRODUCT ↔ CLUB — which clubs a product is for (a product can be for several).
-- ===========================================================================
create table if not exists public.product_clubs (
  product_id  text not null references public.products (id) on delete cascade,
  club_id     text not null references public.clubs (id)    on delete cascade,
  primary key (product_id, club_id)
);

create index if not exists product_clubs_club_idx on public.product_clubs (club_id);

alter table public.product_clubs enable row level security;
-- Deliberately no policies: server-only.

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
