-- Mundo dos Emblemas — full database schema.
-- Run this once on a NEW Supabase project (Dashboard -> SQL Editor -> New query).
-- For an existing database created from an earlier version, run the files in
-- supabase/migrations/ instead — this file is the end state, not an upgrade.
-- It matches migrations 001–008 applied in order; keep the two in step.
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

-- ===========================================================================
-- STOCK, PRE-SALE BATCHES AND THE PAYMENT WINDOW — migration 007, verbatim.
-- Every statement in it is idempotent, so it runs as-is on a fresh project.
-- ===========================================================================

-- How stock works
--   products.stock_qty is what is AVAILABLE TO SELL. Placing an order takes
--   its quantities off straight away (the reservation); cancelling, deleting
--   or expiring an unpaid order puts them back. null = not tracked.
--
--   Each order line is filled from ONE source, decided inside the database so
--   two shoppers can never both buy the last unit:
--     1. 'stock'     — tracked stock covers the whole line;
--     2. 'batch'     — otherwise, an open pre-sale batch that has room;
--     3. 'untracked' — otherwise, a product whose stock is not tracked;
--     else the order is refused with MDE_INSUFFICIENT.
--
-- All order writes go through the mde_* functions below. They are callable by
-- the service role only.

-- ---------------------------------------------------------------------------
-- PRODUCTS — stock
-- ---------------------------------------------------------------------------
alter table public.products
  add column if not exists stock_qty integer;

alter table public.products drop constraint if exists products_stock_non_negative;
alter table public.products add constraint products_stock_non_negative
  check (stock_qty is null or stock_qty >= 0);

