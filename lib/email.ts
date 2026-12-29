import "server-only";

// Order emails, sent over Gmail SMTP with an app password. Sending is
// fail-soft: callers get { ok } and this never throws, so a mail outage can
// never break an order.
//
// Every email is queued with after() by the route that made the change, so
// emails can never be triggered from outside — there is no public "send
// email" route.

import { after } from "next/server";
import nodemailer from "nodemailer";
import { getEditToken } from "./db/orders";
import { getSettingsSafe, type StoreSettings } from "./db/settings";
import { SITE_URL } from "./site";
import {
  formatCVE,
  formatDateTime,
  hasBankDetails,
  hasReceipt,
  isAwaitingPayment,
  isCustomerEditable,
  orderCount,
  orderStatusLabel,
  orderSubtotal,
  orderTotal,
  receiptHref,
  type Order,
  type OrderItem,
} from "./types";

// created   — the customer just placed it, and can still edit it
// updated   — the customer changed it themselves
// confirmed — the admin approved it; editing is now closed
// paid      — the admin recorded the transfer
// shipped   — sent, or ready to collect
// delivered — handed over
// cancelled — the admin cancelled it
// expired   — cancelled automatically: not paid within the payment window
export type OrderEvent =
  | "created"
  | "updated"
  | "confirmed"
  | "paid"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "expired";

const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD;
const ADMIN_NOTIFY_EMAIL = process.env.ADMIN_NOTIFY_EMAIL || GMAIL_USER;

function isConfigured(): boolean {
  return Boolean(GMAIL_USER && GMAIL_APP_PASSWORD);
}

let transport: nodemailer.Transporter | null = null;
function getTransport(): nodemailer.Transporter {
  if (transport) return transport;
  transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
  });
  return transport;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------------------
// Wording
// ---------------------------------------------------------------------------

function heading(order: Order, event: OrderEvent): string {
  switch (event) {
    case "created": return "Pedido recebido";
    case "updated": return "Pedido atualizado";
    case "confirmed": return "Pedido confirmado";
    case "paid": return "Pagamento recebido";
    case "shipped": return order.shippingMethod === "pickup" ? "Pedido pronto para levantar" : "Pedido enviado";
    case "delivered": return "Pedido entregue";
    case "cancelled": return "Pedido cancelado";
    case "expired": return "Pedido cancelado — prazo de pagamento";
  }
}

function intro(order: Order, event: OrderEvent): string {
  switch (event) {
    case "created":
      return "Recebemos o seu pedido e reservámos os produtos para si. Pode alterá-lo até nos enviar o pagamento.";
    case "updated":
      return "As suas alterações foram guardadas.";
    case "confirmed":
      return "O seu pedido foi confirmado e já não pode ser alterado online. Se precisar de mudar alguma coisa, fale connosco.";
    case "paid":
      return "Obrigado! Recebemos o seu pagamento. Avisamos quando o pedido seguir.";
    case "shipped":
      return order.shippingMethod === "pickup"
        ? "O seu pedido está pronto para levantar."
        : "O seu pedido seguiu para " + (order.island ?? "a sua ilha") + ".";
    case "delivered":
      return "O seu pedido foi entregue. Obrigado pela confiança!";
    case "cancelled":
      return "O seu pedido foi cancelado.";
    case "expired":
      return (
        "Não recebemos o pagamento dentro do prazo, por isso o pedido foi cancelado " +
        "e os produtos voltaram a ficar disponíveis. Se já pagou, ou se ainda quer " +
        "os produtos, responda a este e-mail."
      );
  }
}

// "(pré-venda: Campori 2027)" after a line filled from a pre-sale batch.
function lineNote(it: OrderItem): string {
  return it.source === "batch" ? " (pré-venda" + (it.batchName ? ": " + it.batchName : "") + ")" : "";
}

function orderLink(order: Order, token: string | null): string | null {
  if (!token) return null;
  return SITE_URL + "/pedido/" + encodeURIComponent(order.code) + "?token=" + token;
}

function shippingText(order: Order): string {
  if (order.shippingPrice === null || order.shippingPrice === undefined) return "a combinar";
  return order.shippingPrice === 0 ? "grátis" : formatCVE(order.shippingPrice);
}

