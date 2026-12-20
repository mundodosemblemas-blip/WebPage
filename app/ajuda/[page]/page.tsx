import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Breadcrumbs from "../../components/Breadcrumbs";
import ShopHeader from "../../components/ShopHeader";
import SimpleText from "../../components/SimpleText";
import SiteFooter from "../../components/SiteFooter";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { getPublicSettings } from "@/lib/db/settings";
import { listShippingOptions } from "@/lib/db/shipping";
import {
  HELP_PAGES,
  ISLANDS,
  PAYMENT_DAYS,
  formatCVE,
  helpHref,
  whatsappHref,
  type HelpPageKey,
  type ShippingOption,
} from "@/lib/types";
import type { CatalogIndex } from "@/lib/catalog";

// The help pages: /ajuda/envios, /ajuda/pagamentos, /ajuda/trocas,
// /ajuda/privacidade, /ajuda/sobre.
//
// "envios" and "pagamentos" are built from the shop's real settings — the
// delivery options per island, the payment window — so they are always true;
// the admin's text, if any, is shown above as an introduction. The other
// pages are the admin's text alone, and do not exist until it is written.

export const revalidate = 60;

type Props = { params: Promise<{ page: string }> };

function pageFor(key: string) {
  return HELP_PAGES.find((p) => p.key === key) ?? null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = pageFor((await params).page);
  if (!page) return { title: "Página não encontrada" };
  return { title: page.title, alternates: { canonical: helpHref(page.key) } };
}

export default async function HelpPage({ params }: Props) {
  const page = pageFor((await params).page);
  if (!page) notFound();

  let index: CatalogIndex = { clubs: [], categories: [], counts: {}, batches: [] };
  let settings = { contact: {}, home: {}, pages: {} } as Awaited<ReturnType<typeof getPublicSettings>>;
  let shipping: ShippingOption[] = [];
  try {
    [index, settings, shipping] = await Promise.all([
      getCatalogIndex(),
      getPublicSettings(),
      page.key === "envios" ? listShippingOptions({ activeOnly: true }) : Promise.resolve([]),
    ]);
  } catch (err) {
    console.error("[ajuda] could not load", err);
  }

  const text = settings.pages[page.key as HelpPageKey];
  if (!page.generated && !text) notFound();

  const whatsapp = whatsappHref(settings.contact.whatsapp);

  return (
    <div className="min-h-[100dvh] flex flex-col bg-surface text-on-surface">
      <ShopHeader index={index} />

      <main className="flex-1 max-w-3xl mx-auto w-full px-margin-mobile py-5 flex flex-col gap-5">
        <Breadcrumbs items={[{ label: "Início", href: "/" }, { label: "Ajuda" }, { label: page.title }]} />
        <h1 className="font-headline-lg text-headline-lg text-on-surface">{page.title}</h1>

        {text && <SimpleText source={text} />}

        {page.key === "envios" && (
          <ShippingTable options={shipping} pickupAddress={settings.contact.pickupAddress ?? null} />
        )}
        {page.key === "pagamentos" && <PaymentSteps />}

        <div className="mt-4 bg-surface-container-low rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="flex-1 font-body-md text-body-md text-on-surface-variant">
            Ainda tem dúvidas? Fale connosco — respondemos o mais depressa possível.
          </p>
          <div className="flex gap-2 flex-wrap">
            {whatsapp && (
              <a
                href={whatsapp}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 bg-[#25D366] text-white px-4 py-2 rounded-xl font-label-md text-label-md"
              >
                WhatsApp
              </a>
            )}
            <Link
              href="/pedido"
              className="inline-flex items-center gap-1.5 bg-surface-container-high text-on-surface px-4 py-2 rounded-xl font-label-md text-label-md"
            >
              O meu pedido
            </Link>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

// Every island, with what the shop has set up for it — or "a combinar".
function ShippingTable({ options, pickupAddress }: { options: ShippingOption[]; pickupAddress: string | null }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-headline-md text-headline-md text-on-surface">Preços por ilha</h2>
      <p className="font-body-md text-body-md text-on-surface-variant">
        Escolhe a ilha e a forma de entrega ao finalizar o pedido. Os produtos em
        pré-venda seguem quando a encomenda chegar a Cabo Verde.
      </p>
      <div className="bg-surface-container-lowest rounded-xl card-shadow divide-y divide-outline-variant/30">
        {ISLANDS.map((island) => {
          const list = options.filter((o) => o.island === island);
          return (
            <div key={island} className="p-3 flex flex-col sm:flex-row gap-1 sm:gap-4">
              <div className="sm:w-36 flex-none font-label-md text-label-md text-on-surface">{island}</div>
              <div className="flex-1 flex flex-col gap-1">
                {list.length === 0 ? (
                  <span className="font-body-md text-body-md text-on-surface-variant">
                    Portes a combinar connosco depois do pedido.
                  </span>
                ) : (
                  list.map((o) => (
                    <div key={o.id} className="flex items-baseline justify-between gap-3 font-body-md text-body-md">
                      <span className="text-on-surface">
                        {o.label}
                        {o.note && <span className="text-on-surface-variant"> · {o.note}</span>}
                      </span>
                      <span className="text-on-surface flex-none">
                        {o.price === null ? "a combinar" : o.price === 0 ? "grátis" : formatCVE(o.price)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
      {pickupAddress && (
        <p className="font-body-md text-body-md text-on-surface-variant">
          <strong className="text-on-surface">Levantamento:</strong> {pickupAddress}
        </p>
      )}
    </section>
  );
}

// How paying works, from the rules the shop actually runs on.
function PaymentSteps() {
  const steps = [
    {
      icon: "shopping_cart",
      title: "Faça o pedido",
      text: "Os produtos ficam reservados para si assim que envia o pedido.",
    },
    {
      icon: "account_balance",
      title: "Transfira o valor",
      text:
        "Mostramos os dados bancários no fim do pedido, na página do pedido e no e-mail de confirmação. " +
        "Escreva o código do pedido (MDE-…) no descritivo da transferência.",
    },
    {
      icon: "upload",
      title: "Envie o comprovativo",
      text: "Na página do pedido, envie uma foto ou o PDF do comprovativo. Assim confirmamos mais depressa.",
    },
    {
      icon: "local_shipping",
      title: "Enviamos o pedido",
      text: "Avisamos por e-mail quando o pagamento é confirmado e quando o pedido segue.",
    },
  ];
  return (
    <section className="flex flex-col gap-4">
      <ol className="flex flex-col gap-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3 items-start bg-surface-container-lowest rounded-xl card-shadow p-4">
            <span className="w-9 h-9 rounded-full bg-primary-container text-on-primary-container grid place-items-center flex-none">
              <span className="material-symbols-outlined text-[20px]">{s.icon}</span>
            </span>
            <div className="min-w-0">
              <div className="font-label-md text-label-md text-on-surface">
                {i + 1}. {s.title}
              </div>
              <p className="font-body-md text-body-md text-on-surface-variant">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="font-body-md text-body-md text-on-surface-variant bg-secondary-fixed/40 rounded-xl p-4">
        <strong className="text-on-surface">Prazo:</strong> tem {PAYMENT_DAYS} dias desde o pedido para
        pagar. Sem pagamento nem comprovativo até lá, o pedido é cancelado automaticamente e os produtos
        voltam a ficar disponíveis. Se precisar de mais tempo, fale connosco.
      </p>
    </section>
  );
}
