import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AddToCart from "./AddToCart";
import ProductGallery from "./ProductGallery";
import ProductCard from "../ProductCard";
import Breadcrumbs, { type Crumb } from "../../components/Breadcrumbs";
import ShopHeader from "../../components/ShopHeader";
import SiteFooter from "../../components/SiteFooter";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { findProduct, searchProducts } from "@/lib/db/products";
import AvailabilityNote from "../../components/AvailabilityNote";
import { ancestry, availabilityOf, categoryHref, clubHref, descendantIds } from "@/lib/catalog";
import {
  discountPercent,
  formatCVE,
  productHref,
  wasPrice,
  type Product,
} from "@/lib/types";

export const revalidate = 60;

const RELATED_COUNT = 4; // one full row

type Props = { params: Promise<{ slug: string }> };

// The slug segment also accepts a product id, so links to products created
// before slugs existed keep working.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await findProduct(slug);
  if (!product || !product.active) return { title: "Produto não encontrado" };

  const description =
    product.description ??
    product.name + " — " + formatCVE(product.price) + ". Encomende online e receba na sua ilha.";

  return {
    title: product.name,
    description,
    alternates: { canonical: productHref(product) },
    openGraph: {
      title: product.name,
      description,
      images: product.image ? [{ url: product.image }] : undefined,
    },
  };
}

export default async function ProdutoPage({ params }: Props) {
  const { slug } = await params;
  const [product, index] = await Promise.all([findProduct(slug), getCatalogIndex()]);

  // A hidden product should not be reachable by URL either.
  if (!product || !product.active) notFound();

  const clubs = index.clubs.filter((c) => product.clubIds.includes(c.id));
  const path = ancestry(index.categories, product.categoryId);
  // Breadcrumbs follow the product's first club, the way a shopper usually
  // arrives; a product for no club is filed under the full catalog.
  const club = clubs[0] ?? null;

  const crumbs: Crumb[] = [{ label: "Início", href: "/" }];
  if (club) crumbs.push({ label: club.name, href: clubHref(club) });
  else crumbs.push({ label: "Todos os produtos", href: "/produtos" });
  path.forEach((c, i) => crumbs.push({ label: c.name, href: categoryHref(club, path.slice(0, i + 1)) }));
  crumbs.push({ label: product.name });

  const related = await findRelated(product, path.map((c) => c.id), index.categories);
  const was = wasPrice(product);
  const discount = discountPercent(product);
  const availability = availabilityOf(product, index.batches);

  return (
    <div className="min-h-[100dvh] flex flex-col bg-surface text-on-surface">
      <ShopHeader index={index} activeClubId={club?.id ?? null} />

      <main className="flex-1 max-w-5xl mx-auto w-full px-margin-mobile py-5 pb-12 flex flex-col gap-6">
        <Breadcrumbs items={crumbs} />

        <div className="grid md:grid-cols-2 gap-6 md:gap-10 items-start">
          <ProductGallery images={[product.image, ...product.gallery]} alt={product.name} />

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              {(product.badge || path.length > 0) && (
                <div className="flex flex-wrap items-center gap-2">
                  {product.badge && (
                    <span className="px-2 py-0.5 rounded bg-primary text-on-primary font-label-sm text-label-sm">
                      {product.badge}
                    </span>
                  )}
                  {path.length > 0 && (
                    <Link
                      href={categoryHref(club, path)}
                      className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider hover:text-primary"
                    >
                      {path[path.length - 1].name}
                    </Link>
                  )}
                </div>
              )}

              <h1 className="font-headline-lg text-headline-lg text-on-surface">
                {product.name}
              </h1>

              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-headline-lg text-headline-lg text-primary">
                  {formatCVE(product.price)}
                </span>
                {was !== null && (
                  <s className="font-body-lg text-body-lg text-on-surface-variant">
                    {formatCVE(was)}
                  </s>
                )}
                {discount !== null && (
                  <span className="px-2 py-0.5 rounded bg-tertiary-container text-on-tertiary-container font-label-sm text-label-sm">
                    -{discount}%
                  </span>
                )}
              </div>
            </div>

            <AvailabilityNote availability={availability} />

            <AddToCart product={product} availability={availability} />

            <p className="font-label-sm text-label-sm text-on-surface-variant">
              O pagamento é feito por transferência bancária depois de
              confirmarmos o seu pedido.
            </p>

            {product.description && (
              <p className="font-body-md text-body-md text-on-surface-variant whitespace-pre-line">
                {product.description}
              </p>
            )}

            {/* Specs. Each row only appears when that field is filled in. */}
            {(clubs.length > 0 || path.length > 0 || product.size || product.finish) && (
              <dl className="flex flex-col gap-1.5 bg-surface-container-low rounded-xl p-3">
                {clubs.length > 0 && (
                  <Spec label={clubs.length > 1 ? "Clubes" : "Clube"}>
                    {clubs.map((c, i) => (
                      <span key={c.id}>
                        {i > 0 && ", "}
                        <Link href={clubHref(c)} className="hover:text-primary hover:underline">
                          {c.name}
                        </Link>
                      </span>
                    ))}
                  </Spec>
                )}
                {path.length > 0 && (
                  <Spec label="Categoria">{path.map((c) => c.name).join(" › ")}</Spec>
                )}
                {product.size && <Spec label="Tamanho">{product.size}</Spec>}
                {product.finish && <Spec label="Acabamento">{product.finish}</Spec>}
              </dl>
            )}
          </div>
        </div>

        {related.length > 0 && (
          <section className="mt-4 flex flex-col gap-3">
            <h2 className="font-headline-md text-headline-md text-on-surface border-b border-outline-variant/40 pb-2">
              Também pode gostar
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {related.map((p) => (
                <ProductCard key={p.id} product={p} availability={availabilityOf(p, index.batches)} size="large" />
              ))}
            </div>
          </section>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}

// Nearest relatives first: the same category, then its parent's wider family,
// then anything, until there are enough to fill a row.
async function findRelated(
  product: Product,
  pathIds: string[],
  categories: Parameters<typeof descendantIds>[0]
): Promise<Product[]> {
  const found: Product[] = [];
  const scopes: (string[] | null)[] = [
    ...pathIds
      .slice()
      .reverse()
      .map((id) => descendantIds(categories, id)),
    null,
  ];
  try {
    for (const categoryIds of scopes) {
      if (found.length >= RELATED_COUNT) break;
      const { items } = await searchProducts({
        categoryIds,
        excludeId: product.id,
        pageSize: RELATED_COUNT * 2,
      });
      for (const p of items) {
        if (found.length < RELATED_COUNT && !found.some((f) => f.id === p.id)) found.push(p);
      }
    }
  } catch (err) {
    // Suggestions are a nicety; never fail the product page over them.
    console.error("[produto] could not load related products", err);
  }
  return found;
}

// One row of the product spec list.
function Spec({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 font-body-md text-body-md">
      <dt className="text-on-surface-variant w-24 flex-none">{label}</dt>
      <dd className="text-on-surface min-w-0">{children}</dd>
    </div>
  );
}