// The payment block: what to pay, where, with which reference. Shown while the
// order is waiting for money and the customer has not already sent a proof.
function paymentLines(order: Order, settings: StoreSettings): string[] | null {
  if (!isAwaitingPayment(order) || order.proofUploadedAt) return null;
  const b = settings.bank;
  const lines: string[] = [];
  const amount =
    order.shippingPrice === null || order.shippingPrice === undefined
      ? formatCVE(orderSubtotal(order)) + " + portes (a combinar)"
      : formatCVE(orderTotal(order));
  lines.push("Valor a transferir: " + amount);
  lines.push("Referência / descritivo: " + order.code);
  if (hasBankDetails(b)) {
    if (b.bankName) lines.push("Banco: " + b.bankName);
    if (b.holder) lines.push("Titular: " + b.holder);
    if (b.nib) lines.push("NIB: " + b.nib);
    if (b.iban) lines.push("IBAN: " + b.iban);
    if (b.swift) lines.push("SWIFT: " + b.swift);
    if (b.instructions) lines.push(b.instructions);
  } else {
    lines.push("Vamos enviar-lhe os dados para a transferência em breve.");
  }
  if (order.paymentDueAt) {
    lines.push(
      "Pague até " + formatDateTime(order.paymentDueAt) + ". Sem pagamento até lá, o pedido é cancelado automaticamente."
    );
  }
  lines.push("Depois de pagar, envie o comprovativo na página do pedido.");
  return lines;
}

