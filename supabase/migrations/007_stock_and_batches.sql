-- Migration 007 — stock, pre-sale batches, and the 5-day payment window.
--
-- Safe to run on the live database BEFORE deploying the new code: additive
-- only. Existing products get no stock figure (= not tracked), so they keep
-- selling exactly as before; existing orders get no payment deadline, so they
-- are never expired. Idempotent.
--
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
