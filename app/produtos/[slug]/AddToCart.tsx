"use client";

// Quantity picker plus the add button on a product detail page. After adding,
// it confirms inline and offers the cart, rather than navigating away and
// interrupting someone who wants to keep browsing.
//
// The picker stops at what can actually be ordered (stock, or the pre-sale's
// remaining room), counting what is already in the cart. The server checks
// again when the order is placed; this only saves the shopper a surprise.

import { useState } from "react";
import Link from "next/link";
import { useCart } from "@/lib/cart";
import { maxOrderQty, type Availability } from "@/lib/catalog";
import { formatCVE, type Product } from "@/lib/types";

export default function AddToCart({
  product,
  availability,
}: {
  product: Product;
  availability: Availability;
}) {
  const { add, qtyOf } = useCart();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const inCart = qtyOf(product.id);

  const max = Math.max(0, maxOrderQty(availability) - inCart);
  const soldOut = availability.kind === "sold_out";
  const preorder = availability.kind === "preorder";
  const chosen = Math.min(qty, Math.max(1, max));

  function handleAdd() {
    if (max <= 0) return;
    add(product, chosen);
    setAdded(true);
    setQty(1);
  }

  if (soldOut) {
    return (
      <button
        disabled
        className="w-full bg-surface-container-high text-on-surface-variant py-4 rounded-xl flex items-center justify-center gap-2 font-headline-md text-headline-md"
      >
        <span className="material-symbols-outlined">block</span>
        Esgotado
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <span className="font-label-md text-label-md text-on-surface-variant">
          Quantidade
        </span>
        <div className="flex items-center bg-surface-container rounded-full p-1 border border-outline-variant/20">
          <button
            aria-label="Diminuir quantidade"
            disabled={chosen <= 1}
            onClick={() => setQty(Math.max(1, chosen - 1))}
            className="stepper-btn w-9 h-9 flex items-center justify-center rounded-full bg-surface-container-lowest text-on-surface shadow-sm disabled:opacity-40 disabled:shadow-none"
          >
            <span className="material-symbols-outlined text-[18px]">remove</span>
          </button>
          <span className="w-10 text-center font-label-md text-label-md text-primary">
            {chosen}
          </span>
          <button
            aria-label="Aumentar quantidade"
            disabled={chosen >= max}
            onClick={() => setQty(Math.min(max, chosen + 1))}
            className="stepper-btn w-9 h-9 flex items-center justify-center rounded-full bg-primary text-on-primary shadow-sm disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
          </button>
        </div>
      </div>

      <button
        onClick={handleAdd}
        disabled={max <= 0}
        className="w-full bg-secondary-container text-on-secondary-container hover:bg-secondary-fixed-dim transition-colors py-4 rounded-xl flex items-center justify-center gap-2 font-headline-md text-headline-md active:scale-[0.98] card-shadow disabled:opacity-50 disabled:active:scale-100"
      >
        <span className="material-symbols-outlined">
          {preorder ? "event_available" : "add_shopping_cart"}
        </span>
        {max <= 0
          ? "Já tem o máximo no carrinho"
          : (preorder ? "Reservar" : "Adicionar") + " — " + formatCVE(product.price * chosen)}
      </button>

      {added && (
        <div className="bg-primary-container text-on-primary-container rounded-xl px-4 py-3 flex items-center gap-2 font-label-md text-label-md">
          <span className="material-symbols-outlined text-[20px]">
            check_circle
          </span>
          <span className="flex-1">
            No carrinho ({inCart} {inCart === 1 ? "unidade" : "unidades"}).
          </span>
          <Link href="/carrinho" className="underline whitespace-nowrap">
            Ver carrinho
          </Link>
        </div>
      )}
    </div>
  );
}