function deliveryLines(order: Order, settings: StoreSettings): string[] | null {
  if (!order.island && !order.shippingLabel) return null;
  const lines = [[order.shippingLabel, order.island].filter(Boolean).join(" — ")];
  if (order.address) lines.push(order.address);
  if (order.shippingMethod === "pickup" && settings.contact.pickupAddress) {
    lines.push("Levantamento: " + settings.contact.pickupAddress);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Building the message
// ---------------------------------------------------------------------------

const BOX =
  "margin:0 0 16px;padding:12px 14px;border-radius:10px;font-size:14px;line-height:1.5;";

function buildContent(order: Order, event: OrderEvent, token: string | null, settings: StoreSettings) {
  const title = heading(order, event);
  const subject = title + " — " + order.code;
  const count = orderCount(order);
  const link = orderLink(order, token);
  const editable = isCustomerEditable(order) && (event === "created" || event === "updated");
  const receipt = event === "paid" && token && hasReceipt(order) ? SITE_URL + receiptHref(order.code, token) : null;
  const payment = paymentLines(order, settings);
  const delivery = deliveryLines(order, settings);
  const buttonLabel = editable ? "Ver ou alterar o meu pedido" : "Ver o meu pedido";

  // Plain-text version (fallback for clients that do not render HTML).
  const text = [
    title,
    "",
    intro(order, event),
    ...(payment ? ["", "PAGAMENTO POR TRANSFERÊNCIA", ...payment] : []),
    "",
    "Código do pedido: " + order.code + " (" + orderStatusLabel(order) + ")",
    "",
    "Itens (" + count + "):",
    ...order.items.map(
      (it) => "- " + (it.name ?? it.pinId) + lineNote(it) + " x " + it.qty + " = " + formatCVE((it.price ?? 0) * it.qty)
    ),
    "",
    "Portes: " + shippingText(order),
    "Total: " + formatCVE(orderTotal(order)) + (order.shippingPrice == null ? " + portes" : ""),
    ...(delivery ? ["", "Entrega:", ...delivery] : []),
    ...(receipt ? ["", "Ver o recibo: " + receipt] : []),
    ...(link ? ["", buttonLabel + ": " + link] : []),
    "",
    "Mundo de Emblemas",
  ].join("\n");

  const rows = order.items
    .map(
      (it) =>
        '<tr><td style="padding:8px 0;border-bottom:1px solid #eee;color:#1a1c1d;">' +
        escapeHtml(it.name ?? it.pinId) +
        (lineNote(it) ? '<span style="color:#7a5b00;">' + escapeHtml(lineNote(it)) + "</span>" : "") +
        '<span style="color:#777;"> x ' +
        it.qty +
        "</span></td>" +
        '<td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;color:#1a1c1d;white-space:nowrap;">' +
        formatCVE((it.price ?? 0) * it.qty) +
        "</td></tr>"
    )
    .join("");

  const lines = (list: string[]) => list.map((l) => escapeHtml(l)).join("<br>");

  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1c1d;">' +
    '<div style="text-align:center;margin-bottom:16px;">' +
    '<div style="font-size:22px;font-weight:800;color:#002D72;">Mundo de Emblemas</div></div>' +
    '<h2 style="margin:0 0 4px;font-size:20px;">' + escapeHtml(title) + "</h2>" +
    '<p style="margin:0 0 16px;color:#555;">' + escapeHtml(intro(order, event)) + "</p>" +
    (payment
      ? '<div style="' + BOX + 'background:#fff6dc;color:#3d2e00;">' +
        '<div style="font-weight:800;margin-bottom:4px;">Pagamento por transferência</div>' +
        lines(payment) +
        "</div>"
      : "") +
    '<div style="background:#eef3ff;border:1px dashed #002D72;border-radius:12px;padding:14px;text-align:center;margin-bottom:16px;">' +
    '<div style="font-size:11px;letter-spacing:0.05em;text-transform:uppercase;color:#777;">Código do pedido</div>' +
    '<div style="font-size:24px;font-weight:800;color:#002D72;letter-spacing:0.05em;">' + escapeHtml(order.code) + "</div>" +
    '<div style="font-size:12px;color:#555;margin-top:2px;">' + escapeHtml(orderStatusLabel(order)) + "</div></div>" +
    '<table style="width:100%;border-collapse:collapse;font-size:14px;">' +
    rows +
    '<tr><td style="padding:8px 0;color:#555;">Portes</td>' +
    '<td style="padding:8px 0;text-align:right;color:#555;">' + escapeHtml(shippingText(order)) + "</td></tr>" +
    '<tr><td style="padding:8px 0 0;font-weight:800;">Total (' + count + " itens)</td>" +
    '<td style="padding:8px 0 0;text-align:right;font-weight:800;color:#002D72;">' +
    formatCVE(orderTotal(order)) + (order.shippingPrice == null ? " + portes" : "") +
    "</td></tr></table>" +
    (delivery
      ? '<div style="' + BOX + 'margin-top:16px;background:#f3f3f5;">' +
        '<div style="font-weight:800;margin-bottom:4px;">Entrega</div>' +
        lines(delivery) +
        "</div>"
      : "") +
    (link
      ? '<div style="text-align:center;margin:24px 0;">' +
        '<a href="' + link + '" style="display:inline-block;background:#002D72;color:#ffffff;text-decoration:none;' +
        'padding:14px 28px;border-radius:12px;font-weight:700;font-size:15px;">' +
        escapeHtml(buttonLabel) + "</a></div>"
      : "") +
    (receipt
      ? '<p style="text-align:center;margin:0 0 16px;"><a href="' + receipt +
        '" style="color:#002D72;font-weight:700;">Ver o recibo</a></p>'
      : "") +
    "</div>";

  return { subject, text, html };
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

async function send(message: {
  to: string;
  bcc?: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: boolean; skipped?: boolean }> {
  if (!isConfigured()) {
    console.warn("[email] GMAIL_USER / GMAIL_APP_PASSWORD not set — skipping email.");
    return { ok: false, skipped: true };
  }
  try {
    await getTransport().sendMail({ from: '"Mundo de Emblemas" <' + GMAIL_USER + ">", ...message });
    return { ok: true };
  } catch (err) {
    console.error("[email] Failed to send email", err);
    return { ok: false };
  }
}

// Sends to the customer (order.email) with a copy bcc'd to the admin.
// Returns { ok } and never throws.
export async function sendOrderEmail(
  order: Order,
  event: OrderEvent,
  token: string | null = null,
  settings?: StoreSettings
): Promise<{ ok: boolean; skipped?: boolean }> {
  if (!order.email) return { ok: false, skipped: true }; // taken by phone, no address
  try {
    const content = buildContent(order, event, token, settings ?? (await getSettingsSafe()));
    return send({
      to: order.email,
      bcc: ADMIN_NOTIFY_EMAIL && ADMIN_NOTIFY_EMAIL !== order.email ? ADMIN_NOTIFY_EMAIL : undefined,
      ...content,
    });
  } catch (err) {
    console.error("[email] could not build order email", err);
    return { ok: false };
  }
}

// Queue the email for an order change, to go out once the response has been
// sent.
export function emailOrderAfterResponse(order: Order, event: OrderEvent): void {
  after(async () => {
    try {
      // The token turns the email into a one-click way back into the order.
      const token = await getEditToken(order.code);
      await sendOrderEmail(order, event, token);
    } catch (err) {
      console.error("[email] could not queue order email", err);
    }
  });
}

// A plain message to the admin (stock alerts). Returns { ok }, never throws.
export async function sendAdminEmail(subject: string, lines: string[]): Promise<{ ok: boolean }> {
  if (!ADMIN_NOTIFY_EMAIL) return { ok: false };
  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;">' +
    '<h2 style="margin:0 0 12px;">' + escapeHtml(subject) + "</h2>" +
    lines.map((l) => (l ? '<p style="margin:4px 0;">' + escapeHtml(l) + "</p>" : "<br>")).join("") +
    "</div>";
  return send({ to: ADMIN_NOTIFY_EMAIL, subject, text: lines.join("\n"), html });
}

// Tells the admin a customer sent a proof of transfer, so it gets checked.
export function emailProofReceivedAfterResponse(order: Order): void {
  if (!ADMIN_NOTIFY_EMAIL) return;
  after(async () => {
    const subject = "Comprovativo recebido — " + order.code;
    const summary =
      (order.name ? order.name + " · " : "") + order.email + " · " + formatCVE(orderTotal(order)) +
      (order.shippingPrice == null ? " + portes" : "");
    const text = [
      subject,
      "",
      summary,
      "",
      "Veja o comprovativo e marque o pedido como pago em " + SITE_URL + "/admin",
    ].join("\n");
    const html =
      '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;">' +
      '<h2 style="margin:0 0 8px;">' + escapeHtml(subject) + "</h2>" +
      '<p style="color:#555;">' + escapeHtml(summary) + "</p>" +
      '<p><a href="' + SITE_URL + '/admin">Abrir o painel</a> para ver o comprovativo e marcar como pago.</p></div>';
    await send({ to: ADMIN_NOTIFY_EMAIL, subject, text, html });
  });
}

// "Here are your orders": the links for every order placed with this email,
// sent when someone looks an order up with only one of email/phone. The links
// only ever go to the address on the order, never to the person asking.
export function emailOrderLinksAfterResponse(email: string, orders: Order[]): void {
  if (orders.length === 0) return;
  after(async () => {
    try {
      const withLinks = await Promise.all(
        orders.map(async (o) => ({ order: o, link: orderLink(o, await getEditToken(o.code)) }))
      );
      const subject = orders.length === 1 ? "O seu pedido " + orders[0].code : "Os seus pedidos";
      const text = [
        subject,
        "",
        "Pediu o acesso aos seus pedidos na Mundo de Emblemas. Abra-os aqui:",
        "",
        ...withLinks.map(
          ({ order, link }) => order.code + " (" + orderStatusLabel(order) + ", " + formatCVE(orderTotal(order)) + "): " + (link ?? "")
        ),
        "",
        "Se não foi você, pode ignorar este e-mail.",
      ].join("\n");
      const html =
        '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1c1d;">' +
        '<div style="font-size:22px;font-weight:800;color:#002D72;margin-bottom:12px;">Mundo de Emblemas</div>' +
        '<h2 style="margin:0 0 8px;">' + escapeHtml(subject) + "</h2>" +
        '<p style="color:#555;">Pediu o acesso aos seus pedidos. Abra-os aqui:</p>' +
        withLinks
          .map(
            ({ order, link }) =>
              '<p style="margin:8px 0;"><a href="' + (link ?? SITE_URL) + '" style="color:#002D72;font-weight:700;">' +
              escapeHtml(order.code) + "</a> · " + escapeHtml(orderStatusLabel(order)) + " · " +
              formatCVE(orderTotal(order)) + "</p>"
          )
          .join("") +
        '<p style="color:#777;font-size:12px;margin-top:16px;">Se não foi você, pode ignorar este e-mail.</p></div>';
      await send({ to: email, subject, text, html });
    } catch (err) {
      console.error("[email] could not send order links", err);
    }
  });
}