-- ---------------------------------------------------------------------------
-- BATCHES — pre-sale windows for imported stock
-- ---------------------------------------------------------------------------
create table if not exists public.batches (
  id               text primary key default gen_random_uuid()::text,
  name             text not null,                  -- e.g. "Pré-venda Campori 2027"
  description      text,
  opens_at         timestamptz not null default now(),
  closes_at        timestamptz not null,
  expected_arrival date,                           -- shown to customers, approximate
  -- collecting -> ordered (sent to the supplier) -> arrived; or cancelled.
  -- Orders are only accepted while 'collecting' and between opens_at/closes_at.
  stage            text not null default 'collecting'
                     check (stage in ('collecting', 'ordered', 'arrived', 'cancelled')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint batches_window check (closes_at > opens_at)
);

create index if not exists batches_open_idx on public.batches (stage, closes_at);

create table if not exists public.batch_products (
  batch_id      text not null references public.batches (id)  on delete cascade,
  product_id    text not null references public.products (id) on delete cascade,
  max_qty       integer check (max_qty is null or max_qty > 0), -- cap for the batch; null = no cap
  reserved_qty  integer not null default 0 check (reserved_qty >= 0), -- units ordered so far
  primary key (batch_id, product_id)
);

create index if not exists batch_products_product_idx on public.batch_products (product_id);

alter table public.batches        enable row level security;
alter table public.batch_products enable row level security;
-- Deliberately no policies: server-only.

-- ---------------------------------------------------------------------------
-- ORDERS — payment window and reservation state
-- ---------------------------------------------------------------------------
alter table public.orders
  add column if not exists payment_due_at timestamptz, -- unpaid after this -> expired
  add column if not exists paid_at        timestamptz, -- set by the admin
  add column if not exists stock_reserved boolean not null default false,
  add column if not exists cancel_reason  text;        -- 'expired' when cancelled automatically

create index if not exists orders_payment_due_idx on public.orders (payment_due_at)
  where paid_at is null and status in ('pending', 'confirmed');

-- ---------------------------------------------------------------------------
-- FUNCTIONS
-- ---------------------------------------------------------------------------

-- Give back whatever these order lines hold. Lines with no source (orders from
-- before this migration) or 'untracked' hold nothing.
create or replace function public.mde_release_items(p_items jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  it jsonb;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if it->>'source' = 'stock' then
      update products
         set stock_qty = stock_qty + (it->>'qty')::int
       where id = it->>'pinId' and stock_qty is not null;
    elsif it->>'source' = 'batch' then
      update batch_products
         set reserved_qty = greatest(0, reserved_qty - (it->>'qty')::int)
       where batch_id = it->>'batchId' and product_id = it->>'pinId';
    end if;
  end loop;
end;
$$;

-- Reserve every line of p_new and return the lines with their source filled
-- in. p_old is the order's previous lines, whose reservations the caller has
-- already released: a line that only stays the same or shrinks keeps its batch
-- even if that batch has closed since, so editing one line never breaks a
-- customer's other pre-sale lines. Raises MDE_INSUFFICIENT:<productId>:<available>.
create or replace function public.mde_allocate_items(p_new jsonb, p_old jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  it        jsonb;
  prev      jsonb;
  v_pid     text;
  v_qty     int;
  v_stock   int;
  v_exists  boolean;
  v_source  text;
  v_batch   text;
  v_bname   text;
  v_room    int;
  result    jsonb := '[]'::jsonb;
begin
  for it in select * from jsonb_array_elements(coalesce(p_new, '[]'::jsonb)) loop
    v_pid := it->>'pinId';
    v_qty := (it->>'qty')::int;
    v_source := null; v_batch := null; v_bname := null;

    select o into prev
      from jsonb_array_elements(coalesce(p_old, '[]'::jsonb)) o
     where o->>'pinId' = v_pid
     limit 1;

    -- 1. Keep an existing batch reservation for a line that did not grow.
    if prev is not null and prev->>'source' = 'batch' and v_qty <= (prev->>'qty')::int then
      update batch_products
         set reserved_qty = reserved_qty + v_qty
       where batch_id = prev->>'batchId' and product_id = v_pid;
      if found then
        v_source := 'batch'; v_batch := prev->>'batchId'; v_bname := prev->>'batchName';
      end if;
    end if;

    if v_source is null then
      select true, stock_qty into v_exists, v_stock from products where id = v_pid for update;

      if v_exists is null then
        -- The product has been deleted since; the order keeps its snapshot.
        v_source := 'untracked';
      elsif v_stock is not null and v_stock >= v_qty then
        -- 2. Tracked stock covers the whole line.
        update products set stock_qty = stock_qty - v_qty where id = v_pid;
        v_source := 'stock';
      else
        -- 3. An open batch with room for the whole line.
        select bp.batch_id, b.name into v_batch, v_bname
          from batch_products bp
          join batches b on b.id = bp.batch_id
         where bp.product_id = v_pid
           and b.stage = 'collecting' and now() >= b.opens_at and now() < b.closes_at
           and (bp.max_qty is null or bp.reserved_qty + v_qty <= bp.max_qty)
         order by b.closes_at
         limit 1
           for update of bp;

        if v_batch is not null then
          update batch_products set reserved_qty = reserved_qty + v_qty
           where batch_id = v_batch and product_id = v_pid;
          v_source := 'batch';
        elsif v_stock is null then
          v_source := 'untracked';
        else
          -- What could still be had, to tell the customer.
          select coalesce(max(case when bp.max_qty is null then 999
                                   else bp.max_qty - bp.reserved_qty end), 0)
            into v_room
            from batch_products bp
            join batches b on b.id = bp.batch_id
           where bp.product_id = v_pid
             and b.stage = 'collecting' and now() >= b.opens_at and now() < b.closes_at;
          raise exception 'MDE_INSUFFICIENT:%:%', v_pid, greatest(v_stock, v_room);
        end if;
      end if;
    end if;

    result := result || jsonb_build_array(
      (it - 'source' - 'batchId' - 'batchName')
      || jsonb_build_object('source', v_source)
      || case when v_batch is null then '{}'::jsonb
              else jsonb_build_object('batchId', v_batch, 'batchName', v_bname) end
    );
  end loop;
  return result;
end;
$$;

-- Place an order: reserve its lines and insert it, in one transaction.
create or replace function public.mde_create_order(
  p_name text, p_club text, p_email text, p_phone text,
  p_email_key text, p_phone_key text, p_items jsonb, p_payment_days int
)
returns public.orders
language plpgsql
set search_path = public
as $$
declare
  v_items jsonb;
  v_code  text;
  v_row   orders;
begin
  v_items := mde_allocate_items(p_items, null);

  -- Codes avoid look-alike characters (0/O, 1/I) since customers type them
  -- as the transfer reference. Retry on the rare collision.
  for i in 1..10 loop
    select 'MDE-' || string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 32)::int, 1), '')
      into v_code from generate_series(1, 4);
    begin
      insert into orders (code, name, club, email, phone, email_key, phone_key,
                          items, status, stock_reserved, payment_due_at)
      values (v_code, nullif(p_name, ''), nullif(p_club, ''), p_email, p_phone,
              p_email_key, p_phone_key, v_items, 'pending', true,
              now() + make_interval(days => p_payment_days))
      returning * into v_row;
      return v_row;
    exception when unique_violation then
      -- taken; try another code
    end;
  end loop;
  raise exception 'MDE_CODE_EXHAUSTED';
