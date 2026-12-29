import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { refreshStorefront } from "@/lib/db/catalog-index";
import { getSettings, saveSettings, type StoreSettings } from "@/lib/db/settings";
import { listShippingOptions, replaceShippingOptions, type ShippingInput } from "@/lib/db/shipping";
import { MAX_ANNOUNCEMENTS, MAX_ANNOUNCEMENT_LENGTH } from "@/lib/marketing";
import {
  HELP_PAGES,
  HOME_SECTION_KINDS,
  ISLANDS,
  MAX_BANNERS,
  MAX_HOME_SECTIONS,
  MAX_SECTION_ITEMS,
  type BankDetails,
  type BannerSlide,
  type ContactDetails,
  type HomeSection,
  type HomeSettings,
  type PagesContent,
} from "@/lib/types";

// GET /api/admin/settings — everything: bank, contact, home, banners, pages, shipping
// PUT /api/admin/settings — save any of those keys; the ones left out are kept,
//                           so each admin screen sends only its own part.

type Parsed<T> = { value: T } | { error: string };

function text(value: unknown, max = 200): string | undefined {
  const s = String(value ?? "").trim();
  return s ? s.slice(0, max) : undefined;
}

// Links shown in the footer must be web links, nothing else.
function url(value: unknown): string | undefined {
  const s = text(value, 300);
  return s && /^https?:\/\//i.test(s) ? s : undefined;
}

function parseBank(b: Record<string, unknown>): BankDetails {
  return {
    bankName: text(b.bankName),
    holder: text(b.holder),
    nib: text(b.nib, 60),
    iban: text(b.iban, 60),
    swift: text(b.swift, 30),
    instructions: text(b.instructions, 500),
  };
}

function parseContact(c: Record<string, unknown>): ContactDetails {
  return {
    whatsapp: text(c.whatsapp, 30),
    email: text(c.email, 120),
    pickupAddress: text(c.pickupAddress, 300),
    instagram: url(c.instagram),
    facebook: url(c.facebook),
    legalName: text(c.legalName, 120),
    nif: text(c.nif, 30),
  };
}

function parseShipping(raw: unknown): Parsed<(ShippingInput & { id?: string })[]> {
  const list = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
  const out: (ShippingInput & { id?: string })[] = [];
  for (const o of list.slice(0, 200)) {
    const island = String(o.island ?? "");
    if (!(ISLANDS as readonly string[]).includes(island)) return { error: "Ilha inválida: " + island };
    const method = o.method === "pickup" ? "pickup" : "delivery";
    const price = o.price === null || o.price === "" || o.price === undefined ? null : Math.round(Number(o.price));
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      return { error: "Preço de envio inválido (" + island + ")." };
    }
    out.push({
      id: typeof o.id === "string" && o.id ? o.id : undefined,
      island,
      method,
      label: text(o.label, 120) ?? (method === "pickup" ? "Levantamento" : "Entrega ao domicílio"),
      price,
      note: text(o.note, 120) ?? null,
      active: o.active !== false,
      sortOrder: 0,
    });
  }
  return { value: out };
}

function parseHome(h: Record<string, unknown>): Parsed<HomeSettings> {
  const heroImage = text(h.heroImage, 500);
  if (heroImage && !/^https:\/\//i.test(heroImage) && !heroImage.startsWith("/")) {
    return { error: "Imagem do destaque inválida." };
  }
  const home: HomeSettings = {
    heroTitle: text(h.heroTitle, 120),
    heroText: text(h.heroText, 300),
    // An array (even empty) = the admin's own; absent = the defaults.
    announcements: Array.isArray(h.announcements)
      ? (h.announcements as unknown[])
          .map((a) => String(a ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_ANNOUNCEMENT_LENGTH))
          .filter(Boolean)
          .slice(0, MAX_ANNOUNCEMENTS)
      : undefined,
    heroImage,
  };
  // null/absent = automatic layout; an array (even empty) = the admin's own.
  if (Array.isArray(h.sections)) {
    const sections: HomeSection[] = [];
    for (const raw of (h.sections as Record<string, unknown>[]).slice(0, MAX_HOME_SECTIONS)) {
      const kind = raw.kind as HomeSection["kind"];
      if (!HOME_SECTION_KINDS.some((k) => k.value === kind)) return { error: "Tipo de secção inválido." };
      const limit = Math.min(MAX_SECTION_ITEMS, Math.max(1, Math.floor(Number(raw.limit)) || 6));
      const section: HomeSection = {
        id: text(raw.id, 40) ?? Math.random().toString(36).slice(2, 10),
        kind,
        title: text(raw.title, 80),
        limit,
      };
      if (kind === "club" || kind === "category") {
        const ref = text(raw.ref, 80);
        if (!ref) return { error: "Escolha o clube ou a categoria de cada secção." };
        section.ref = ref;
      }
      if (kind === "products") {
        section.productIds = Array.isArray(raw.productIds)
          ? Array.from(new Set((raw.productIds as unknown[]).filter((v): v is string => typeof v === "string"))).slice(0, 30)
          : [];
      }
      sections.push(section);
    }
    home.sections = sections;
  }
  return { value: home };
}

