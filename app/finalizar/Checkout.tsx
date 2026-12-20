"use client";

// Checkout: contact details, delivery, then place the order. Payment is by
// bank transfer, so the confirmation screen shows the bank details straight
// away and links to the order page, where the proof of transfer is sent.
//
// The cart is sent as ids and quantities only — the server resolves the real
// names, prices and shipping cost, so nothing here needs to be trusted.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PaymentInstructions from "../components/PaymentInstructions";
import StoreHeader from "../components/StoreHeader";
import { useCart } from "@/lib/cart";
import { CV_PHONE_PLACEHOLDER, isValidCVPhone } from "@/lib/phone";
import {
  FALLBACK_IMAGE,
  ISLANDS,
  formatCVE,
  type BankDetails,
  type Order,
  type ShippingOption,
} from "@/lib/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Checkout({
  shippingOptions,
  bank,
  pickupAddress,
}: {
  shippingOptions: ShippingOption[]; // active options, every island
  bank: BankDetails;
  pickupAddress: string | null;
}) {
  const router = useRouter();
  const { lines, ready, count, total, clear, setQty } = useCart();

  const [name, setName] = useState("");
  const [club, setClub] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [island, setIsland] = useState("");
  const [optionId, setOptionId] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [placed, setPlaced] = useState<{ order: Order; token: string | null } | null>(null);
  // A line the server could not fill: what is left of it, to offer a fix.
  const [stockIssue, setStockIssue] = useState<{
    productId: string;
    available: number;
    message: string;
  } | null>(null);

  // An empty cart has nothing to check out. Skipped once the order is placed,
  // since clearing the cart is exactly what success does.
  useEffect(() => {
    if (ready && lines.length === 0 && !placed) router.replace("/carrinho");
  }, [ready, lines.length, placed, router]);

  // The options for the chosen island. With none set up, shipping is agreed
  // with the shop after the order.
  const islandOptions = useMemo(
    () => shippingOptions.filter((o) => o.island === island),
    [shippingOptions, island]
  );
  const option = islandOptions.find((o) => o.id === optionId) ?? null;
  const needsAddress = option ? option.method === "delivery" : island !== "";
  const shippingPrice = option ? option.price : null;
  const grandTotal = total + (shippingPrice ?? 0);

  function chooseIsland(value: string) {
    setIsland(value);
    // Preselect when there is only one way to get it there.
    const opts = shippingOptions.filter((o) => o.island === value);
    setOptionId(opts.length === 1 ? opts[0].id : "");
  }

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!EMAIL_RE.test(email.trim())) e.email = "E-mail inválido.";
    if (!isValidCVPhone(phone))
      e.phone = "Número inválido. Use um número de Cabo Verde (7 dígitos).";
    if (!island) e.island = "Escolha a ilha.";
    else if (islandOptions.length > 0 && !option) e.option = "Escolha como quer receber o pedido.";
    if (option?.method === "delivery" && !address.trim()) e.address = "Indique a morada de entrega.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (submitting || !validate()) return;
    setSubmitting(true);
    setErrors({});
    setStockIssue(null);

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          phone: phone.trim(),
          name: name.trim(),
          club: club.trim(),
          island,
          shippingOptionId: optionId,
          address: address.trim(),
          notes: notes.trim(),
          items: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
        }),
      });
      const data = await res.json();

      // They already have an order waiting for confirmation — send them to it
      // instead of creating a second one.
      if (res.status === 409 && data.error === "pending-order-exists") {
        const params = new URLSearchParams({
          email: email.trim(),
          phone: phone.trim(),
        });
        router.push("/pedido?" + params.toString());
        return;
      }

      // Someone bought the last units first. Nothing was ordered.
      if (res.status === 409 && data.error === "insufficient") {
        setStockIssue({
          productId: data.productId,
          available: Number(data.available) || 0,
          message: data.message ?? "Um dos produtos já não tem stock suficiente.",
        });
        return;
      }

      if (!res.ok) {
        setErrors({ submit: data.error ?? "Não foi possível enviar o pedido." });
        return;
      }

      setPlaced({ order: data.order, token: data.token ?? null });
      clear();
    } catch (err) {
      console.error("Falha ao enviar o pedido", err);
      setErrors({ submit: "Falha de ligação. Tente novamente." });
    } finally {
      setSubmitting(false);
    }
  }

  /* ---------- Order placed ---------- */
  if (placed) {
    const order = placed.order;
    const orderHref =
      "/pedido/" + encodeURIComponent(order.code) + (placed.token ? "?token=" + placed.token : "");
    return (
      <div className="min-h-[100dvh] flex flex-col bg-surface text-on-surface">
        <StoreHeader title="Pedido enviado" showCart={false} />
        <main className="flex-1 max-w-2xl mx-auto w-full px-margin-mobile py-8 flex flex-col gap-6">
          <div className="text-center flex flex-col items-center gap-3">
            <div className="w-20 h-20 rounded-full bg-primary-container text-on-primary-container grid place-items-center">
              <span className="material-symbols-outlined text-[44px]">
                check_circle
              </span>
            </div>
            <h2 className="font-headline-lg text-headline-lg">
              Pedido recebido!
            </h2>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-sm">
              Reservámos os produtos para si. Enviámos um e-mail para{" "}
              <strong>{order.email}</strong> com o resumo e um link para o pedido.
            </p>
          </div>

          <div className="bg-primary-container/40 border border-dashed border-primary rounded-xl p-4 text-center">
            <div className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
              Código do pedido
            </div>
            <div className="font-headline-lg text-headline-lg text-primary tracking-wider">
              {order.code}
            </div>
          </div>

          <PaymentInstructions order={order} bank={bank} />

          <div className="bg-surface-container-lowest rounded-xl card-shadow p-4 flex gap-3 items-start">
            <span className="material-symbols-outlined text-primary">upload</span>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Depois de transferir, envie o comprovativo na página do pedido.
              Até lá, ainda pode alterar o pedido.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <Link
              href={orderHref}
              className="w-full bg-primary text-on-primary py-3.5 rounded-xl text-center font-label-md text-label-md active:scale-95 transition-transform"
            >
              Ver o meu pedido e enviar o comprovativo
            </Link>
            <Link
              href="/produtos"
              className="w-full bg-surface-container-low text-on-surface py-3.5 rounded-xl text-center font-label-md text-label-md"
            >
              Voltar à loja
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (!ready || lines.length === 0) {
    return (
      <div className="min-h-[100dvh] bg-surface">
        <StoreHeader title="Finalizar pedido" back showCart={false} />
      </div>
    );
  }

  /* ---------- Contact form ---------- */
  const inputCls =
    "w-full bg-surface-container-low border-b-2 border-transparent border-b-outline-variant focus:border-b-primary text-on-surface font-body-md text-body-md pl-10 pr-3 py-3 rounded-t-md outline-none transition-colors placeholder:text-outline/60";

  return (
    <div className="min-h-[100dvh] flex flex-col bg-surface text-on-surface pb-32">
      <StoreHeader title="Finalizar pedido" back showCart={false} />

      <main className="flex-1 max-w-2xl mx-auto w-full px-margin-mobile py-6 flex flex-col gap-6">
        {/* Order summary */}
        <section className="flex flex-col gap-3">
          <h2 className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider pl-1">
            O seu pedido
          </h2>
          <div className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-3">
            {lines.map((l) => (
              <div key={l.productId} className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-lg bg-surface-container-low overflow-hidden flex-none">
                  <img
                    src={l.image || FALLBACK_IMAGE}
                    alt={l.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-body-md text-body-md text-on-surface truncate">
                    {l.name}
                  </div>
                  <div className="font-label-sm text-label-sm text-on-surface-variant">
                    {l.qty} x {formatCVE(l.price)}
                  </div>
                </div>
                <div className="font-label-md text-label-md text-on-surface">
                  {formatCVE(l.price * l.qty)}
                </div>
              </div>
            ))}
            <div className="pt-3 border-t border-surface-variant flex flex-col gap-1">
              <div className="flex justify-between font-body-md text-body-md text-on-surface-variant">
                <span>Produtos ({count} {count === 1 ? "item" : "itens"})</span>
                <span>{formatCVE(total)}</span>
              </div>
              <div className="flex justify-between font-body-md text-body-md text-on-surface-variant">
                <span>Portes</span>
                <span>
                  {!island
                    ? "escolha a ilha"
                    : option
                      ? shippingPrice === null
                        ? "a combinar"
                        : shippingPrice === 0
                          ? "grátis"
                          : formatCVE(shippingPrice)
                      : islandOptions.length > 0
                        ? "escolha a entrega"
                        : "a combinar"}
                </span>
              </div>
              <div className="flex justify-between items-center pt-1">
                <span className="font-body-md text-body-md text-on-surface">Total</span>
                <span className="font-headline-md text-headline-md text-primary">
                  {formatCVE(grandTotal)}
                  {island && shippingPrice === null && (
                    <span className="font-label-sm text-label-sm text-on-surface-variant"> + portes</span>
                  )}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Contact */}
        <section className="flex flex-col gap-3">
          <h2 className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider pl-1">
            Dados de contacto
          </h2>
          <div className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-4">
            <p className="font-label-sm text-label-sm text-on-surface-variant">
              Usamos estes dados para lhe enviar o pedido e para o encontrar
              caso queira alterá-lo.
            </p>

            <Field label="Nome" icon="person" htmlFor="name">
              <input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="O seu nome"
                className={inputCls}
              />
            </Field>

            <Field label="Clube" icon="groups" htmlFor="club">
              <input
                id="club"
                value={club}
                onChange={(e) => setClub(e.target.value)}
                placeholder="Nome do clube (opcional)"
                className={inputCls}
              />
            </Field>

            <Field label="E-mail" icon="mail" htmlFor="email" required error={errors.email}>
              <input
                id="email"
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                className={inputCls}
              />
            </Field>

            <Field
              label="Telefone / WhatsApp"
              icon="call"
              htmlFor="phone"
              required
              error={errors.phone}
            >
              <input
                id="phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={CV_PHONE_PLACEHOLDER}
                className={inputCls}
              />
            </Field>
          </div>
        </section>
        {/* Delivery */}
        <section className="flex flex-col gap-3">
          <h2 className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider pl-1">
            Entrega
          </h2>
          <div className="bg-surface-container-lowest rounded-xl tactile-shadow p-4 flex flex-col gap-4">
            <Field label="Ilha" icon="map" htmlFor="island" required error={errors.island}>
              <select
                id="island"
                value={island}
                onChange={(e) => chooseIsland(e.target.value)}
                className={inputCls}
              >
                <option value="">Escolha a ilha…</option>
                {ISLANDS.map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </Field>

            {island && islandOptions.length > 0 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="font-label-md text-label-md text-on-surface mb-1">
                  Como quer receber? <span className="text-error">*</span>
                </legend>
                {islandOptions.map((o) => (
                  <label
                    key={o.id}
                    className={
                      "flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors " +
                      (optionId === o.id
                        ? "border-primary bg-primary-container/30"
                        : "border-outline-variant/50 hover:bg-surface-container-low")
                    }
                  >
                    <input
                      type="radio"
                      name="shipping"
                      value={o.id}
                      checked={optionId === o.id}
                      onChange={() => setOptionId(o.id)}
                      className="mt-1 w-4 h-4 accent-primary"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1.5 font-body-md text-body-md text-on-surface">
                        <span className="material-symbols-outlined text-[18px] text-on-surface-variant">
                          {o.method === "pickup" ? "storefront" : "local_shipping"}
                        </span>
                        {o.label}
                      </span>
                      {(o.note || (o.method === "pickup" && pickupAddress)) && (
                        <span className="block font-label-sm text-label-sm text-on-surface-variant">
                          {[o.note, o.method === "pickup" ? pickupAddress : null].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                    <span className="font-label-md text-label-md text-on-surface flex-none">
                      {o.price === null ? "a combinar" : o.price === 0 ? "grátis" : formatCVE(o.price)}
                    </span>
                  </label>
                ))}
                {errors.option && (
                  <span className="text-error font-label-sm text-label-sm">{errors.option}</span>
                )}
              </fieldset>
            )}

            {island && islandOptions.length === 0 && (
              <p className="font-label-sm text-label-sm text-on-surface-variant bg-surface-container-low rounded-lg px-3 py-2">
                Os portes para {island} são combinados connosco depois do pedido.
                Confirmamos o valor antes de pagar.
              </p>
            )}

            {needsAddress && (
              <Field
                label="Morada de entrega"
                icon="home"
                htmlFor="address"
                required={option?.method === "delivery"}
                error={errors.address}
              >
                <textarea
                  id="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  rows={2}
                  placeholder="Cidade, zona, rua e um ponto de referência"
                  className={inputCls + " resize-y"}
                />
              </Field>
            )}

            <Field label="Notas (opcional)" icon="sticky_note_2" htmlFor="notes">
              <textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Algo que devamos saber?"
                className={inputCls + " resize-y"}
              />
            </Field>
          </div>
        </section>

        {/* Payment */}
        <section className="bg-surface-container-lowest rounded-xl card-shadow p-4 flex gap-3 items-start">
          <span className="material-symbols-outlined text-primary">account_balance</span>
          <p className="font-body-md text-body-md text-on-surface-variant">
            <strong className="text-on-surface">Pagamento por transferência bancária.</strong>{" "}
            Depois de enviar o pedido mostramos os dados para a transferência.
            Os produtos ficam reservados durante 5 dias.
          </p>
        </section>
      </main>

      <div className="fixed bottom-0 left-0 w-full bg-surface-container-lowest p-margin-mobile pb-6 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] z-40">
        <div className="max-w-2xl mx-auto w-full">
          {errors.submit && (
            <p className="text-error font-label-sm text-label-sm text-center mb-3">
              {errors.submit}
            </p>
          )}
          {stockIssue && (
            <div className="mb-3 bg-error-container text-on-error-container rounded-xl px-3 py-2 flex items-center gap-3">
              <span className="font-label-sm text-label-sm flex-1">{stockIssue.message}</span>
              <button
                onClick={() => {
                  setQty(stockIssue.productId, stockIssue.available);
                  setStockIssue(null);
                }}
                className="font-label-md text-label-md underline whitespace-nowrap"
              >
                {stockIssue.available > 0 ? "Ajustar para " + stockIssue.available : "Retirar do pedido"}
              </button>
            </div>
          )}
          <button
            onClick={submit}
            disabled={submitting}
            className="w-full bg-secondary-container hover:bg-secondary-fixed active:scale-95 text-on-secondary-container font-headline-md text-headline-md py-4 rounded-xl flex items-center justify-center gap-2 transition-all shadow-sm disabled:opacity-60 disabled:active:scale-100"
          >
            <span className="material-symbols-outlined">check_circle</span>
            {submitting ? "A enviar…" : "Enviar pedido"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  icon,
  htmlFor,
  required,
  error,
  children,
}: {
  label: string;
  icon: string;
  htmlFor: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 input-focus-effect transition-transform duration-200">
      <label className="font-label-md text-label-md text-on-surface" htmlFor={htmlFor}>
        {label} {required && <span className="text-error">*</span>}
      </label>
      <div className="relative">
        <span
          className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline"
          style={{ fontSize: 20 }}
        >
          {icon}
        </span>
        {children}
      </div>
      {error && (
        <span className="text-error font-label-sm text-label-sm">{error}</span>
      )}
    </div>
  );
}
