// One listing page: a club's shop, a category inside it, the full catalog or
// search results. Rendered on the server — the products arrive already
// filtered, sorted and paged, so only the current page is ever sent.

import Link from "next/link";
import Breadcrumbs, { type Crumb } from "./Breadcrumbs";
import PromoStrip from "./PromoStrip";
import ShopHeader from "./ShopHeader";
import SiteFooter from "./SiteFooter";
import SortSelect from "./SortSelect";
import ProductCard from "../produtos/ProductCard";
import {
  PAGE_SIZE,
  SORT_OPTIONS,
  availabilityOf,
  categoryHref,
  countFor,
  menuTree,
  type CatalogIndex,
  type CategoryNode,
  type SortOption,
} from "@/lib/catalog";
import type { Category, Club, Product } from "@/lib/types";

export interface CatalogViewProps {
  index: CatalogIndex;
  club: Club | null;
  path: Category[]; // root..current category; empty = no category filter
  query: string;
  sort: SortOption;
  page: number;
  items: Product[];
  total: number;
  failed?: boolean;
  /** The URL of this listing with the given sort and page, filters kept. */
  hrefFor: (sort: SortOption, page: number) => string;
}

export default function CatalogView(props: CatalogViewProps) {
  const { index, club, path, query, sort, page, items, total, failed, hrefFor } = props;
  const current = path[path.length - 1] ?? null;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Chips: the next level down from where we are, only where there is stock.
  const tree = menuTree(index, club?.id ?? null);
  const chips: CategoryNode[] = current ? findNode(tree, current.id)?.children ?? [] : tree;

  const heading = query
    ? 'Resultados para "' + query + '"'
    : current?.name ?? club?.name ?? "Todos os produtos";

  const crumbs: Crumb[] = [{ label: "Início", href: "/" }];
  if (club) crumbs.push({ label: club.name, href: categoryHref(club, []) });
  else crumbs.push({ label: "Todos os produtos", href: "/produtos" });
  path.forEach((c, i) => crumbs.push({ label: c.name, href: categoryHref(club, path.slice(0, i + 1)) }));
  if (query) crumbs.push({ label: "Pesquisa" });
  crumbs[crumbs.length - 1] = { label: crumbs[crumbs.length - 1].label };

  const sortHrefs = Object.fromEntries(
    SORT_OPTIONS.map((o) => [o.value, hrefFor(o.value, 1)])
  ) as Record<SortOption, string>;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-surface text-on-surface">
      <ShopHeader index={index} initialQuery={query} activeClubId={club?.id ?? null} />

      <main className="flex-1 max-w-5xl mx-auto w-full px-margin-mobile py-5 pb-10 flex flex-col gap-4">
        <Breadcrumbs items={crumbs} />

        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h1 className="font-headline-lg text-headline-lg-mobile sm:text-headline-lg text-on-surface">
              {heading}
            </h1>
            <p className="font-label-sm text-label-sm text-on-surface-variant mt-0.5">
              {total} {total === 1 ? "produto" : "produtos"}
            </p>
          </div>
          {total > 1 && <SortSelect value={sort} hrefs={sortHrefs} />}
        </div>

        {chips.length > 0 && !query && (
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-margin-mobile px-margin-mobile">
            {chips.map((c) => (
              <Link
                key={c.id}
                href={categoryHref(club, [...path, c])}
                className="px-3 py-1.5 rounded-full font-label-sm text-label-sm whitespace-nowrap flex-none bg-surface-container-low text-on-surface-variant hover:bg-surface-container border border-outline-variant/30"
              >
                {c.name}
                <span className="ml-1 text-outline">{countFor(index, club?.id ?? null, c.id)}</span>
              </Link>
            ))}
          </div>
        )}

        {failed ? (
          <EmptyState icon="cloud_off">
            Não foi possível carregar a loja neste momento. Atualize a página
            dentro de instantes.
          </EmptyState>
        ) : items.length === 0 ? (
          <EmptyState icon="search_off">
            {total > 0 ? (
              <>
                Esta página já não existe.{" "}
                <Link href={hrefFor(sort, 1)} className="text-primary hover:underline">
                  Voltar à primeira página
                </Link>
              </>
            ) : query ? (
              "Nenhum produto corresponde à sua procura."
            ) : (
              "Ainda não há produtos aqui."
            )}
            <Link href="/produtos" className="block mt-2 text-primary font-label-md text-label-md hover:underline">
              Ver todos os produtos
            </Link>
          </EmptyState>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5">
            {items.map((p) => (
              <ProductCard key={p.id} product={p} availability={availabilityOf(p, index.batches)} />
            ))}
          </div>
        )}

        {pages > 1 && items.length > 0 && (
          <Pagination page={page} pages={pages} hrefFor={(n) => hrefFor(sort, n)} />
        )}
      </main>

      <PromoStrip />
      <SiteFooter />
    </div>
  );
}

function findNode(nodes: CategoryNode[], id: string): CategoryNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const inner = findNode(n.children, id);
    if (inner) return inner;
  }
  return null;
}

function EmptyState({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <div className="text-center py-16 flex flex-col items-center gap-3">
      <span className="material-symbols-outlined text-[40px] text-outline">{icon}</span>
      <div className="font-body-md text-body-md text-on-surface-variant max-w-xs">{children}</div>
    </div>
  );
}

// Previous / numbered / next links. Shows the first, the last and the pages
// around the current one, with gaps in between.
function Pagination({
  page,
  pages,
  hrefFor,
}: {
  page: number;
  pages: number;
  hrefFor: (page: number) => string;
}) {
  const shown = Array.from(new Set([1, page - 1, page, page + 1, pages]))
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);

  const cls =
    "min-w-9 h-9 px-2 grid place-items-center rounded-lg font-label-md text-label-md transition-colors";

  return (
    <nav aria-label="Páginas" className="flex items-center justify-center gap-1 pt-4 flex-wrap">
      {page > 1 && (
        <Link href={hrefFor(page - 1)} aria-label="Página anterior" className={cls + " hover:bg-surface-container-low"}>
          <span className="material-symbols-outlined text-[20px]">chevron_left</span>
        </Link>
      )}
      {shown.map((n, i) => (
        <span key={n} className="flex items-center gap-1">
          {i > 0 && n - shown[i - 1] > 1 && <span className="px-1 text-outline">…</span>}
          {n === page ? (
            <span aria-current="page" className={cls + " bg-primary text-on-primary"}>
              {n}
            </span>
          ) : (
            <Link href={hrefFor(n)} className={cls + " hover:bg-surface-container-low text-on-surface"}>
              {n}
            </Link>
          )}
        </span>
      ))}
      {page < pages && (
        <Link href={hrefFor(page + 1)} aria-label="Página seguinte" className={cls + " hover:bg-surface-container-low"}>
          <span className="material-symbols-outlined text-[20px]">chevron_right</span>
        </Link>
      )}
    </nav>
  );
}
