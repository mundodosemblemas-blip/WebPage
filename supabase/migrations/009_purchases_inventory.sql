-- Migration 009 — purchases (supplier orders) with landed costs, a stock
-- movement log, low-stock thresholds, and manual orders.
--
-- Safe to run on the live database before deploying: additive only.
-- Idempotent.
--
-- Adds:
--   purchases        -> one order placed with a supplier: currency and the
--                       exchange rate used, how extra costs are spread, status
--   purchase_lines   -> product, quantity, unit cost in the purchase currency
--   purchase_costs   -> shipping, customs, fees… in CVE, spread over the lines
--                       to give each unit its landed cost
--   stock_movements  -> every stock change made by hand or by a receipt, with
--                       the stock it left (sales are recorded on the orders)
--   products.low_stock_threshold  -> alert level; null = the shop default
--   orders.channel / payment_method -> for orders entered by the admin

-- ---------------------------------------------------------------------------
-- PURCHASES
-- ---------------------------------------------------------------------------
create table if not exists public.purchases (
  id             text primary key default gen_random_uuid()::text,
  reference      text not null,                        -- "Encomenda março 2027"
  supplier       text,
  -- The pre-sale this purchase fills, if any: its reserved units belong to
  -- the customers who ordered them; only the rest goes into stock.
  batch_id       text references public.batches (id) on delete set null,
  currency       text not null default 'USD' check (currency in ('USD', 'EUR', 'CVE', 'CNY')),
  exchange_rate  numeric(14, 6) not null default 1 check (exchange_rate > 0), -- CVE per 1 unit
  allocation     text not null default 'value' check (allocation in ('value', 'quantity', 'weight')),
  status         text not null default 'draft' check (status in ('draft', 'ordered', 'received', 'cancelled')),
  ordered_at     date,
  received_at    timestamptz,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists purchases_status_idx on public.purchases (status, received_at);

create table if not exists public.purchase_lines (
  id            uuid primary key default gen_random_uuid(),
  purchase_id   text not null references public.purchases (id) on delete cascade,
  product_id    text references public.products (id) on delete set null,
  product_name  text not null,                         -- snapshot
  qty           integer not null check (qty > 0),
  unit_cost     numeric(14, 4) not null default 0 check (unit_cost >= 0), -- purchase currency
  qty_to_stock  integer check (qty_to_stock is null or qty_to_stock >= 0), -- set on receipt
  sort_order    integer not null default 0
);

create index if not exists purchase_lines_purchase_idx on public.purchase_lines (purchase_id, sort_order);
create index if not exists purchase_lines_product_idx on public.purchase_lines (product_id);

create table if not exists public.purchase_costs (
  id           uuid primary key default gen_random_uuid(),
  purchase_id  text not null references public.purchases (id) on delete cascade,
  label        text not null,                          -- "Frete aéreo", "Alfândega"
  amount_cve   numeric(14, 2) not null check (amount_cve >= 0),
  sort_order   integer not null default 0
);

create index if not exists purchase_costs_purchase_idx on public.purchase_costs (purchase_id);

-- ---------------------------------------------------------------------------
-- STOCK MOVEMENTS — manual changes and receipts, for "why did this change?"
-- ---------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id           uuid primary key default gen_random_uuid(),
  product_id   text not null references public.products (id) on delete cascade,
  delta        integer not null,
  stock_after  integer,
  reason       text not null check (reason in ('receipt', 'adjustment', 'count')),
  purchase_id  text references public.purchases (id) on delete set null,
  note         text,
  created_at   timestamptz not null default now()
);

create index if not exists stock_movements_product_idx on public.stock_movements (product_id, created_at desc);

alter table public.purchases       enable row level security;
alter table public.purchase_lines  enable row level security;
alter table public.purchase_costs  enable row level security;
alter table public.stock_movements enable row level security;
-- Deliberately no policies: server-only (supplier costs are confidential).