end;
$$;

-- Replace an order's lines. p_customer = true enforces the edit lock: only a
-- pending order may be changed by its customer. Returns null if not found.
create or replace function public.mde_update_order_items(p_code text, p_items jsonb, p_customer boolean)
returns public.orders
language plpgsql
set search_path = public
as $$
declare
  v orders;
begin
  select * into v from orders where code = p_code for update;
  if not found then return null; end if;
  if v.status = 'cancelled' or (p_customer and v.status <> 'pending') then
    raise exception 'MDE_LOCKED:%', v.status;
  end if;

  if v.stock_reserved then perform mde_release_items(v.items); end if;

  update orders
     set items = mde_allocate_items(p_items, case when v.stock_reserved then v.items else null end),
         stock_reserved = true,
         updated_at = now()
   where id = v.id
  returning * into v;
  return v;
end;
$$;

-- Admin status change. Cancelling releases the order's stock; bringing a
-- cancelled order back takes it again (and can fail with MDE_INSUFFICIENT if
-- it has been sold since), with a fresh payment window if it was unpaid.
create or replace function public.mde_set_order_status(p_code text, p_status text, p_payment_days int)
returns public.orders
language plpgsql
set search_path = public
as $$
declare
  v orders;
begin
  if p_status not in ('pending', 'confirmed', 'cancelled') then
    raise exception 'MDE_BAD_STATUS:%', p_status;
  end if;

  select * into v from orders where code = p_code for update;
  if not found then return null; end if;

  if p_status = 'cancelled' and v.stock_reserved then
    perform mde_release_items(v.items);
    v.stock_reserved := false;
  elsif p_status <> 'cancelled' and v.status = 'cancelled' then
    v.items := mde_allocate_items(v.items, null);
    v.stock_reserved := true;
    if v.paid_at is null then
      v.payment_due_at := now() + make_interval(days => p_payment_days);
    end if;
    v.cancel_reason := null;
  end if;

  update orders
     set status = p_status,
         items = v.items,
         stock_reserved = v.stock_reserved,
         payment_due_at = v.payment_due_at,
         cancel_reason = case when p_status = 'cancelled' then coalesce(cancel_reason, 'admin') else v.cancel_reason end,
         confirmed_at = case when p_status = 'confirmed' then now() else null end,
         updated_at = now()
   where id = v.id
  returning * into v;
  return v;
end;
$$;

-- Admin delete: give the stock back, then remove the order.
create or replace function public.mde_delete_order(p_code text)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v orders;
begin
  select * into v from orders where code = p_code for update;
  if not found then return false; end if;
  if v.stock_reserved then perform mde_release_items(v.items); end if;
  delete from orders where id = v.id;
  return true;
end;
$$;

-- Cancel every order whose payment window has passed unpaid, releasing its
-- stock. Returns the codes cancelled, so the app can email those customers.
-- Run by the daily cron route and opportunistically before new orders.
create or replace function public.mde_expire_unpaid_orders()
returns setof text
language plpgsql
set search_path = public
as $$
declare
  v orders;
begin
  for v in
    select * from orders
     where status in ('pending', 'confirmed')
       and paid_at is null
       and payment_due_at is not null
       and payment_due_at < now()
       for update skip locked
  loop
    if v.stock_reserved then perform mde_release_items(v.items); end if;
    update orders
       set status = 'cancelled', stock_reserved = false, cancel_reason = 'expired',
           confirmed_at = null, updated_at = now()
     where id = v.id;
    return next v.code;
  end loop;
end;
$$;

-- Functions in "public" are executable by everyone by default, which would let
-- the anon key call them through the API. Only the server may.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'mde_release_items(jsonb)',
    'mde_allocate_items(jsonb, jsonb)',
    'mde_create_order(text, text, text, text, text, text, jsonb, int)',
    'mde_update_order_items(text, jsonb, boolean)',
    'mde_set_order_status(text, text, int)',
    'mde_delete_order(text)',
    'mde_expire_unpaid_orders()'
  ] loop
    execute 'revoke all on function public.' || fn || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || fn || ' to service_role';
  end loop;
end;
$$;

