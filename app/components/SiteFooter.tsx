// The storefront footer: the shop, its clubs, help pages, contact, and how
// paying and delivery work. Reads the (cached) catalog index and public
// settings itself, so any page can simply drop it in.
//
// Help pages the admin has not written yet are not linked: the shop never
// points at a policy that does not exist.

import Link from "next/link";
import { clubHref, type CatalogIndex } from "@/lib/catalog";
import { getCatalogIndex } from "@/lib/db/catalog-index";
import { getPublicSettings } from "@/lib/db/settings";
import { TAGLINE } from "@/lib/marketing";
import { formatCVPhone } from "@/lib/phone";
import { HELP_PAGES, helpHref, whatsappHref, type ContactDetails, type PagesContent } from "@/lib/types";

const FALLBACK_EMAIL = "mundodosemblemas@gmail.com";

export default async function SiteFooter() {
  let index: CatalogIndex = { clubs: [], categories: [], counts: {}, batches: [] };
  let contact: ContactDetails = {};
  let pages: PagesContent = {};
  try {
    [index, { contact, pages }] = await Promise.all([getCatalogIndex(), getPublicSettings()]);
  } catch (err) {
    // A footer must never take a page down with it.
    console.error("[footer] could not load", err);
  }

  const email = contact.email || FALLBACK_EMAIL;
  const whatsapp = whatsappHref(contact.whatsapp);
  const help = HELP_PAGES.filter((p) => p.generated || pages[p.key]);
  const year = new Date().getFullYear();

  return (
    <footer className="bg-inverse-surface text-inverse-on-surface mt-12">
      <div className="max-w-5xl mx-auto w-full px-margin-mobile py-10 grid grid-cols-2 md:grid-cols-4 gap-8">
        <div className="col-span-2 md:col-span-1 flex flex-col gap-3">
          <Link href="/" className="flex items-center gap-2">
            <img src="/logo.jpeg" alt="" className="w-10 h-10 rounded-lg object-cover" />
            <span className="font-headline-md text-headline-md text-white">Mundo de Emblemas</span>
          </Link>
          <p className="font-label-sm text-label-sm text-inverse-on-surface/80">{TAGLINE}</p>
          {(contact.instagram || contact.facebook) && (
            <div className="flex gap-3 font-label-md text-label-md">
              {contact.instagram && (
                <a href={contact.instagram} target="_blank" rel="noreferrer" className="hover:underline">
                  Instagram
                </a>
              )}
              {contact.facebook && (
                <a href={contact.facebook} target="_blank" rel="noreferrer" className="hover:underline">
                  Facebook
                </a>
              )}
            </div>
          )}
        </div>

        <FooterColumn title="Loja">
          {index.clubs.map((c) => (
            <FooterLink key={c.id} href={clubHref(c)}>
              {c.name}
            </FooterLink>
          ))}
          {index.batches.length > 0 && <FooterLink href="/pre-venda">Pré-venda</FooterLink>}
          <FooterLink href="/produtos">Todos os produtos</FooterLink>
        </FooterColumn>

        <FooterColumn title="Ajuda">
          <FooterLink href="/pedido">O meu pedido</FooterLink>
          {help.map((p) => (
            <FooterLink key={p.key} href={helpHref(p.key)}>
              {p.title}
            </FooterLink>
          ))}
        </FooterColumn>

        <FooterColumn title="Contacto">
          {whatsapp && (
            <a href={whatsapp} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 hover:underline">
              <span className="material-symbols-outlined text-[18px]">chat</span>
              {formatCVPhone(contact.whatsapp ?? "")}
            </a>
          )}
          <a href={"mailto:" + email} className="flex items-center gap-1.5 hover:underline break-all">
            <span className="material-symbols-outlined text-[18px]">mail</span>
            {email}
          </a>
          {contact.pickupAddress && (
            <span className="flex items-start gap-1.5">
              <span className="material-symbols-outlined text-[18px]">location_on</span>
              <span className="whitespace-pre-line">{contact.pickupAddress}</span>
            </span>
          )}
        </FooterColumn>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-5xl mx-auto w-full px-margin-mobile py-4 flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between font-label-sm text-label-sm text-inverse-on-surface/70">
          <span className="flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">account_balance</span>
            Pagamento por transferência bancária · Entregas em todas as ilhas
          </span>
          <span>
            © {year} {contact.legalName || "Mundo de Emblemas"}
            {contact.nif ? " · NIF " + contact.nif : ""}
          </span>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 font-body-md text-body-md min-w-0">
      <h2 className="font-label-md text-label-md text-white uppercase tracking-wider mb-1">{title}</h2>
      {children}
    </div>
  );
}

function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-inverse-on-surface/90 hover:text-white hover:underline">
      {children}
    </Link>
  );
}
