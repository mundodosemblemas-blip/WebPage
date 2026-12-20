import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CatalogView from "../../components/CatalogView";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { searchProducts } from "@/lib/db/products";
import {
  categoryHref,
  descendantIds,
  parsePage,
  parseSort,
  resolveCategoryPath,
  type CatalogIndex,
  type SortOption,
} from "@/lib/catalog";
import type { Category, Club } from "@/lib/types";

// A club's shop and the categories inside it:
//   /desbravadores
//   /desbravadores/especialidades
//   /desbravadores/especialidades/estudo-da-natureza
// The site's own pages (/admin, /produtos, ...) are static routes and always
// win over this one; club slugs are kept clear of them (lib/db/clubs.ts).

type Props = {
  params: Promise<{ club: string; path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function resolve(
  index: CatalogIndex,
  clubKey: string,
  slugs: string[]
): { club: Club; path: Category[] } | null {
  const club = index.clubs.find((c) => c.slug === clubKey || c.id === clubKey);
  if (!club) return null;
  const path = resolveCategoryPath(index.categories, slugs);
  if (!path) return null;
  return { club, path };
}

function decode(slugs: string[] | undefined): string[] {
  return (slugs ?? []).map((s) => decodeURIComponent(s));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { club: clubKey, path: slugs } = await params;
  const found = resolve(await getCatalogIndex(), decodeURIComponent(clubKey), decode(slugs));
  if (!found) return { title: "Página não encontrada" };

  const current = found.path[found.path.length - 1];
  const title = current ? current.name + " — " + found.club.name : found.club.name;
  return {
    title,
    description:
      (current ? current.name + " para " : "Materiais para ") +
      found.club.name +
      " em Cabo Verde: encomende online e receba na sua ilha.",
    alternates: { canonical: categoryHref(found.club, found.path) },
  };
}

export default async function ClubCatalogPage({ params, searchParams }: Props) {
  const [{ club: clubKey, path: slugs }, sp] = await Promise.all([params, searchParams]);
  const index = await getCatalogIndex();
  const found = resolve(index, decodeURIComponent(clubKey), decode(slugs));
  if (!found) notFound();

  const { club, path } = found;
  const current = path[path.length - 1];
  const sort = parseSort(sp.ordem);
  const page = parsePage(sp.pagina);

  let items: Awaited<ReturnType<typeof searchProducts>>["items"] = [];
  let total = 0;
  let failed = false;
  try {
    ({ items, total } = await searchProducts({
      clubId: club.id,
      categoryIds: current ? descendantIds(index.categories, current.id) : null,
      sort,
      page,
    }));
  } catch (err) {
    console.error("[club catalog] could not load products", err);
    failed = true;
  }

  const base = categoryHref(club, path);
  const hrefFor = (s: SortOption, n: number) => {
    const qs = new URLSearchParams();
    if (s !== "relevancia") qs.set("ordem", s);
    if (n > 1) qs.set("pagina", String(n));
    const str = qs.toString();
    return base + (str ? "?" + str : "");
  };

  return (
    <CatalogView
      index={index}
      club={club}
      path={path}
      query=""
      sort={sort}
      page={page}
      items={items}
      total={total}
      failed={failed}
      hrefFor={hrefFor}
    />
  );
}