function parseBanners(raw: unknown): Parsed<BannerSlide[]> {
  if (!Array.isArray(raw)) return { error: "Lista de banners inválida." };
  if (raw.length > MAX_BANNERS) return { error: "No máximo " + MAX_BANNERS + " banners." };
  const out: BannerSlide[] = [];
  for (const [i, b] of (raw as (Record<string, unknown> | null)[]).entries()) {
    const image = text(b?.image, 500);
    if (!image || !(/^https?:\/\//i.test(image) || /^\/(?![/\\])/.test(image))) {
      return { error: "Imagem inválida no banner " + (i + 1) + "." };
    }
    const alt = text(b?.alt, 200);
    if (!alt) return { error: "Escreva a descrição do banner " + (i + 1) + "." };
    // A page of the shop ("/…", not "//other-site") or a web link.
    const href = text(b?.href, 300);
    if (href && !/^(https?:\/\/|\/(?![/\\]))/i.test(href)) {
      return { error: "Endereço inválido no banner " + (i + 1) + ": comece por / ou https://" };
    }
    out.push({ id: text(b?.id, 40) ?? crypto.randomUUID(), image, alt, href, active: b?.active !== false });
  }
  return { value: out };
}

// The admin templates mark what only the shop can say with [square brackets].
// A page still holding one is refused, so a half-filled policy never goes live.
const PLACEHOLDER = /\[[^\]\n]{3,}\]/;

function parsePages(p: Record<string, unknown>): Parsed<PagesContent> {
  const pages: PagesContent = {};
  for (const { key, title } of HELP_PAGES) {
    const value = String(p[key] ?? "").replace(/\r\n/g, "\n").trim();
    if (!value) continue;
    const gap = PLACEHOLDER.exec(value);
    if (gap) {
      return { error: "“" + title + "” ainda tem texto por preencher: " + gap[0] };
    }
    pages[key] = value.slice(0, 20000);
  }
  return { value: pages };
}

export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  try {
    const [settings, shipping] = await Promise.all([getSettings(), listShippingOptions()]);
    return NextResponse.json({ ...settings, shipping });
  } catch (err) {
    console.error("[api/admin/settings] load failed", err);
    return NextResponse.json({ error: "Não foi possível carregar as definições." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }

  const patch: Partial<StoreSettings> = {};
  if (body.bank !== undefined) patch.bank = parseBank((body.bank ?? {}) as Record<string, unknown>);
  if (body.contact !== undefined) patch.contact = parseContact((body.contact ?? {}) as Record<string, unknown>);
  if (body.inventory !== undefined) {
    const inv = (body.inventory ?? {}) as Record<string, unknown>;
    const low = Math.floor(Number(inv.lowStockDefault));
    const cover = Math.floor(Number(inv.coverDays));
    if (!Number.isFinite(low) || low < 0 || low > 10000 || !Number.isFinite(cover) || cover < 7 || cover > 365) {
      return NextResponse.json({ error: "Valores de stock inválidos (alerta ≥ 0, cobertura entre 7 e 365 dias)." }, { status: 400 });
    }
    patch.inventory = { lowStockDefault: low, coverDays: cover };
  }
  if (body.pages !== undefined) {
    const pages = parsePages((body.pages ?? {}) as Record<string, unknown>);
    if ("error" in pages) return NextResponse.json({ error: pages.error }, { status: 400 });
    patch.pages = pages.value;
  }
  if (body.home !== undefined) {
    const home = parseHome((body.home ?? {}) as Record<string, unknown>);
    if ("error" in home) return NextResponse.json({ error: home.error }, { status: 400 });
    patch.home = home.value;
  }
  if (body.banners !== undefined) {
    const banners = parseBanners(body.banners);
    if ("error" in banners) return NextResponse.json({ error: banners.error }, { status: 400 });
    patch.banners = banners.value;
  }
  let shipping: (ShippingInput & { id?: string })[] | undefined;
  if (body.shipping !== undefined) {
    const parsed = parseShipping(body.shipping);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    shipping = parsed.value;
  }

  try {
    const [saved, options] = await Promise.all([
      saveSettings(patch),
      shipping ? replaceShippingOptions(shipping) : listShippingOptions(),
    ]);
    refreshStorefront(); // footer, WhatsApp, home page and help pages read these
    return NextResponse.json({ ...saved, shipping: options });
  } catch (err) {
    console.error("[api/admin/settings] save failed", err);
    return NextResponse.json({ error: "Não foi possível guardar as definições." }, { status: 500 });
  }
}