-- ---------------------------------------------------------------------------
-- PRODUCTS / ORDERS — new columns
-- ---------------------------------------------------------------------------
alter table public.products
  add column if not exists low_stock_threshold integer;

alter table public.products drop constraint if exists products_low_stock_non_negative;
alter table public.products add constraint products_low_stock_non_negative
  check (low_stock_threshold is null or low_stock_threshold >= 0);

alter table public.orders
  add column if not exists channel        text not null default 'site',
  add column if not exists payment_method text;          -- 'transfer' | 'cash' | 'other'

alter table public.orders drop constraint if exists orders_channel_check;
alter table public.orders add constraint orders_channel_check
  check (channel in ('site', 'phone', 'whatsapp', 'in_person', 'other'));

-- ---------------------------------------------------------------------------
-- FUNCTIONS
-- ---------------------------------------------------------------------------

-- Receive a purchase: add each line's qty_to_stock to the product's stock
-- (a product not tracked until now starts being tracked), log it, and mark
-- the purchase received — all or nothing. p_lines = [{ lineId, toStock }].
create or replace function public.mde_receive_purchase(p_purchase_id text, p_lines jsonb)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_purchase purchases;
  v_line     purchase_lines;
  v_to       int;
  v_after    int;
begin
  select * into v_purchase from purchases where id = p_purchase_id for update;
  if not found then return false; end if;
  if v_purchase.status in ('received', 'cancelled') then
    raise exception 'MDE_PURCHASE_CLOSED:%', v_purchase.status;
  end if;

  for v_line in select * from purchase_lines where purchase_id = p_purchase_id for update loop
    select coalesce((x->>'toStock')::int, v_line.qty) into v_to
      from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x
     where x->>'lineId' = v_line.id::text;
    v_to := greatest(0, least(coalesce(v_to, v_line.qty), v_line.qty));

    update purchase_lines set qty_to_stock = v_to where id = v_line.id;

    if v_to > 0 and v_line.product_id is not null then
      update products
         set stock_qty = coalesce(stock_qty, 0) + v_to, updated_at = now()
       where id = v_line.product_id
      returning stock_qty into v_after;
      if found then
        insert into stock_movements (product_id, delta, stock_after, reason, purchase_id, note)
        values (v_line.product_id, v_to, v_after, 'receipt', p_purchase_id, v_purchase.reference);
      end if;
    end if;
  end loop;

  update purchases set status = 'received', received_at = now(), updated_at = now()
   where id = p_purchase_id;
  return true;
end;
$$;

-- Change a product's stock by hand. p_delta adds or removes units (never below
-- zero); p_set sets the count outright (a stock-take), null = stop tracking.
-- Exactly one of the two is used: p_set when p_is_set. Logged either way.
create or replace function public.mde_change_stock(
  p_product_id text, p_delta int, p_is_set boolean, p_set int, p_note text
)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_old   int;
  v_new   int;
begin
  select stock_qty into v_old from products where id = p_product_id for update;
  if not found then raise exception 'MDE_NO_PRODUCT'; end if;

  if p_is_set then
    v_new := p_set;
  else
    v_new := coalesce(v_old, 0) + coalesce(p_delta, 0);
  end if;
  if v_new is not null and v_new < 0 then
    raise exception 'MDE_NEGATIVE_STOCK:%', coalesce(v_old, 0);
  end if;

  update products set stock_qty = v_new, updated_at = now() where id = p_product_id;

  if coalesce(v_new, 0) <> coalesce(v_old, 0) then
    insert into stock_movements (product_id, delta, stock_after, reason, note)
    values (p_product_id, coalesce(v_new, 0) - coalesce(v_old, 0), v_new,
            case when p_is_set then 'count' else 'adjustment' end, nullif(p_note, ''));
  end if;
  return v_new;
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'mde_receive_purchase(text, jsonb)',
    'mde_change_stock(text, int, boolean, int, text)'
  ] loop
    execute 'revoke all on function public.' || fn || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || fn || ' to service_role';
  end loop;
end;
$$;