-- ===========================================================================
-- DELIVERY, BANK-TRANSFER PAYMENT, PROOFS, STATUSES — migration 008, verbatim.
-- Idempotent; replaces some of the functions defined just above.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- SHIPPING OPTIONS
-- ---------------------------------------------------------------------------
create table if not exists public.shipping_options (
  id          text primary key default gen_random_uuid()::text,
  island      text not null,                   -- one of the nine, see lib/shipping.ts
  method      text not null check (method in ('delivery', 'pickup')),
  label       text not null,                   -- "Entrega ao domicílio", "Levantar na loja (Plateau)"
  price       integer check (price is null or price >= 0), -- CVE; null = to be agreed
  note        text,                            -- e.g. "2 a 4 dias úteis"
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists shipping_options_island_idx on public.shipping_options (island, sort_order);

alter table public.shipping_options enable row level security;
-- Deliberately no policies: server-only.

-- ---------------------------------------------------------------------------
-- STORE SETTINGS — small key/value store for things the admin edits
--   'bank'    { bankName, holder, nib, iban, swift, instructions }
--   'contact' { whatsapp, email, pickupAddress }
-- ---------------------------------------------------------------------------
create table if not exists public.store_settings (
  key         text primary key,
  value       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

alter table public.store_settings enable row level security;
-- Deliberately no policies: server-only.

insert into public.store_settings (key, value) values
  ('bank', '{}'::jsonb),
  ('contact', '{"email": "mundodosemblemas@gmail.com"}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- ORDERS — delivery, shipping cost, proof, fulfilment
-- ---------------------------------------------------------------------------
alter table public.orders
  add column if not exists island               text,
  add column if not exists shipping_option_id   text,     -- no FK: an order outlives its option
  add column if not exists shipping_method      text,     -- 'delivery' | 'pickup', snapshot
  add column if not exists shipping_label       text,     -- snapshot
  add column if not exists shipping_price       integer,  -- CVE snapshot; null = to be agreed
  add column if not exists address              text,
  add column if not exists notes                text,
  add column if not exists proof_path           text,     -- object in "payment-proofs"
  add column if not exists proof_uploaded_at    timestamptz,
  add column if not exists shipped_at           timestamptz,
  add column if not exists delivered_at         timestamptz,
  add column if not exists lookup_email_sent_at timestamptz; -- rate limit for "email me my order"

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled'));

alter table public.orders drop constraint if exists orders_shipping_price_non_negative;
alter table public.orders add constraint orders_shipping_price_non_negative
  check (shipping_price is null or shipping_price >= 0);

-- ---------------------------------------------------------------------------
-- STORAGE — proofs of transfer. PRIVATE: they can show account numbers and
-- names. Uploads use a one-time signed URL issued to the order's owner; the
-- admin views them through short-lived signed links.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-proofs',
  'payment-proofs',
  false,
  5242880,
  array['image/webp', 'image/jpeg', 'image/png', 'application/pdf']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- FUNCTIONS (replacing their 007 versions)
-- ---------------------------------------------------------------------------

-- Place an order. p_shipping = { island, optionId, method, label, price,
-- address, notes }, already validated by the app against shipping_options.
drop function if exists public.mde_create_order(text, text, text, text, text, text, jsonb, int);
create or replace function public.mde_create_order(
  p_name text, p_club text, p_email text, p_phone text,
  p_email_key text, p_phone_key text, p_items jsonb, p_payment_days int,
  p_shipping jsonb
)
returns public.orders
language plpgsql
set search_path = public
as $$
declare
  v_items jsonb;
  v_code  text;
  v_row   orders;
begin
  v_items := mde_allocate_items(p_items, null);

  -- Codes avoid look-alike characters (0/O, 1/I) since customers type them
  -- as the transfer reference. Retry on the rare collision.
  for i in 1..10 loop
    select 'MDE-' || string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 32)::int, 1), '')
      into v_code from generate_series(1, 4);
    begin
      insert into orders (code, name, club, email, phone, email_key, phone_key,
                          items, status, stock_reserved, payment_due_at,
                          island, shipping_option_id, shipping_method, shipping_label,
                          shipping_price, address, notes)
      values (v_code, nullif(p_name, ''), nullif(p_club, ''), p_email, p_phone,
              p_email_key, p_phone_key, v_items, 'pending', true,
              now() + make_interval(days => p_payment_days),
              nullif(p_shipping->>'island', ''),
              nullif(p_shipping->>'optionId', ''),
              nullif(p_shipping->>'method', ''),
              nullif(p_shipping->>'label', ''),
              (p_shipping->>'price')::int,
              nullif(p_shipping->>'address', ''),
              nullif(p_shipping->>'notes', ''))
      returning * into v_row;
      return v_row;
    exception when unique_violation then
      -- taken; try another code
    end;
  end loop;
  raise exception 'MDE_CODE_EXHAUSTED';
