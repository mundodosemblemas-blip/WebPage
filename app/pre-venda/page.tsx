import type { Metadata } from "next";
import Link from "next/link";
import Breadcrumbs from "../components/Breadcrumbs";
import Countdown from "../components/Countdown";
import PromoStrip from "../components/PromoStrip";
import ShopHeader from "../components/ShopHeader";
import SiteFooter from "../components/SiteFooter";
import ProductCard from "../produtos/ProductCard";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { searchProducts } from "@/lib/db/products";
import { availabilityOf, type CatalogIndex } from "@/lib/catalog";
import { formatDateTime, formatMonth, isBatchOpen, type Product } from "@/lib/types";

// Every pre-sale batch taking orders right now: what is in it, when orders
// close and when it is expected to arrive.

export const metadata: Metadata = {
  title: "Pré-venda",
  description:
    "Reserve agora os materiais da próxima encomenda e receba-os em Cabo Verde quando chegarem.",
  alternates: { canonical: "/pre-venda" },
};

export const revalidate = 60;

export default async function PreVendaPage() {
  // Like the home page, a database hiccup must not fail the build; the page
  // revalidates within the minute and recovers on its own.
  let index: CatalogIndex = { clubs: [], categories: [], counts: {}, batches: [] };
  let failed = false;
  try {
    index = await getCatalogIndex();
  } catch (err) {
    console.error("[pre-venda] could not load the catalog", err);
    failed = true;
  }
  const batches = index.batches.filter((b) => isBatchOpen(b));

  const sections = await Promise.all(
    batches.map(async (batch) => {
      let items: Product[] = [];
      try {
        ({ items } = await searchProducts({ productIds: Object.keys(batch.room), pageSize: 200 }));
      } catch (err) {
        console.error("[pre-venda] could not load batch products", err);
      }
      return { batch, items };
    })
  );

  return (
    <div className="min-h-[100dvh] flex flex-col bg-surface text-on-surface">
      <ShopHeader index={index} />

      <main className="flex-1 max-w-5xl mx-auto w-full px-margin-mobile py-5 pb-10 flex flex-col gap-6">
        <Breadcrumbs items={[{ label: "Início", href: "/" }, { label: "Pré-venda" }]} />

        <div className="flex flex-col gap-1">
          <h1 className="font-headline-lg text-headline-lg-mobile sm:text-headline-lg">Pré-venda</h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-2xl">
            Reserve já os produtos da próxima encomenda. Juntamos os pedidos de
            todos os clubes, encomendamos ao fornecedor e enviamos para a sua
            ilha quando chegarem.
          </p>
        </div>

        {sections.length === 0 && (
          <div className="text-center py-16 flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[40px] text-outline">
              {failed ? "cloud_off" : "event_busy"}
            </span>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-xs">
              {failed
                ? "Não foi possível carregar as pré-vendas neste momento. Atualize a página dentro de instantes."
                : "Não há nenhuma pré-venda aberta neste momento."}
            </p>
            <Link href="/produtos" className="text-primary font-label-md text-label-md hover:underline">
              Ver os produtos em stock
            </Link>
          </div>
        )}

        {sections.map(({ batch, items }) => (
          <section key={batch.id} className="flex flex-col gap-4">
            <div className="bg-secondary-fixed/50 border border-secondary-fixed-dim/60 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1 min-w-0">
                <h2 className="font-headline-md text-headline-md text-on-surface">{batch.name}</h2>
                {batch.description && (
                  <p className="font-body-md text-body-md text-on-surface-variant mt-1 whitespace-pre-line">
                    {batch.description}
                  </p>
                )}
                <p className="font-label-sm text-label-sm text-on-surface-variant mt-1">
                  Encomendas até {formatDateTime(batch.closesAt)}
                  {batch.expectedArrival && <> · chegada prevista em {formatMonth(batch.expectedArrival)}</>}
                </p>
              </div>
              <div className="flex items-center gap-2 bg-surface-container-lowest rounded-lg px-3 py-2 font-label-md text-label-md text-on-surface flex-none">
                <span className="material-symbols-outlined text-[20px] text-secondary">timer</span>
                <Countdown to={batch.closesAt} />
              </div>
            </div>

            {items.length > 0 ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5">
                {items.map((p) => (
                  <ProductCard key={p.id} product={p} availability={availabilityOf(p, index.batches)} />
                ))}
              </div>
            ) : (
              <p className="font-body-md text-body-md text-on-surface-variant">
                Os produtos desta pré-venda vão aparecer aqui em breve.
              </p>
            )}
          </section>
        ))}
      </main>

      <PromoStrip />
      <SiteFooter />
    </div>
  );
}
