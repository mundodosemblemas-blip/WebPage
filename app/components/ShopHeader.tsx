"use client";

// The commercial storefront header, used on the home page, the catalog and
// product pages: a contact strip, the brand, a search box, the cart with its
// running total, and the club menu underneath.
//
// The menu is driven by the catalog index, so it only ever offers clubs and
// categories that actually have products in them:
//   - desktop: one button per club opening a panel of its categories
//     (disclosure pattern — hover or click opens, Escape or leaving closes);
//   - phones: a menu button opening a drawer with the same tree.
//
// The compact StoreHeader is still used on the cart, checkout and order screens,
// where search and the menu would only be noise.

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCart } from "@/lib/cart";
import { formatCVE, type Club } from "@/lib/types";
import Ticker from "./Ticker";
import {
  categoryHref,
  clubHref,
  menuTree,
  type CatalogIndex,
  type CategoryNode,
} from "@/lib/catalog";

const CONTACT_EMAIL = "mundodosemblemas@gmail.com";

// Following any link inside a menu closes it — including a link to the page
// already open, which changes no pathname and so would not trigger the effect.
function closeOnLink(close: () => void) {
  return (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a")) close();
  };
}

export default function ShopHeader({
  index,
  initialQuery = "",
  activeClubId = null,
}: {
  index: CatalogIndex;
  initialQuery?: string;
  /** The club whose pages we are on, highlighted in the menu. */
  activeClubId?: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { count, total, ready } = useCart();
  const [query, setQuery] = useState(initialQuery);
  const [openClubId, setOpenClubId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  // Any navigation closes whatever was open.
  useEffect(() => {
    setOpenClubId(null);
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => setQuery(initialQuery), [initialQuery]);

  // Escape closes; a click outside the menu closes the desktop panel.
  useEffect(() => {
    if (!openClubId && !drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenClubId(null);
        setDrawerOpen(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenClubId(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [openClubId, drawerOpen]);

  // The page behind the drawer should not scroll.
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  function search(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    router.push("/produtos" + (q ? "?q=" + encodeURIComponent(q) : ""));
  }

  const openClub = index.clubs.find((c) => c.id === openClubId) ?? null;

  return (
    <header className="sticky top-0 z-40 bg-surface-container-lowest shadow-sm">
      {/* Messages strip: scrolling messages set in /admin → Montra, and the email. */}
      <div className="bg-primary text-on-primary">
        <div className="max-w-5xl mx-auto w-full px-margin-mobile py-1.5 flex items-center justify-between gap-3">
          <Ticker className="flex-1 font-label-sm text-label-sm" />
          <a
            href={"mailto:" + CONTACT_EMAIL}
            className="flex items-center gap-1 font-label-sm text-label-sm hover:underline flex-none"
          >
            <span className="material-symbols-outlined text-[16px]">mail</span>
            <span className="hidden sm:inline">{CONTACT_EMAIL}</span>
          </a>
        </div>
      </div>

      {/* Menu button + brand + search + cart */}
      <div className="max-w-5xl mx-auto w-full px-margin-mobile py-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Abrir menu"
          aria-expanded={drawerOpen}
          className="md:hidden w-10 h-10 -ml-1 grid place-items-center rounded-full hover:bg-surface-container-low flex-none"
        >
          <span className="material-symbols-outlined text-on-surface">menu</span>
        </button>

        <Link href="/" className="flex items-center gap-2 flex-none">
          <img
            src="/logo.jpeg"
            alt="Mundo de Emblemas"
            className="w-10 h-10 rounded-lg object-cover"
          />
          <span className="hidden sm:block font-headline-md text-headline-md text-primary leading-tight">
            Mundo de Emblemas
          </span>
        </Link>

        <form onSubmit={search} className="flex-1 min-w-0 relative" role="search">
          <span
            className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline pointer-events-none"
            style={{ fontSize: 20 }}
          >
            search
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Procurar produtos…"
            aria-label="Procurar produtos"
            className="w-full bg-surface-container-low border border-outline-variant/40 focus:border-primary rounded-full pl-10 pr-3 py-2.5 font-body-md text-body-md text-on-surface outline-none transition-colors placeholder:text-outline/70"
          />
        </form>

        <Link
          href="/carrinho"
          aria-label={"Carrinho, " + count + " itens"}
          className="flex items-center gap-2 flex-none rounded-full bg-surface-container-low hover:bg-surface-container transition-colors px-3 py-2"
        >
          <span className="relative grid place-items-center">
            <span className="material-symbols-outlined text-on-surface">
              shopping_cart
            </span>
            {ready && count > 0 && (
              <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-tertiary-container text-on-tertiary-container grid place-items-center font-label-sm text-[10px] leading-none">
                {count > 99 ? "99+" : count}
              </span>
            )}
          </span>
          <span className="hidden sm:block font-label-sm text-label-sm text-on-surface whitespace-nowrap">
            {formatCVE(ready ? total : 0)}
          </span>
        </Link>
      </div>

      {/* Desktop club menu */}
      <div
        ref={navRef}
        className="hidden md:block border-t border-outline-variant/30 relative"
        onMouseLeave={() => setOpenClubId(null)}
      >
        <nav aria-label="Clubes" className="max-w-5xl mx-auto w-full px-margin-mobile flex gap-1">
          {index.clubs.map((club) => {
            const open = openClubId === club.id;
            const active = activeClubId === club.id;
            return (
              <button
                key={club.id}
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onMouseEnter={() => setOpenClubId(club.id)}
                onClick={() => setOpenClubId(open ? null : club.id)}
                className={
                  "flex items-center gap-0.5 px-3 py-2.5 font-label-md text-label-md whitespace-nowrap border-b-2 -mb-px transition-colors " +
                  (open || active
                    ? "border-primary text-primary"
                    : "border-transparent text-on-surface-variant hover:text-on-surface")
                }
              >
                {club.name}
                <span
                  className={
                    "material-symbols-outlined text-[18px] transition-transform " +
                    (open ? "rotate-180" : "")
                  }
                >
                  expand_more
                </span>
              </button>
            );
          })}
          <Link
            href="/produtos"
            onMouseEnter={() => setOpenClubId(null)}
            className="px-3 py-2.5 font-label-md text-label-md whitespace-nowrap border-b-2 border-transparent -mb-px text-on-surface-variant hover:text-on-surface"
          >
            Todos os produtos
          </Link>
          {index.batches.length > 0 && (
            <Link
              href="/pre-venda"
              onMouseEnter={() => setOpenClubId(null)}
              className={
                "px-3 py-2.5 font-label-md text-label-md whitespace-nowrap border-b-2 -mb-px flex items-center gap-1 " +
                (pathname === "/pre-venda"
                  ? "border-primary text-primary"
                  : "border-transparent text-secondary hover:text-on-surface")
              }
            >
              <span className="material-symbols-outlined text-[18px]">schedule</span>
              Pré-venda
            </Link>
          )}
          <Link
            href="/pedido"
            onMouseEnter={() => setOpenClubId(null)}
            className="ml-auto px-3 py-2.5 font-label-md text-label-md whitespace-nowrap border-b-2 border-transparent -mb-px text-on-surface-variant hover:text-on-surface flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[18px]">receipt_long</span>
            O meu pedido
          </Link>
        </nav>

        {openClub && (
          <div
            id={panelId}
            className="absolute left-0 right-0 top-full bg-surface-container-lowest border-t border-outline-variant/30 shadow-lg"
            onClick={closeOnLink(() => setOpenClubId(null))}
          >
            <ClubPanel club={openClub} tree={menuTree(index, openClub.id)} />
          </div>
        )}
      </div>

      {drawerOpen && (
        <MobileDrawer index={index} activeClubId={activeClubId} onClose={() => setDrawerOpen(false)} />
      )}
    </header>
  );
}

// The desktop mega-menu panel for one club: each top-level category is a
// column heading with its subcategories underneath.
function ClubPanel({ club, tree }: { club: Club; tree: CategoryNode[] }) {
  return (
    <div className="max-w-5xl mx-auto w-full px-margin-mobile py-5 flex flex-col gap-4">
      {tree.length > 0 ? (
        <div className="grid grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-5">
          {tree.map((top) => (
            <div key={top.id} className="flex flex-col gap-1.5 min-w-0">
              <Link
                href={categoryHref(club, [top])}
                className="font-label-md text-label-md text-on-surface hover:text-primary"
              >
                {top.name}
              </Link>
              {top.children.map((child) => (
                <Link
                  key={child.id}
                  href={categoryHref(club, [top, child])}
                  className="font-body-md text-body-md text-on-surface-variant hover:text-primary truncate"
                >
                  {child.name}
                </Link>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      <Link
        href={clubHref(club)}
        className="self-start flex items-center gap-1 text-primary font-label-md text-label-md hover:underline"
      >
        Ver tudo de {club.name}
        <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
      </Link>
    </div>
  );
}

// The phone menu: a drawer with each club as an expandable section.
function MobileDrawer({
  index,
  activeClubId,
  onClose,
}: {
  index: CatalogIndex;
  activeClubId: string | null;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(activeClubId);

  return (
    <div className="md:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
      <button
        type="button"
        aria-label="Fechar menu"
        onClick={onClose}
        className="absolute inset-0 bg-black/40"
      />
      <div className="absolute left-0 top-0 bottom-0 w-[85%] max-w-sm bg-surface-container-lowest shadow-xl flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-outline-variant/40">
          <span className="font-headline-md text-headline-md text-primary">Menu</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar menu"
            autoFocus
            className="w-10 h-10 grid place-items-center rounded-full hover:bg-surface-container-low"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <nav aria-label="Clubes" className="flex-1 overflow-y-auto py-2" onClick={closeOnLink(onClose)}>
          {index.clubs.map((club) => {
            const open = expanded === club.id;
            const tree = menuTree(index, club.id);
            return (
              <div key={club.id} className="border-b border-outline-variant/20">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpanded(open ? null : club.id)}
                  className="w-full flex items-center justify-between px-4 py-3.5 font-label-md text-label-md text-on-surface"
                >
                  {club.name}
                  <span
                    className={
                      "material-symbols-outlined transition-transform " + (open ? "rotate-180" : "")
                    }
                  >
                    expand_more
                  </span>
                </button>
                {open && (
                  <div className="pb-3 flex flex-col">
                    <DrawerLink href={clubHref(club)} strong>
                      Ver tudo de {club.name}
                    </DrawerLink>
                    {tree.map((top) => (
                      <div key={top.id} className="flex flex-col">
                        <DrawerLink href={categoryHref(club, [top])} strong>
                          {top.name}
                        </DrawerLink>
                        {top.children.map((child) => (
                          <DrawerLink key={child.id} href={categoryHref(club, [top, child])} indent>
                            {child.name}
                          </DrawerLink>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <DrawerLink href="/produtos" strong>
            Todos os produtos
          </DrawerLink>
          {index.batches.length > 0 && (
            <DrawerLink href="/pre-venda" strong>
              Pré-venda
            </DrawerLink>
          )}
          <DrawerLink href="/pedido" strong>
            O meu pedido
          </DrawerLink>
        </nav>
      </div>
    </div>
  );
}

function DrawerLink({
  href,
  strong,
  indent,
  children,
}: {
  href: string;
  strong?: boolean;
  indent?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={
        "py-2.5 pr-4 hover:bg-surface-container-low " +
        (indent ? "pl-10 " : "pl-6 ") +
        (strong
          ? "font-label-md text-label-md text-on-surface"
          : "font-body-md text-body-md text-on-surface-variant")
      }
    >
      {children}
    </Link>
  );
}