end;
$$;

-- Replace an order's lines. A customer may change only a pending order, and
-- not once they have sent a proof of transfer (the amount would no longer
-- match what they paid).
create or replace function public.mde_update_order_items(p_code text, p_items jsonb, p_customer boolean)
returns public.orders
language plpgsql
set search_path = public
as $$
declare
  v orders;
begin
  select * into v from orders where code = p_code for update;
  if not found then return null; end if;
  if v.status = 'cancelled' or (p_customer and v.status <> 'pending') then
    raise exception 'MDE_LOCKED:%', v.status;
  end if;
  if p_customer and (v.proof_uploaded_at is not null or v.paid_at is not null) then
    raise exception 'MDE_LOCKED:paying';
  end if;

  if v.stock_reserved then perform mde_release_items(v.items); end if;

  update orders
     set items = mde_allocate_items(p_items, case when v.stock_reserved then v.items else null end),
         stock_reserved = true,
         updated_at = now()
   where id = v.id
  returning * into v;
  return v;
end;
$$;

-- Admin status change: pending -> confirmed -> shipped -> delivered, or
-- cancelled. Cancelling releases the order's stock; bringing a cancelled order
-- back takes it again (MDE_INSUFFICIENT if sold since), with a fresh payment
-- window if it was unpaid.
drop function if exists public.mde_set_order_status(text, text, int);
create or replace function public.mde_set_order_status(p_code text, p_status text, p_payment_days int)
returns public.orders
language plpgsql
set search_path = public
as $$
declare
  v orders;
begin
  if p_status not in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled') then
    raise exception 'MDE_BAD_STATUS:%', p_status;
  end if;

  select * into v from orders where code = p_code for update;
  if not found then return null; end if;

  if p_status = 'cancelled' and v.stock_reserved then
    perform mde_release_items(v.items);
    v.stock_reserved := false;
  elsif p_status <> 'cancelled' and v.status = 'cancelled' then
    v.items := mde_allocate_items(v.items, null);
    v.stock_reserved := true;
    if v.paid_at is null then
      v.payment_due_at := now() + make_interval(days => p_payment_days);
    end if;
    v.cancel_reason := null;
  end if;

  update orders
     set status = p_status,
         items = v.items,
         stock_reserved = v.stock_reserved,
         payment_due_at = v.payment_due_at,
         cancel_reason = case when p_status = 'cancelled' then coalesce(cancel_reason, 'admin') else v.cancel_reason end,
         -- Going back to pending (or cancelling) undoes the confirmation;
         -- moving forward keeps it.
         confirmed_at = case
           when p_status = 'confirmed' then coalesce(case when status = 'confirmed' then confirmed_at end, now())
           when p_status in ('pending', 'cancelled') then null
           else coalesce(confirmed_at, now()) end,
         shipped_at = case
           when p_status = 'shipped' then coalesce(shipped_at, now())
           when p_status = 'delivered' then coalesce(shipped_at, now())
           else null end,
         delivered_at = case when p_status = 'delivered' then coalesce(delivered_at, now()) else null end,
         updated_at = now()
   where id = v.id
  returning * into v;
  return v;
end;
$$;

-- Cancel every order whose payment window has passed unpaid, releasing its
-- stock. An order whose customer has sent a proof of transfer is waiting for
-- the admin, not for the customer, so it is never expired.
create or replace function public.mde_expire_unpaid_orders()
returns setof text
language plpgsql
set search_path = public
as $$
declare
  v orders;
begin
  for v in
    select * from orders
     where status in ('pending', 'confirmed')
       and paid_at is null
       and proof_uploaded_at is null
       and payment_due_at is not null
       and payment_due_at < now()
       for update skip locked
  loop
    if v.stock_reserved then perform mde_release_items(v.items); end if;
    update orders
       set status = 'cancelled', stock_reserved = false, cancel_reason = 'expired',
           confirmed_at = null, updated_at = now()
     where id = v.id;
    return next v.code;
  end loop;
end;
$$;

-- Server-only, like the rest (see 007).
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'mde_create_order(text, text, text, text, text, text, jsonb, int, jsonb)',
    'mde_update_order_items(text, jsonb, boolean)',
    'mde_set_order_status(text, text, int)',
    'mde_expire_unpaid_orders()'
  ] loop
    execute 'revoke all on function public.' || fn || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || fn || ' to service_role';
  end loop;
end;
$$;
