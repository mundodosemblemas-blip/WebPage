// The shop front, in the order a shopper reads it: the header with search, cart
// and the club menu; the slideshow; a banner with a button per club; the
// product rows arranged in /admin → Montra; a reassurance strip; the footer.
//
// Rendered on the server; only the cards (cart buttons) run in the browser.

import Link from "next/link";
import BannerSlides from "./components/BannerSlides";
import PromoStrip from "./components/PromoStrip";
import ShopHeader from "./components/ShopHeader";
import SiteFooter from "./components/SiteFooter";
import ProductCard from "./produtos/ProductCard";
import { availabilityOf, clubHref, type CatalogIndex } from "@/lib/catalog";
import type { ResolvedSection } from "@/lib/home-sections";
import { HERO_HEADLINE, HERO_SUBLINE } from "@/lib/marketing";
import type { BannerSlide, HomeSettings } from "@/lib/types";

export default function HomeStore({
  index,
  home,
  banners,
  sections,
  failed = false,
}: {
  index: CatalogIndex;
  home: HomeSettings;
  banners: BannerSlide[];
  sections: ResolvedSection[];
  failed?: boolean;
}) {
  return (
    <div className="min-h-[100dvh] flex flex-col bg-surface text-on-surface">
      <ShopHeader index={index} />

      <main className="flex-1 w-full">
        <BannerSlides slides={banners} />
        {/* <Hero index={index} home={home} /> */}

        {failed ? (
          <div className="max-w-5xl mx-auto w-full px-margin-mobile text-center py-16 flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[40px] text-outline">cloud_off</span>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-xs">
              Não foi possível carregar a loja neste momento. Atualize a página
              dentro de instantes.
            </p>
          </div>
        ) : sections.length === 0 ? (
          <p className="text-center text-on-surface-variant py-16">Ainda não há produtos disponíveis.</p>
        ) : (
          sections.map((section) => (
            <section key={section.key} className="max-w-5xl mx-auto w-full px-margin-mobile pt-8 flex flex-col gap-4">
              <div className="flex items-baseline justify-between gap-3 border-b border-outline-variant/40 pb-2">
                <h2 className="font-headline-md text-headline-md text-on-surface">{section.title}</h2>
                {section.href && (
                  <Link
                    href={section.href}
                    className="flex items-center gap-1 text-primary font-label-md text-label-md hover:underline flex-none"
                  >
                    Ver todos
                    <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {section.items.map((p) => (
                  <ProductCard key={p.id} product={p} availability={availabilityOf(p, index.batches)} size="large" />
                ))}
              </div>
            </section>
          ))
        )}

        <div className="mt-12">
          <PromoStrip />
        </div>

        {/* Existing order */}
        <section className="max-w-5xl mx-auto w-full px-margin-mobile pt-8">
          <Link
            href="/pedido"
            className="group flex items-center gap-4 bg-surface-container-lowest rounded-xl card-shadow p-4 border border-outline-variant/20 hover:bg-surface-bright transition-colors"
          >
            <div className="w-12 h-12 rounded-full bg-primary-container text-on-primary-container grid place-items-center flex-none">
              <span className="material-symbols-outlined">receipt_long</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-label-md text-label-md text-on-surface">Já fez um pedido?</div>
              <p className="font-label-sm text-label-sm text-on-surface-variant">
                Veja o estado, os dados para pagamento ou envie o comprovativo.
              </p>
            </div>
            <span className="material-symbols-outlined text-on-surface-variant group-hover:translate-x-0.5 transition-transform">
              chevron_right
            </span>
          </Link>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

// The banner: the shop's promise and a way straight into each club. With a
// photo set in admin it sits behind a dark wash so the text stays readable.
function Hero({ index, home }: { index: CatalogIndex; home: HomeSettings }) {
  const title = home.heroTitle || HERO_HEADLINE;
  const text = home.heroText || HERO_SUBLINE;

  return (
    <section className="relative bg-primary text-on-primary overflow-hidden">
      {home.heroImage && (
        <>
          <img src={home.heroImage} alt="" className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#001a44]/90 via-[#001a44]/70 to-[#001a44]/30" />
        </>
      )}
      <div className="relative max-w-5xl mx-auto w-full px-margin-mobile py-8 sm:py-12 flex items-center gap-5 sm:gap-8">
        {!home.heroImage && (
          <img
            src="/logo.jpeg"
            alt=""
            width={144}
            height={144}
            className="hidden sm:block w-28 md:w-36 h-auto rounded-2xl shadow-lg flex-none"
          />
        )}
        <div className="min-w-0 flex flex-col gap-3 items-start">
          <h1 className="font-headline-lg text-headline-lg sm:text-[30px] sm:leading-tight">{title}</h1>
          <p className="font-body-lg text-body-lg text-white/90 max-w-xl">{text}</p>
          <div className="flex flex-wrap gap-2 mt-1">
            {index.clubs.map((c) => (
              <Link
                key={c.id}
                href={clubHref(c)}
                className="inline-flex items-center gap-1.5 bg-secondary-container text-on-secondary-container px-4 py-2.5 rounded-xl font-label-md text-label-md active:scale-95 transition-transform hover:brightness-95"
              >
                {c.name}
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
              </Link>
            ))}
            {index.batches.length > 0 && (
              <Link
                href="/pre-venda"
                className="inline-flex items-center gap-1.5 bg-white/10 border border-white/30 text-white px-4 py-2.5 rounded-xl font-label-md text-label-md hover:bg-white/20"
              >
                <span className="material-symbols-outlined text-[18px]">schedule</span>
                Pré-venda
              </Link>
            )}
            {index.clubs.length === 0 && (
              <Link
                href="/produtos"
                className="inline-flex items-center gap-1.5 bg-secondary-container text-on-secondary-container px-4 py-2.5 rounded-xl font-label-md text-label-md"
              >
                Ver todos os produtos
              </Link>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
