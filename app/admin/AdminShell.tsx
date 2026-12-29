"use client";

// The admin frame: a sidebar on a computer, a top bar with a menu drawer on a
// phone. Sections are grouped the way the work is (selling, stock, catalog,
// the online shop), each with its own URL, so refresh and the back button
// work. The counters show what needs attention: orders to confirm, proofs
// to check, products low on stock.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

interface Summary {
  pendingOrders: number;
  awaitingPayment: number;
  proofsToCheck: number;
  toShip: number;
  lowStock: number;
}

type NavItem = { href: string; label: string; icon: string; badge?: (s: Summary) => number; badgeTone?: "warn" | "info" };

const NAV: { title?: string; items: NavItem[] }[] = [
  { items: [{ href: "/admin", label: "Painel", icon: "space_dashboard" }] },
  {
    title: "Vendas",
    items: [
      { href: "/admin/pedidos", label: "Pedidos", icon: "receipt_long", badge: (s) => s.pendingOrders + s.proofsToCheck, badgeTone: "info" },
      { href: "/admin/pedidos/novo", label: "Novo pedido", icon: "add_shopping_cart" },
    ],
  },
  {
    title: "Stock",
    items: [
      { href: "/admin/stock", label: "Stock e alertas", icon: "inventory", badge: (s) => s.lowStock, badgeTone: "warn" },
      { href: "/admin/compras", label: "Compras", icon: "local_shipping" },
      { href: "/admin/pre-vendas", label: "Pré-vendas", icon: "schedule" },
    ],
  },
  {
    title: "Catálogo",
    items: [
      { href: "/admin/produtos", label: "Produtos", icon: "inventory_2" },
      { href: "/admin/categorias", label: "Categorias", icon: "account_tree" },
      { href: "/admin/clubes", label: "Clubes", icon: "groups" },
    ],
  },
  {
    title: "Loja online",
    items: [
      { href: "/admin/montra", label: "Montra", icon: "web" },
      { href: "/admin/banners", label: "Banners", icon: "view_carousel" },
      { href: "/admin/paginas", label: "Páginas", icon: "article" },
      { href: "/admin/definicoes", label: "Definições", icon: "settings" },
    ],
  },
];

const ALL = NAV.flatMap((g) => g.items);

// The most specific match, so /admin/pedidos/novo is not also "Pedidos".
function activeHref(pathname: string): string {
  return (
    ALL.map((i) => i.href)
      .filter((h) => pathname === h || pathname.startsWith(h + "/"))
      .sort((a, b) => b.length - a.length)[0] ?? "/admin"
  );
}

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/admin";
  const [menuOpen, setMenuOpen] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);

  const refresh = useCallback(() => {
    fetch("/api/admin/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => s && setSummary(s))
      .catch(() => {});
  }, []);

  // Recount whenever the admin moves between sections.
  useEffect(() => {
    refresh();
    setMenuOpen(false);
  }, [pathname, refresh]);

  async function logout() {
    await fetch("/api/admin/login", { method: "DELETE" });
    window.location.href = "/admin";
  }

  const current = activeHref(pathname);

  const nav = (
    <nav aria-label="Administração" className="flex flex-col gap-3 p-3">
      {NAV.map((group, gi) => (
        <div key={gi} className="flex flex-col gap-0.5">
          {group.title && (
            <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-on-surface-variant/80">
              {group.title}
            </div>
          )}
          {group.items.map((item) => {
            const active = item.href === current;
            const count = summary && item.badge ? item.badge(summary) : 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-semibold transition",
                  active ? "bg-primary text-white" : "text-on-surface hover:bg-surface-container-low"
                )}
              >
                <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                <span className="flex-1">{item.label}</span>
                {count > 0 && (
                  <span
                    className={cx(
                      "min-w-[22px] h-[22px] px-1.5 rounded-full grid place-items-center text-[11px] font-bold",
                      active
                        ? "bg-white text-primary"
                        : item.badgeTone === "warn"
                          ? "bg-secondary-container text-on-secondary-container"
                          : "bg-tertiary-container text-white"
                    )}
                  >
                    {count}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const footer = (
    <div className="p-3 border-t border-outline-variant/50 flex flex-col gap-0.5">
      <a
        href="/"
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-semibold text-on-surface hover:bg-surface-container-low"
      >
        <span className="material-symbols-outlined text-[20px]">open_in_new</span>
        Ver a loja
      </a>
      <button
        type="button"
        onClick={logout}
        className="flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-semibold text-on-surface-variant hover:bg-surface-container-low text-left"
      >
        <span className="material-symbols-outlined text-[20px]">logout</span>
        Sair
      </button>
    </div>
  );

  const brand = (
    <Link href="/admin" className="flex items-center gap-2.5 min-w-0">
      <img src="/logo.jpeg" alt="" className="w-9 h-9 rounded-xl object-cover flex-none" />
      <span className="min-w-0">
        <span className="block text-[15px] font-extrabold text-on-surface leading-tight truncate">Mundo de Emblemas</span>
        <span className="block text-[11px] text-on-surface-variant leading-tight">Administração</span>
      </span>
    </Link>
  );

  return (
    <div className="min-h-[100dvh] bg-[#f4f5f8] text-on-surface">
      {/* Computer: fixed sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-64 bg-white border-r border-outline-variant/50 flex-col z-30">
        <div className="px-4 py-4 border-b border-outline-variant/50">{brand}</div>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        {footer}
      </aside>

      {/* Phone: top bar */}
      <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-outline-variant/50 flex items-center gap-2 px-2 py-2">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Abrir menu"
          className="w-11 h-11 grid place-items-center rounded-xl hover:bg-surface-container-low relative"
        >
          <span className="material-symbols-outlined">menu</span>
          {summary && summary.pendingOrders + summary.proofsToCheck + summary.lowStock > 0 && (
            <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-tertiary-container" aria-hidden />
          )}
        </button>
        {/* The page says where you are; the bar says whose admin this is. */}
        <div className="flex-1 min-w-0">{brand}</div>
        <Link
          href="/admin/pedidos/novo"
          aria-label="Novo pedido"
          className="w-11 h-11 grid place-items-center rounded-xl text-primary hover:bg-primary-container/40"
        >
          <span className="material-symbols-outlined">add_shopping_cart</span>
        </Link>
      </header>

      {/* Phone: menu drawer */}
      {menuOpen && (
        <div className="lg:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} className="absolute inset-0 bg-black/40" />
          <div className="absolute inset-y-0 left-0 w-[86%] max-w-xs bg-white flex flex-col shadow-2xl">
            <div className="flex items-center gap-2 px-3 py-3 border-b border-outline-variant/50">
              <div className="flex-1 min-w-0">{brand}</div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Fechar menu"
                autoFocus
                className="w-10 h-10 grid place-items-center rounded-xl hover:bg-surface-container-low"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{nav}</div>
            {footer}
          </div>
        </div>
      )}

      <main className="lg:pl-64">
        <div className="max-w-6xl mx-auto px-4 lg:px-8 py-5 lg:py-8 pb-28">{children}</div>
      </main>
    </div>
  );
}
