import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { getSettings, saveSettings } from "@/lib/db/settings";
import { listShippingOptions, replaceShippingOptions, type ShippingInput } from "@/lib/db/shipping";
import { ISLANDS, type BankDetails, type ContactDetails } from "@/lib/types";

// GET /api/admin/settings — bank details, contact, and every shipping option
// PUT /api/admin/settings — save all three (the screen edits them together)

function text(value: unknown, max = 200): string | undefined {
  const s = String(value ?? "").trim();
  return s ? s.slice(0, max) : undefined;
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

  const b = (body.bank ?? {}) as Record<string, unknown>;
  const bank: BankDetails = {
    bankName: text(b.bankName),
    holder: text(b.holder),
    nib: text(b.nib, 60),
    iban: text(b.iban, 60),
    swift: text(b.swift, 30),
    instructions: text(b.instructions, 500),
  };
  const c = (body.contact ?? {}) as Record<string, unknown>;
  const contact: ContactDetails = {
    whatsapp: text(c.whatsapp, 30),
    email: text(c.email, 120),
    pickupAddress: text(c.pickupAddress, 300),
  };

  const rawOptions = Array.isArray(body.shipping) ? (body.shipping as Record<string, unknown>[]) : [];
  const shipping: (ShippingInput & { id?: string })[] = [];
  for (const o of rawOptions.slice(0, 200)) {
    const island = String(o.island ?? "");
    if (!(ISLANDS as readonly string[]).includes(island)) {
      return NextResponse.json({ error: "Ilha inválida: " + island }, { status: 400 });
    }
    const method = o.method === "pickup" ? "pickup" : "delivery";
    const label = text(o.label, 120) ?? (method === "pickup" ? "Levantamento" : "Entrega ao domicílio");
    const price = o.price === null || o.price === "" || o.price === undefined ? null : Math.round(Number(o.price));
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      return NextResponse.json({ error: "Preço de envio inválido (" + island + ")." }, { status: 400 });
    }
    shipping.push({
      id: typeof o.id === "string" && o.id ? o.id : undefined,
      island,
      method,
      label,
      price,
      note: text(o.note, 120) ?? null,
      active: o.active !== false,
      sortOrder: 0,
    });
  }

  try {
    const [saved, options] = await Promise.all([saveSettings({ bank, contact }), replaceShippingOptions(shipping)]);
    return NextResponse.json({ ...saved, shipping: options });
  } catch (err) {
    console.error("[api/admin/settings] save failed", err);
    return NextResponse.json({ error: "Não foi possível guardar as definições." }, { status: 500 });
  }
}
