import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PrintButton from "./PrintButton";
import { isAdmin } from "@/lib/admin-auth";
import { findByCode, verifyEditToken } from "@/lib/db/orders";
import { getSettingsSafe } from "@/lib/db/settings";
import { formatCVPhone } from "@/lib/phone";
import { SITE_NAME } from "@/lib/site";
import {
  formatCVE,
  formatDateTime,
  hasReceipt,
  orderSubtotal,
  orderTotal,
  receiptPaymentLabel,
} from "@/lib/types";

// The receipt for a paid order, laid out to print on one A4 page. Built from
// the order each time, so it exists exactly while the order is marked paid.
//
// It shows personal details, so it opens only with the order's token (the
// customer's link) or an admin session. Every refusal is the same 404: it
// never reveals whether an order code exists.

export const metadata: Metadata = {
  title: "Recibo",
  robots: { index: false, follow: false },
  referrer: "no-referrer", // the address carries the order's token
};

export default async function ReciboPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const [{ code }, { token }] = await Promise.all([params, searchParams]);
  const allowed =
    (await isAdmin()) || (typeof token === "string" && (await verifyEditToken(code, token)));
  if (!allowed) notFound();

  const [order, settings] = await Promise.all([findByCode(code), getSettingsSafe()]);
  if (!order || !hasReceipt(order)) notFound();

  const { contact } = settings;
  const method = receiptPaymentLabel(order);
  const shopLines = [
    contact.nif && "NIF: " + contact.nif,
    contact.email,
    contact.whatsapp && formatCVPhone(contact.whatsapp),
  ].filter(Boolean);

  return (
    <main className="max-w-[720px] mx-auto p-4 sm:py-8 print:p-0 print:max-w-none">
      <div className="flex justify-end mb-4 print:hidden">
        <PrintButton />
      </div>

      <article className="bg-white text-on-surface rounded-xl card-shadow p-5 sm:p-8 print:p-0 print:shadow-none text-[14px]">
        <header className="flex flex-wrap justify-between gap-4 border-b-2 border-primary pb-5">
          <div className="flex gap-3 items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.jpeg" alt="" width={56} height={56} className="rounded-lg" />
            <div>
              <div className="font-extrabold text-[17px] text-primary">{contact.legalName || SITE_NAME}</div>
              {shopLines.map((line) => (
                <div key={line} className="text-[12px] text-on-surface-variant">{line}</div>
              ))}
            </div>
          </div>
          <div className="sm:text-right">
            <h1 className="font-extrabold text-[22px] leading-tight">Recibo</h1>
            <div className="font-semibold">Pedido {order.code}</div>
          </div>
        </header>

        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-4 py-5">
          <div className="min-w-0">
            <dt className="text-[12px] text-on-surface-variant">Recebemos de</dt>
            <dd className="font-semibold break-words">{order.name || order.email || formatCVPhone(order.phone)}</dd>
            {order.club && <dd>{order.club}</dd>}
            {order.name && order.email && <dd className="break-words">{order.email}</dd>}
            {(order.name || order.email) && order.phone && <dd>{formatCVPhone(order.phone)}</dd>}
          </div>
          <div>
            <dt className="text-[12px] text-on-surface-variant">Pagamento confirmado em</dt>
            <dd className="font-semibold">{formatDateTime(order.paidAt)}</dd>
            {method && <dd>Forma de pagamento: {method}</dd>}
          </div>
        </dl>

        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-outline text-left text-[12px] text-on-surface-variant">
              <th className="py-2 font-semibold">Produto</th>
              <th className="py-2 pl-3 font-semibold text-right">Qtd.</th>
              <th className="py-2 pl-3 font-semibold text-right hidden sm:table-cell print:table-cell">Preço</th>
              <th className="py-2 pl-3 font-semibold text-right">Valor</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((it, i) => (
              <tr key={i} className="border-b border-outline-variant/60 align-top break-inside-avoid">
                <td className="py-2 break-words">{it.name ?? it.pinId}</td>
                <td className="py-2 pl-3 text-right">{it.qty}</td>
                <td className="py-2 pl-3 text-right whitespace-nowrap hidden sm:table-cell print:table-cell">
                  {formatCVE(it.price ?? 0)}
                </td>
                <td className="py-2 pl-3 text-right whitespace-nowrap">{formatCVE((it.price ?? 0) * it.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto mt-4 sm:w-72 print:w-72 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 break-inside-avoid">
          <dt className="text-on-surface-variant">Produtos</dt>
          <dd className="text-right">{formatCVE(orderSubtotal(order))}</dd>
          <dt className="text-on-surface-variant">Portes</dt>
          <dd className="text-right">
            {order.shippingPrice == null
              ? "a combinar (não incluídos)"
              : order.shippingPrice === 0
                ? "grátis"
                : formatCVE(order.shippingPrice)}
          </dd>
          <dt className="font-extrabold text-[17px] pt-2">Total pago</dt>
          <dd className="font-extrabold text-[17px] pt-2 text-right text-primary whitespace-nowrap">
            {formatCVE(orderTotal(order))}
          </dd>
        </dl>

        <p className="mt-8 pt-4 border-t border-outline-variant text-[12px] text-on-surface-variant">
          Este recibo comprova o pagamento do pedido. Não substitui a fatura.
        </p>
      </article>
    </main>
  );
}
