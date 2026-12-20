-- Migration 008 — delivery, bank-transfer payment, proof uploads, statuses.
--
-- Safe to run on the live database BEFORE deploying the new code: tables and
-- columns are only added, and the status check is widened (every existing
-- value stays valid). It replaces some mde_* functions from 007; the code that
-- calls those has never been deployed. Idempotent.
--
-- Adds:
--   shipping_options  -> per island: delivery or pickup, with a price
--   store_settings    -> bank details and shop contact, edited from /admin
--   orders            -> where it goes, what shipping costs, the proof of
--                        transfer, shipped/delivered times
--   statuses          -> 'shipped' and 'delivered' after 'confirmed'
--   storage           -> private "payment-proofs" bucket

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
