-- Migration 006 — category tree, products in several clubs, sale prices.
--
-- Safe to run on the live database BEFORE deploying the new code: everything
-- here is additive. The old columns products.type and products.club_id are
-- kept (and backfilled from) so the currently deployed site keeps working
-- until the new code is live; a later migration drops them. Idempotent.
--
-- Adds:
--   categories     -> the catalog tree (Especialidades > Estudo da natureza ...)
--   product_clubs  -> which clubs a product is for (a product can be for several)
--   products       -> category_id, compare_at_price, badge, search_text

-- ---------------------------------------------------------------------------
-- CLUBS — every club needs a slug now that it is a URL (/desbravadores)
-- ---------------------------------------------------------------------------
update public.clubs set slug = 'desbravadores' where slug is null and lower(name) = 'desbravadores';
update public.clubs set slug = 'aventureiros'  where slug is null and lower(name) = 'aventureiros';
update public.clubs set slug = 'embaixadores'  where slug is null and lower(name) = 'embaixadores';

update public.clubs set sort_order = 1 where slug = 'desbravadores' and sort_order = 0;
update public.clubs set sort_order = 2 where slug = 'aventureiros'  and sort_order = 0;

insert into public.clubs (name, slug, sort_order)
select 'Embaixadores', 'embaixadores', 3
 where not exists (select 1 from public.clubs where slug = 'embaixadores' or lower(name) = 'embaixadores');

-- ---------------------------------------------------------------------------
-- CATEGORIES — a tree. URLs walk it by slug, so a slug only has to be unique
-- among its siblings: /desbravadores/especialidades/estudo-da-natureza
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- PRODUCT ↔ CLUB — many-to-many. A Cabo Verde flag is for every club; a class
-- pin is for one. Replaces products.club_id.
-- ---------------------------------------------------------------------------
create table if not exists public.product_clubs (
  product_id  text not null references public.products (id) on delete cascade,
  club_id     text not null references public.clubs (id)    on delete cascade,
  primary key (product_id, club_id)
);

create index if not exists product_clubs_club_idx on public.product_clubs (club_id);

alter table public.product_clubs enable row level security;
-- Deliberately no policies: server-only.

insert into public.product_clubs (product_id, club_id)
select id, club_id from public.products where club_id is not null
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- PRODUCTS — new columns
-- ---------------------------------------------------------------------------
alter table public.products
  add column if not exists category_id      text references public.categories (id) on delete set null,
  -- The "was" price, shown struck through. Only meaningful when above price.
  add column if not exists compare_at_price integer,
  -- Short label on the card, e.g. "Mais vendido", "Novo".
  add column if not exists badge            text;

alter table public.products drop constraint if exists products_compare_at_non_negative;
alter table public.products add constraint products_compare_at_non_negative
  check (compare_at_price is null or compare_at_price >= 0);

-- Lowercased, unaccented name + description, so "insignia" finds "Insígnia".
-- translate() rather than unaccent(), because a generated column needs an
-- immutable expression.
alter table public.products
  add column if not exists search_text text generated always as (
    translate(
      lower(name || ' ' || coalesce(description, '')),
      'áàâãäéèêëíìîïóòôõöúùûüç',
      'aaaaaeeeeiiiiooooouuuuc'
    )
  ) stored;

create index if not exists products_category_idx on public.products (category_id);

-- Put the existing products somewhere sensible. The six original products are
-- Aventureiros/Desbravadores class pins; everything else goes by its old type.
update public.products set category_id = 'classes'
 where category_id is null and id in ('p01', 'p02', 'p03', 'p04', 'p05', 'p06');
update public.products set category_id = 'var-pins'        where category_id is null and type = 'pin';
update public.products set category_id = 'tiras-emblemas'  where category_id is null and type = 'emblema';
update public.products set category_id = 'tiras-insignias' where category_id is null and type = 'insignia';
update public.products set category_id = 'uni-cintos'      where category_id is null and type = 'cinto';
update public.products set category_id = 'var-outros'      where category_id is null and type = 'outro';

-- Check afterwards with:
--   select c.name, count(p.id) from public.categories c
--     left join public.products p on p.category_id = c.id
--    group by c.name having count(p.id) > 0;
