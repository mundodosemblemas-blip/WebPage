"use client";

// How to pay an order: the amount, the reference to write on the transfer, the
// shop's bank details (each with a copy button — these get typed into a
// banking app on a phone), and the deadline. Until the admin fills the bank
// details in, it says they will be sent.

import { useState } from "react";
import {
  formatCVE,
  formatDateTime,
  hasBankDetails,
  orderSubtotal,
  orderTotal,
  type BankDetails,
  type Order,
} from "@/lib/types";

export default function PaymentInstructions({ order, bank }: { order: Order; bank: BankDetails }) {
  const shippingKnown = order.shippingPrice !== null && order.shippingPrice !== undefined;
  const amount = shippingKnown ? formatCVE(orderTotal(order)) : formatCVE(orderSubtotal(order)) + " + portes";

  return (
    <section className="bg-secondary-fixed/40 border border-secondary-fixed-dim/60 rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <span className="material-symbols-outlined text-secondary">account_balance</span>
        <h2 className="font-headline-md text-headline-md text-on-surface">Pagamento por transferência</h2>
      </div>

      <dl className="flex flex-col gap-1.5">
        <Row label="Valor" value={amount} copy={shippingKnown ? String(orderTotal(order)) : undefined} strong />
        <Row label="Referência" value={order.code} copy={order.code} strong />
        {hasBankDetails(bank) ? (
          <>
            {bank.bankName && <Row label="Banco" value={bank.bankName} />}
            {bank.holder && <Row label="Titular" value={bank.holder} />}
            {bank.nib && <Row label="NIB" value={bank.nib} copy={bank.nib.replace(/\s+/g, "")} />}
            {bank.iban && <Row label="IBAN" value={bank.iban} copy={bank.iban.replace(/\s+/g, "")} />}
            {bank.swift && <Row label="SWIFT" value={bank.swift} copy={bank.swift} />}
          </>
        ) : (
          <p className="font-body-md text-body-md text-on-surface-variant">
            Vamos enviar-lhe os dados para a transferência por e-mail em breve.
          </p>
        )}
      </dl>

      {!shippingKnown && (
        <p className="font-label-sm text-label-sm text-on-surface-variant">
          Os portes para {order.island ?? "a sua ilha"} são combinados connosco: confirmamos o
          valor final antes de pagar.
        </p>
      )}
      {bank.instructions && (
        <p className="font-body-md text-body-md text-on-surface whitespace-pre-line">{bank.instructions}</p>
      )}
      <p className="font-label-sm text-label-sm text-on-surface-variant">
        Escreva a referência <strong>{order.code}</strong> no descritivo da transferência.
        {order.paymentDueAt && (
          <>
            {" "}
            Pague até <strong>{formatDateTime(order.paymentDueAt)}</strong>; sem pagamento até
            lá, o pedido é cancelado automaticamente.
          </>
        )}
      </p>
    </section>
  );
}

function Row({
  label,
  value,
  copy,
  strong,
}: {
  label: string;
  value: string;
  copy?: string;
  strong?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-3 font-body-md text-body-md">
      <dt className="text-on-surface-variant w-24 flex-none">{label}</dt>
      <dd className={"flex-1 min-w-0 break-all text-on-surface " + (strong ? "font-semibold" : "")}>{value}</dd>
      {copy && (
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(copy);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              // Clipboard blocked: the value is on screen to copy by hand.
            }
          }}
          aria-label={"Copiar " + label}
          className="flex items-center gap-1 text-primary font-label-sm text-label-sm px-2 py-1 rounded-lg hover:bg-surface-container-lowest flex-none"
        >
          <span className="material-symbols-outlined text-[16px]">{copied ? "check" : "content_copy"}</span>
          {copied ? "Copiado" : "Copiar"}
        </button>
      )}
    </div>
  );
}
