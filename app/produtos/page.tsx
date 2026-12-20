import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import CatalogView from "../components/CatalogView";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { searchProducts } from "@/lib/db/products";
import {
  ancestry,
  clubHref,
  descendantIds,
  parsePage,
  parseSort,
  type SortOption,
} from "@/lib/catalog";

// The whole catalog across clubs, and where the header search lands:
//   /produtos                         everything
//   /produtos?q=insignia              search
//   /produtos?categoria=<id>          one category, every club
// Club shops live at /<club> instead.

export const metadata: Metadata = {
  title: "Todos os produtos",
  description:
    "Pins, emblemas, insígnias e materiais para Desbravadores, Aventureiros e Embaixadores. Encomende online e receba na sua ilha.",
  alternates: { canonical: "/produtos" },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Where links from before the category tree pointed. ?tipo=<type> mapped onto
// these categories in migration 006.
const LEGACY_TYPE_CATEGORY: Record<string, string> = {
  pin: "var-pins",
  emblema: "tiras-emblemas",
  insignia: "tiras-insignias",
  cinto: "uni-cintos",
  outro: "var-outros",
};

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

export default async function ProdutosPage({ searchParams }: Props) {
  const sp = await searchParams;
  const index = await getCatalogIndex();

  // Old links: /produtos?clube=<slug> and /produtos?tipo=<type>.
  const legacyClub = first(sp.clube);
  if (legacyClub) {
    const club = index.clubs.find((c) => c.slug === legacyClub || c.id === legacyClub);
    permanentRedirect(club ? clubHref(club) : "/produtos");
  }
  const legacyType = first(sp.tipo);
  if (legacyType) {
    const id = LEGACY_TYPE_CATEGORY[legacyType];
    permanentRedirect(id ? "/produtos?categoria=" + id : "/produtos");
  }

  const query = first(sp.q).slice(0, 80);
  const categoryId = first(sp.categoria);
  const sort = parseSort(sp.ordem);
  const page = parsePage(sp.pagina);

  // An unknown or hidden category falls back to the full catalog.
  const category = index.categories.find((c) => c.id === categoryId) ?? null;
  const path = category ? ancestry(index.categories, category.id) : [];

  let items: Awaited<ReturnType<typeof searchProducts>>["items"] = [];
  let total = 0;
  let failed = false;
  try {
    ({ items, total } = await searchProducts({
      categoryIds: category ? descendantIds(index.categories, category.id) : null,
      query,
      sort,
      page,
    }));
  } catch (err) {
    // A database problem must not render as a convincing "we have nothing for
    // sale". Say so honestly instead.
    console.error("[produtos] could not load the catalog", err);
    failed = true;
  }

  const hrefFor = (s: SortOption, n: number) => {
    const qs = new URLSearchParams();
    if (query) qs.set("q", query);
    if (category) qs.set("categoria", category.id);
    if (s !== "relevancia") qs.set("ordem", s);
    if (n > 1) qs.set("pagina", String(n));
    const str = qs.toString();
    return "/produtos" + (str ? "?" + str : "");
  };

  return (
    <CatalogView
      index={index}
      club={null}
      path={path}
      query={query}
      sort={sort}
      page={page}
      items={items}
      total={total}
      failed={failed}
      hrefFor={hrefFor}
    />
  );
}
